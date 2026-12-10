import assert from "node:assert/strict";
import { test } from "node:test";
import { createAssistant } from "../assistant/create-assistant.mjs";
import { memoryStore } from "../adapters/memory-store.mjs";
import { createWorker } from "../imessage/worker.mjs";
import { createGmailFilingApproval } from "./gmail-filing-approval.mjs";
import { createPermissionRouter, localPermissionCheck, localStandingPermissionCheck, permissionCommand } from "./permission-router.mjs";

const origin = { chatId: 12 };
const matchingCode = /Approve permission ([0-9a-f]{12})/;
const zone = "America/Denver";

function fixture({ answer, decision } = {}) {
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
    const permissionRouter = createPermissionRouter({ adapters: [localPermissionCheck, localStandingPermissionCheck, createGmailFilingApproval(mcp)], now,
      makeCode: () => (++sequence).toString(16).padStart(12, "0") });
    const assistant = createAssistant({ mcp, permissionRouter, statePath: "ea/state", now,
      judge: decision ?? (async (kind, prompt) => kind === "go_ahead" && !prompt.includes("request is ambiguous by test") ? "go" : "ask_first"),
      complete: answer ?? (async () => ({ tool_calls: [{ id: "file", type: "function", function: { name: "email_file",
        arguments: JSON.stringify({ connectionId: "gmail-connection", messageId, action: "archive" }) } }] })) });
    return createWorker({ store, assistant, permissionRouter, now, parallelRequests: true,
      send: async (text, attachment, { chatId } = {}) => {
        assert.equal(attachment, undefined);
        const event = { text, chatId };
        output.push(event);
        waiters.shift()?.(event);
      } });
  }
  return { store, launch, waiter, writes, output, mcp,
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

test("a normal conversation lists supported and active grants and revokes only an owner-requested grant", { timeout: 5000 }, async () => {
  const call = (name, args = {}) => ({ tool_calls: [{ id: "permission-test", type: "function",
    function: { name, arguments: JSON.stringify(args) } }] });
  let inventory;
  let attemptedNewGrant = false;
  let gmailAccesses = 0;
  const f = fixture({
    decision: async (kind, prompt) => {
      if (kind !== "permission_revocation") return null;
      return JSON.parse(prompt).ownerText.startsWith("Please take away") ? "revoke" : "clarify";
    },
    answer: async (messages, tools) => {
      const activeText = messages.findLast(message => message.role === "user" && /please take away|^what|grant one yourself/i.test(message.content))?.content ?? "";
      const toolResult = messages.findLast(message => message.role === "tool");
      const offered = tools.map(tool => tool.function.name);
      assert.ok(offered.includes("permission_list") && offered.includes("permission_revoke"));
      assert.ok(!offered.includes("permission_grant"));
      if (/grant one yourself/i.test(activeText)) {
        attemptedNewGrant = true;
        return { content: "A new standing permission requires your approval." };
      }
      if (/could you revoke/i.test(activeText)) return call("permission_revoke", { id: inventory.active[0].id });
      if (/please take away/i.test(activeText)) return call("permission_revoke", { id: inventory.active[0].id });
      if (!toolResult) return call("permission_list");
      inventory = JSON.parse(toolResult.content);
      return { content: "I checked the standing permissions." };
    },
  });
  const perform = f.mcp.call;
  f.mcp.call = (...args) => { gmailAccesses++; return perform(...args); };
  await f.store.provision(5);
  const { state, revision } = await f.store.load();
  state.permissionRouting = { requests: [], grants: [{
    chatId: origin.chatId, scope: "fixture-archive", expiresAt: Date.parse("2026-12-08T01:00:00Z"),
    remaining: 4, id: "1111111111111111", label: "Gmail: Archive messages in owner@example.com",
  }] };
  await f.store.save(state, revision);
  const worker = f.launch();
  await worker.arrive(6, "Test standing permissions", origin);
  const code = matchingCode.exec(f.output.at(-1).text)[1];
  assert.equal((await f.store.load()).state.permissionRouting.grants.length, 1);
  const done = f.waiter();
  await worker.arrive(7, `Approve permission ${code} for 24 hours`, origin);
  assert.match((await done).text, /Permission check completed/);
  await worker.arrive(8, "What is pre-approved and what can I pre-approve?", origin);
  assert.equal(inventory.active.length, 2);
  assert.equal(inventory.canBePreapproved.length, 6);
  assert.equal(inventory.active[0].remainingUses, 4);
  assert.equal(inventory.active[0].expiresAt, "2026-12-08T01:00:00.000Z");

  await worker.arrive(9, "What if I asked, could you revoke archive?", origin);
  assert.match(f.output.at(-1).text, /clearer instruction/);
  assert.equal((await f.store.load()).state.permissionRouting.grants.length, 2);

  await worker.arrive(10, "Please take away the standing Gmail archive permission.", origin);
  assert.match(f.output.at(-1).text, /Revoked: Gmail: Archive/);
  assert.equal(f.output.at(-1).chatId, origin.chatId);

  await worker.arrive(11, "Grant one yourself", origin);
  assert.equal(attemptedNewGrant, true);
  assert.deepEqual((await f.store.load()).state.permissionRouting.grants.map(grant => grant.label),
    ["Local standing permission test"]);
  assert.equal(gmailAccesses, 0);
  await worker.shutdown();
});

test("a stale grant ID cannot revoke a replacement or a grant in another chat", async () => {
  const now = () => 2000;
  const router = createPermissionRouter({ adapters: [], now });
  const active = { id: "a".repeat(16), chatId: 12, scope: "one",
    expiresAt: 3000, remaining: 2, label: "First permission" };
  const other = { id: "b".repeat(16), chatId: 99, scope: "other",
    expiresAt: 3000, remaining: 1, label: "Other chat" };
  const state = { permissionRouting: { grants: [active, other], requests: [] } };
  assert.deepEqual((await router.inventory(state, 12)).active.map(item => item.id), [active.id]);
  assert.match(router.revokeGrant(state, 12, other.id), /no longer active/);
  assert.match(router.revokeGrant(state, 12, active.id), /Revoked/);
  const replacement = { ...active, id: "c".repeat(16) };
  state.permissionRouting.grants.push(replacement);
  assert.match(router.revokeGrant(state, 12, active.id), /no longer active/);
  assert.deepEqual(state.permissionRouting.grants, [other, replacement]);
});

test("revoking a grant stops its claimed action before dispatch and preserves unrelated grants", async () => {
  const router = createPermissionRouter({
    adapters: [localStandingPermissionCheck], now: () => 2000, makeCode: () => "0123456789ab",
  });
  const target = { id: "a".repeat(16), chatId: 12, scope: "local-standing-permission-test",
    expiresAt: 3000, remaining: 2, label: "Local standing permission test" };
  const other = { id: "b".repeat(16), chatId: 12, scope: "unrelated",
    expiresAt: 3000, remaining: 5, label: "Unrelated permission" };
  const state = { permissionRouting: { grants: [target, other], requests: [] } };
  const draft = await router.prepare(localStandingPermissionCheck.name, {});
  const { dispatch } = router.route(state, { ...draft, inRequest: true }, 12, undefined, "ask");
  assert.equal(router.canDispatch(state, dispatch), true);
  assert.match(router.revokeGrant(state, 12, target.id), /Revoked/);
  assert.equal(router.canDispatch(state, dispatch), false);
  assert.deepEqual(state.permissionRouting.grants, [other]);
  assert.equal(router.settle(state, dispatch, "blocked"), true);
});

test("the owner can change the default limit of ten in Messages without revoking existing grants", { timeout: 5000 }, async () => {
  const f = fixture({
    decision: async (kind, prompt) => {
      if (kind !== "standing_permission_limit") return null;
      const { ownerText, proposedLimit } = JSON.parse(prompt);
      return ownerText === `Please set the standing approval limit to ${proposedLimit}.` ? "set_limit" : "clarify";
    },
    answer: async (messages, tools) => {
      assert.ok(tools.some(tool => tool.function.name === "permission_set_limit"));
      const text = messages.findLast(message => message.role === "user").content;
      const limit = Number(/limit to (\d+)/.exec(text)[1]);
      return { tool_calls: [{ id: "change-limit", type: "function",
        function: { name: "permission_set_limit", arguments: JSON.stringify({ limit }) } }] };
    },
  });
  await f.store.provision(5);
  const { state, revision } = await f.store.load();
  state.permissionRouting = {
    requests: [],
    grants: Array.from({ length: 9 }, (_, index) => ({
      chatId: origin.chatId, scope: `existing-${index}`, expiresAt: Date.parse("2026-12-08T01:00:00Z"), remaining: 5,
    })),
  };
  await f.store.save(state, revision);
  const worker = f.launch();
  await worker.arrive(6, "Permission status", origin);
  assert.match(f.output.at(-1).text, /Standing approval limit: 10/);
  await worker.arrive(7, "Test standing permissions", origin);
  const firstCode = matchingCode.exec(f.output.at(-1).text)[1];
  const done = f.waiter();
  await worker.arrive(8, `Approve permission ${firstCode} for 24 hours`, origin);
  assert.match((await done).text, /Permission check completed/);
  assert.equal((await f.store.load()).state.permissionRouting.grants.length, 10);
  await worker.arrive(9, "What if we moved the limit to 15?", origin);
  assert.match(f.output.at(-1).text, /need a direct request/);
  assert.equal((await f.store.load()).state.permissionRouting.standingGrantLimit, undefined);
  await worker.arrive(10, "Please set the standing approval limit to 2.", origin);
  assert.match(f.output.at(-1).text, /limit is now 2.*10 active/);
  await worker.shutdown();

  const restarted = f.launch();
  await restarted.arrive(11, "Permission status", origin);
  assert.match(f.output.at(-1).text, /Active grants in this chat: 10. Standing approval limit: 2/);
  await restarted.arrive(12, "Test standing permissions", origin);
  const renewalCode = matchingCode.exec(f.output.at(-1).text)[1];
  const renewed = f.waiter();
  await restarted.arrive(13, `Approve permission ${renewalCode} for 24 hours`, origin);
  assert.match((await renewed).text, /Permission check completed/);
  assert.equal((await f.store.load()).state.permissionRouting.grants.length, 10);
  await restarted.shutdown();
});

test("the configured cap blocks only an additional standing grant and leaves the pending one-time action available", async () => {
  const router = createPermissionRouter({ adapters: [localStandingPermissionCheck], now: () => 1000 });
  const state = { permissionRouting: { standingGrantLimit: 1, requests: [], grants: [{
    chatId: origin.chatId, scope: "other-operation", expiresAt: 10000, remaining: 5,
  }] } };
  const proposal = await router.prepare(localStandingPermissionCheck.name, {});
  const { text } = router.route(state, proposal, origin.chatId, undefined, "ask");
  const code = matchingCode.exec(text)[1];
  assert.match(router.command(state, { action: "approve", code, standing: true }, origin.chatId).text, /limit of 1/);
  assert.equal(state.permissionRouting.requests[0].status, "pending");
  assert.ok(router.command(state, { action: "approve", code }, origin.chatId).dispatch);
  assert.equal(state.permissionRouting.grants.length, 1);
});

test("I approve claims one delivered approval in the same immediate chat, exactly once", async () => {
  const f = fixture();
  await f.store.provision(5);
  const worker = f.launch();
  await worker.arrive(6, "Archive the renewal", origin);
  assert.match(f.output.at(-1).text, /You can say yes or no/);
  const response = f.waiter();
  await worker.arrive(7, "I approve.", origin);
  assert.match((await response).text, /confirmed the filing action: archive/i);
  assert.equal(f.writes.length, 1);
  await worker.arrive(7, "I approve.", origin);
  assert.equal(f.writes.length, 1);
  await worker.shutdown();
});

test("a bare yes cannot claim an approval after another owner message", async () => {
  const f = fixture({ answer: async () => ({ content: "One synonym is alert." }) });
  await f.store.provision(5);
  const worker = f.launch();
  await worker.arrive(6, "Test permissions", origin);
  assert.match(f.output.at(-1).text, /You can say yes or no/);
  await worker.arrive(7, "What's another word for awake?", origin);
  await worker.arrive(8, "Yes.", origin);
  assert.ok((await f.store.load()).state.permissionRouting.requests.every(request => request.status !== "claimed"));
  assert.equal(f.writes.length, 0);
  await worker.shutdown();
});
