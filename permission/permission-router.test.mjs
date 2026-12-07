import assert from "node:assert/strict";
import { test } from "node:test";
import { createAssistant } from "../assistant/create-assistant.mjs";
import { memoryStore } from "../adapters/memory-store.mjs";
import { createWorker } from "../imessage/worker.mjs";
import { createGmailFilingApproval } from "./gmail-filing-approval.mjs";
import { createPermissionRouter, localPermissionCheck, permissionCommand } from "./permission-router.mjs";

const origin = { chatId: 12 };
const matchingCode = /Approve permission ([0-9a-f]{12})/;
const zone = "America/Denver";

function fixture() {
  let instant = Date.parse("2026-12-07T15:00:00Z");
  let messageId = "message-1";
  let account = "owner@example.com";
  let giveReceipt = true;
  let inventoryHold;
  let revision = 0;
  let note;
  const writes = [];
  const output = [];
  const waiters = [];
  const waiter = () => {
    const waiting = Promise.withResolvers();
    waiters.push(waiting.resolve);
    return waiting.promise;
  };
  const now = () => instant;
  const mcp = {
    has: name => ["gmail_get_message", "call_service_connection_action"].includes(name),
    reads: [],
    async connectionInventory() {
      const hold = inventoryHold;
      inventoryHold = undefined;
      if (hold) {
        hold.entered.resolve();
        await hold.release.promise;
      }
      return { connections: [{ connectionId: "gmail-connection", provider: "google-mail",
        status: "connected", actionsEnabled: true, providerAccountEmail: account }] };
    },
    async call(name, args) {
      if (name === "gmail_get_message") return { ok: true, message: { messageId: args.messageId, subject: "Renewal" } };
      assert.equal(name, "call_service_connection_action");
      writes.push(args);
      return giveReceipt ? { messageId: args.args.id, modified: true } : { status: "pending" };
    },
  };
  const store = memoryStore({
    async call(name, args) {
      if (name === "memory_get") return note ? { ok: true, note: structuredClone(note) } : { ok: false, error: "note not found" };
      if (note) assert.equal(args.baseRevision, revision);
      note = { path: `${args.path}.md`, content: args.content, revision: ++revision };
      return { ok: true, note: { path: note.path, revision } };
    },
  }, { vault: "Fixture", path: "ea/state", owner: "+15551230000", zone });
  let sequence = 0;
  function launch() {
    const permissionRouter = createPermissionRouter({ adapters: [localPermissionCheck, createGmailFilingApproval(mcp)], now,
      makeCode: () => (++sequence).toString(16).padStart(12, "0") });
    const assistant = createAssistant({ mcp, permissionRouter, statePath: "ea/state", now,
      judge: async (kind, prompt) => kind === "go_ahead" && !prompt.includes("request is ambiguous by test") ? "go" : "ask_first",
      complete: async () => ({ tool_calls: [{ id: "file", type: "function", function: { name: "email_file",
        arguments: JSON.stringify({ connectionId: "gmail-connection", messageId, action: "archive" }) } }] }) });
    return createWorker({ store, assistant, permissionRouter, now, parallelRequests: true,
      send: async (text, attachment, { chatId } = {}) => {
        assert.equal(attachment, undefined);
        const event = { text, chatId };
        output.push(event);
        waiters.shift()?.(event);
      } });
  }
  return { store, launch, waiter, writes, output,
    advance: delta => { instant += delta; }, setMessage: id => { messageId = id; },
    rebindAccount: () => { account = "different@example.com"; }, loseReceipt: () => { giveReceipt = false; },
    pauseAccountRead: () => { inventoryHold = { entered: Promise.withResolvers(), release: Promise.withResolvers() }; return inventoryHold; } };
}

test("a message approval survives restart, requires its original chat and replays the frozen Gmail action once", { timeout: 5000 }, async () => {
  const f = fixture();
  await f.store.provision(5);
  const first = f.launch();
  await first.arrive(6, "Can you archive the renewal?", origin);
  assert.equal(f.writes.length, 0);
  const issued = f.output.at(-1);
  assert.equal(issued.chatId, origin.chatId);
  assert.match(issued.text, /Archive the message «Renewal»/);
  const code = matchingCode.exec(issued.text)[1];
  await first.shutdown();

  const restarted = f.launch();
  await restarted.arrive(7, `Approve permission ${code}`, { chatId: 99 });
  assert.equal(f.writes.length, 0);
  assert.equal(f.output.at(-1).chatId, 99);

  f.setMessage("different-model-argument");
  const response = f.waiter();
  await restarted.arrive(8, `Approve permission ${code}`, origin);
  const completion = await response;
  assert.equal(completion.chatId, origin.chatId);
  assert.match(completion.text, /Gmail confirmed/);
  assert.equal(f.writes.length, 1);
  assert.deepEqual(f.writes[0].args, { id: "message-1", removeLabelIds: ["INBOX"] });
  await restarted.arrive(9, `Approve permission ${code}`, origin);
  assert.equal(f.writes.length, 1);
  const item = (await f.store.load()).state.permissionRouting.requests[0];
  assert.equal(item.status, "confirmed");
  assert.equal(item.approval, "owner");
  assert.equal(item.payload, undefined);
  await restarted.shutdown();
});

