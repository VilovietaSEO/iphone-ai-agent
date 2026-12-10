import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { createNullMcpClient } from "../adapters/create-null-mcp-client.mjs";
import { memoryStore } from "../adapters/memory-store.mjs";
import { createAssistant } from "../assistant/create-assistant.mjs";
import { expenseSplitterHtml } from "../imessage/expense-splitter.mjs";
import { createWorker } from "../imessage/worker.mjs";
import { createPermissionRouter } from "../permission/permission-router.mjs";
import { createShareManagement, listExpenseLinksTool, revokeExpenseLinkTool } from "./manage-share.mjs";
import { createShareApproval, shareExpenseTool } from "./share-approval.mjs";
import { createShareServer } from "./share-server.mjs";
import { openShareStore } from "./share-store.mjs";

const now = () => Date.parse("2026-12-09T15:00:00Z");
const expectedName = "Weekend.html";
const expiresAt = "2026-12-10T00:00:00Z";
const origin = "https://files.example.test";
const attachment = (title = "Weekend", messageId = 53) => ({ messageId,
  body: expenseSplitterHtml({ title, currency: "USD", people: ["Sam", "Mina"], expenses: [] }) });
const approvalCode = /Approve permission ([0-9a-f]{12})/u;

async function setup(t, { loseDelivery = false } = {}) {
  const dataDir = await mkdtemp(join(tmpdir(), "iphone-share-approval-"));
  openShareStore({ dataDir, now }).close();
  const reader = openShareStore({ dataDir, now, readOnly: true });
  const server = createShareServer(reader);
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const loopback = "http://127.0.0.1:" + server.address().port;
  t.after(async () => {
    await new Promise(resolve => server.close(resolve));
    reader.close();
    await rm(dataDir, { recursive: true, force: true });
  });
  let selected = attachment();
  let gateway = true;
  let wrongStore = false;
  let probedToken;
  const adapter = createShareApproval({ origin, dataDir, now, readSource: async ({ chatId, name }) => {
    assert.equal(chatId, 12);
    assert.equal(name, expectedName);
    return selected;
  }, fetcher: async (url, options) => {
    assert.equal(new URL(url).origin, origin);
    assert.equal(options.redirect, "error");
    if (!gateway) return new Response(null, { status: 503 });
    if (new URL(url).pathname === "/file") {
      assert.equal(options.method, "HEAD");
      probedToken = options.headers.Authorization.slice("Bearer ".length);
      if (wrongStore) return new Response(null, { status: 404 });
    }
    return fetch(loopback + new URL(url).pathname, options);
  } });
  const management = createShareManagement({ dataDir, now });
  const routing = createPermissionRouter({ adapters: [adapter, management.revoke], now });
  const history = [];
  let note;
  let revision = 0;
  const mcp = createNullMcpClient();
  const store = memoryStore({ async call(name, args) {
    if (name === "memory_get") return note ? { ok: true, note: structuredClone(note) } : { ok: false, error: "note not found" };
    assert.equal(name, "memory_put");
    if (note) assert.equal(args.baseRevision, revision);
    note = { path: args.path + ".md", content: args.content, revision: ++revision };
    return { ok: true, note: { path: note.path, revision } };
  } }, { vault: "Fixture", path: "ea/state", owner: "+15551230000", zone: "UTC" });
  const assistant = createAssistant({ mcp, statePath: "ea/state", permissionRouter: routing, expenseSharing: true, expenseShareManagement: management, now,
    async complete(messages, tools) {
      assert.doesNotMatch(JSON.stringify(messages), /\/share#[A-Za-z0-9_-]{43}/u);
      if (!tools.some(({ function: entry }) => entry.name === shareExpenseTool.name)) return { content: "No share tool." };
      const makeCall = (id, name, args) => ({ tool_calls: [{ id, type: "function", function: {
        name, arguments: JSON.stringify(args),
      } }] });
      const failure = messages.find(item => item.tool_call_id === "share");
      if (failure) return { content: JSON.parse(failure.content).error };
      const list = messages.find(item => item.tool_call_id === "list-links");
      if (list) {
        const { links } = JSON.parse(list.content);
        if (links.length !== 1) return { content: "I could not identify one matching link." };
        return makeCall("revoke", revokeExpenseLinkTool.name, { grantId: links[0].grantId });
      }
      if (messages.at(-1).content.includes("Stop sharing")) return makeCall("list-links", listExpenseLinksTool.name, { fileName: expectedName });
      return makeCall("share", shareExpenseTool.name, { fileName: expectedName, expiresAt });
    } });
  const sent = [];
  let next;
  const worker = createWorker({ store, assistant, permissionRouter: routing, now, parallelRequests: true,
    transcript: { seed: async () => {}, observe: () => {}, append: async entry => history.push(entry) },
    send: async (text, file, { chatId } = {}) => {
      assert.equal(file, undefined);
      sent.push({ text, chatId });
      next?.resolve();
      if (loseDelivery && text.includes(origin + "/share#")) throw Error("Messages lost the send receipt.");
    } });
  t.after(() => worker.shutdown());
  await store.provision(5);
  return { worker, assistant, history, sent, store, dataDir, adapter, management, routing,
    next: () => (next = Promise.withResolvers()).promise,
    select: (title, messageId) => { selected = attachment(title, messageId); },
    unavailable: () => { gateway = false; },
    switchStore: () => { wrongStore = true; },
    observedToken: () => probedToken,
  };
}

test("natural same-chat confirmation sends the private guest URL without keeping it in worker state or transcript", { timeout: 5000 }, async t => {
  const f = await setup(t);
  assert.equal(await f.assistant.reply((await f.store.load()).state, "Share the expense file."), "No share tool.");
  await f.worker.arrive(6, "Give me a link to Weekend.html until midnight UTC.", { chatId: 12 });
  assert.match(f.sent.at(-1).text, /Weekend\.html.*2026-12-10 at 00:00 UTC/u);
  const code = approvalCode.exec(f.sent.at(-1).text)[1];
  await f.worker.arrive(7, "Approve permission " + code, { chatId: 88 });
  assert.equal(f.sent.some(item => item.text.includes("/share#")), false);
  // Re-show the preview after the wrong-chat reply displaced the conversational focus.
  await f.worker.arrive(8, "Please share Weekend.html until midnight UTC.", { chatId: 12 });
  const next = f.next();
  await f.worker.arrive(9, "Yes, please.", { chatId: 12 });
  await next;
  await f.worker.shutdown();
  const result = f.sent.find(item => item.text.includes("/share#"));
  assert.equal(result.chatId, 12);
  const token = new URL(result.text.split("\n", 1)[0]).hash.slice(1);
  const store = openShareStore({ dataDir: f.dataDir, readOnly: true, now });
  try { assert.equal(store.guestRead(token), attachment().body); } finally { store.close(); }
  assert.equal(JSON.stringify(f.history).includes(token), false);
  assert.equal(JSON.stringify((await f.store.load()).state).includes(token), false);
  assert.match(JSON.stringify(f.history), /I created the expiring link/u);
  assert.equal(f.sent.filter(item => item.text.includes("/share#")).length, 1);
});

test("changed bytes and unavailable gateway block link creation", { timeout: 5000 }, async t => {
  const f = await setup(t);
  await f.worker.arrive(6, "Share Weekend.html until midnight UTC.", { chatId: 12 });
  f.select("Edited Weekend", 53);
  const next = f.next();
  await f.worker.arrive(7, "Go ahead.", { chatId: 12 });
  await next;
  assert.match(f.sent.at(-1).text, /attachment or its approval is no longer current/u);
  assert.equal(f.sent.some(item => item.text.includes("/share#")), false);
  f.unavailable();
  await f.worker.arrive(8, "Share the new Weekend.html until midnight UTC.", { chatId: 12 });
  assert.match(f.sent.at(-1).text, /gateway did not respond/u);
});

test("an unconfirmed private Messages send revokes the guest URL", { timeout: 5000 }, async t => {
  const f = await setup(t, { loseDelivery: true });
  await f.worker.arrive(6, "Share Weekend.html until midnight UTC.", { chatId: 12 });
  const next = f.next();
  await f.worker.arrive(7, "I approve.", { chatId: 12 });
  await next;
  await f.worker.shutdown();
  const token = new URL(f.sent.at(-1).text.split("\n", 1)[0]).hash.slice(1);
  const reader = openShareStore({ dataDir: f.dataDir, readOnly: true, now });
  try { assert.equal(reader.guestRead(token), undefined); } finally { reader.close(); }
  assert.equal(JSON.stringify(f.history).includes(token), false);
});


test("a gateway pointed at another store cannot return a share link", { timeout: 5000 }, async t => {
  const f = await setup(t);
  await f.worker.arrive(6, "Share Weekend.html until midnight UTC.", { chatId: 12 });
  f.switchStore();
  const next = f.next();
  await f.worker.arrive(7, "Yes.", { chatId: 12 });
  await next;
  await f.worker.shutdown();
  assert.match(f.sent.at(-1).text, /gateway could not confirm access.*revoked/u);
  assert.equal(f.sent.some(item => item.text.includes("/share#")), false);
  assert.match(f.observedToken(), /^[A-Za-z0-9_-]{43}$/u);
  const reader = openShareStore({ dataDir: f.dataDir, readOnly: true, now });
  try { assert.equal(reader.guestRead(f.observedToken()), undefined); } finally { reader.close(); }
});

test("the owner can find and revoke one link by filename in its own chat", { timeout: 5000 }, async t => {
  const f = await setup(t);
  const owner = openShareStore({ dataDir: f.dataDir, now });
  const expires = Date.parse(expiresAt);
  const active = owner.share(attachment().body, expires, { chatId: 12, fileName: expectedName });
  const otherChat = owner.share(attachment().body, expires, { chatId: 99, fileName: expectedName });
  const cli = owner.share(attachment().body, expires);
  owner.close();
  assert.deepEqual(f.management.list({ chatId: 12, fileName: expectedName }).links.map(link => link.grantId), [active.grantId]);
  assert.equal(await f.routing.prepare(revokeExpenseLinkTool.name, { chatId: 12, grantId: otherChat.grantId }), null);
  assert.equal(await f.routing.prepare(revokeExpenseLinkTool.name, { chatId: 12, grantId: cli.grantId }), null);
  await f.worker.arrive(6, "Stop sharing Weekend.html.", { chatId: 12 });
  assert.match(f.sent.at(-1).text, /Revoke link .* for “Weekend\.html”/u);
  assert.ok(f.management.list({ chatId: 12 }).links.length);
  const next = f.next();
  await f.worker.arrive(7, "Go ahead.", { chatId: 12 });
  await next;
  await f.worker.shutdown();
  assert.match(f.sent.at(-1).text, /I revoked link/u);
  const reopened = openShareStore({ dataDir: f.dataDir, now, readOnly: true });
  try {
    assert.equal(reopened.guestRead(active.token), undefined);
    assert.equal(reopened.ownerRead(active.fileId), attachment().body);
    assert.equal(reopened.guestRead(otherChat.token), attachment().body);
    assert.equal(reopened.guestRead(cli.token), attachment().body);
    assert.deepEqual(reopened.linksForChat(12), { links: [], hasMore: false });
  } finally { reopened.close(); }
});