test("an explicit standing grant covers the same filing operation and chat until revoked", { timeout: 5000 }, async () => {
  const f = fixture();
  await f.store.provision(5);
  const worker = f.launch();
  await worker.arrive(6, "Archive the renewal", origin);
  const code = matchingCode.exec(f.output.at(-1).text)[1];
  let response = f.waiter();
  await worker.arrive(7, `Approve permission ${code} for 24 hours`, origin);
  await response;
  f.setMessage("message-2");
  response = f.waiter();
  await worker.arrive(8, "Archive the next renewal", origin);
  assert.match((await response).text, /Gmail confirmed/);
  assert.equal(f.writes.length, 2);
  let routing = (await f.store.load()).state.permissionRouting;
  assert.equal(routing.requests.at(-1).approval, "grant");
  assert.equal(routing.grants[0].remaining, 4);
  f.setMessage("message-3");
  await worker.arrive(9, "This request is ambiguous by test", origin);
  assert.match(f.output.at(-1).text, matchingCode);
  assert.equal(f.writes.length, 2);
  await worker.arrive(10, "Revoke permissions", origin);
  await worker.arrive(11, "Archive another message", origin);
  assert.match(f.output.at(-1).text, matchingCode);
  assert.equal(f.writes.length, 2);
  routing = (await f.store.load()).state.permissionRouting;
  assert.deepEqual(routing.grants, []);
  await worker.shutdown();
});

test("expiry, account changes and unknown provider outcomes never trigger a second filing", { timeout: 5000 }, async () => {
  const f = fixture();
  await f.store.provision(5);
  const worker = f.launch();
  await worker.arrive(6, "Archive the renewal", origin);
  let code = matchingCode.exec(f.output.at(-1).text)[1];
  f.advance(31 * 60_000);
  await worker.arrive(7, `Approve permission ${code}`, origin);
  assert.equal(f.writes.length, 0);
  await worker.arrive(8, "Archive the renewal", origin);
  code = matchingCode.exec(f.output.at(-1).text)[1];
  f.rebindAccount();
  let response = f.waiter();
  await worker.arrive(9, `Approve permission ${code}`, origin);
  assert.match((await response).text, /same Gmail account/);
  assert.equal(f.writes.length, 0);

  await worker.arrive(10, "Archive the renewal in this account", origin);
  code = matchingCode.exec(f.output.at(-1).text)[1];
  f.loseReceipt();
  response = f.waiter();
  await worker.arrive(11, `Approve permission ${code}`, origin);
  assert.match((await response).text, /couldn’t confirm/);
  assert.equal(f.writes.length, 1);
  await worker.arrive(12, "Archive the same message", origin);
  assert.match(f.output.at(-1).text, /previous attempt has an unknown outcome/);
  assert.equal(f.writes.length, 1);
  assert.equal(permissionCommand("yes"), null);
  await worker.shutdown();
});

test("revocation during the final account check fences the already claimed action", { timeout: 5000 }, async t => {
  const f = fixture();
  await f.store.provision(5);
  const worker = f.launch();
  await worker.arrive(6, "Archive the renewal", origin);
  const code = matchingCode.exec(f.output.at(-1).text)[1];
  const hold = f.pauseAccountRead();
  t.after(() => hold.release.resolve());
  await worker.arrive(7, `Approve permission ${code} for 24 hours`, origin);
  await hold.entered.promise;
  await worker.arrive(8, "Revoke permissions", origin);
  const response = f.waiter();
  hold.release.resolve();
  assert.match((await response).text, /Nothing ran/);
  assert.deepEqual(f.writes, []);
  const { permissionRouting } = (await f.store.load()).state;
  assert.equal(permissionRouting.requests[0].status, "blocked");
  assert.deepEqual(permissionRouting.grants, []);
  await worker.shutdown();
});

test("the local permission check asks even in Proceed mode and never writes to Gmail", { timeout: 5000 }, async () => {
  const f = fixture();
  await f.store.provision(5);
  const worker = f.launch();
  await worker.arrive(6, "Approvals: proceed", origin);
  await worker.arrive(7, "Test permissions", origin);
  const code = matchingCode.exec(f.output.at(-1).text)[1];
  assert.equal(f.output.at(-1).chatId, origin.chatId);
  const pending = (await f.store.load()).state.permissionRouting.requests[0];
  assert.equal(pending.status, "pending");

  const response = f.waiter();
  await worker.arrive(8, `Approve permission ${code}`, origin);
  assert.deepEqual(await response, {
    text: "Permission check completed. Approval was received in this chat.", chatId: origin.chatId,
  });
  assert.equal((await f.store.load()).state.permissionRouting.requests[0].status, "confirmed");
  assert.deepEqual(f.writes, []);
  await worker.shutdown();
});
