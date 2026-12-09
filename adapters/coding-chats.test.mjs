import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { codingChatCommand, codingChatResult } from "./coding-chats.mjs";
import { createCodingAgents } from "./coding-agents.mjs";
import { settingsSchema } from "../autonomy/autonomy-state.mjs";

const target = { computer: "this-mac", agent: "codex" };
const native = "7ad733c5-3140-4b20-9cb1-1709382efb44";
const stdout = data => "AA_CHAT " + JSON.stringify(data) + "\n";

test("the tool accepts one bounded frame for the requested operation", async () => {
  const command = await codingChatCommand({ operation: "send", message: "'; echo unsafe" });
  assert.ok(!command.includes("'; echo unsafe"));
  assert.equal(codingChatResult(stdout({ accepted: true }), "read"), null);
  assert.equal(codingChatResult(stdout({ accepted: true }) + stdout({ accepted: true }), "send"), null);
  assert.equal(codingChatResult(stdout({ messages: [{ role: "assistant", text: "x".repeat(1801) }], next: null }), "read"), null);
});

test("chat scopes and page references follow the approved host, provider and grant", async t => {
  const dataDir = await mkdtemp(join(tmpdir(), "iphone-chat-"));
  t.after(() => rm(dataDir, { force: true, recursive: true }));
  const requests = [];
  const state = {};
  let approval = false;
  const agents = createCodingAgents({ enabled: true, dataDir, execute: async (_file, _args, { input }) => {
    const payload = /const codingChatPayload = "([A-Za-z0-9+/=]+)";/.exec(input)[1];
    const request = JSON.parse(Buffer.from(payload, "base64"));
    requests.push(request);
    if (request.operation === "list") return { stdout: stdout({ chats: [{ id: native, title: "Fixture",
      project: "/work/example", updated: 0, status: "idle" }], next: "fixture-page" }) };
    if (request.operation === "read") return { stdout: stdout({ messages: [{ role: "assistant", text: "Fixture answer" }], next: null }) };
    return { stdout: "" };
  } });
  const origin = { sourceRow: 6, chatId: 5 };
  const invoke = (operation, args, chatOrigin = origin) => agents.tools({ state, run: "conversation", chatOrigin, ask: async () => approval })
    .find(tool => tool.name === "agent_chat_" + operation).run({ ...target, ...args });
  assert.match((await invoke("list")).error, /permission/);
  assert.match((await invoke("access", { access: "read" })).error, /not recorded/);
  assert.equal(requests.length, 0);
  approval = true;
  assert.equal((await invoke("access", { access: "read" })).access, "read");
  assert.ok(settingsSchema.safeParse(state.autonomy.settings).success);
  const listed = await invoke("list", { project: "/work/example" });
  const ref = listed.chats[0].ref;
  assert.ok(!JSON.stringify(listed).includes(native));
  assert.equal((await invoke("read", { ref })).messages[0].text, "Fixture answer");
  assert.equal(requests[1].id, native);
  assert.match((await invoke("list", { cursor: listed.next })).error, /different listing/);
  assert.match((await invoke("read", { ref, agent: "claude" })).error, /permission/);
  approval = false;
  assert.match((await invoke("send", { ref, message: "Reply with test." }, {})).error, /verified direct owner message/);
  assert.match((await invoke("send", { ref, message: "Reply with test." })).error, /not approved/);
  approval = true;
  assert.match((await invoke("send", { ref, message: "Reply with test." })).error, /Check the original chat/);
  assert.match((await invoke("send", { ref, message: "Reply with test." })).error, /already submitted/);
  assert.equal(requests.filter(request => request.operation === "send").length, 1);
  await invoke("access", { access: "none" });
  await invoke("access", { access: "read" });
  assert.match((await invoke("read", { ref })).error, /expired/);
  assert.ok(!agents.tools({ state, run: "goal" }).some(tool => tool.name.startsWith("agent_chat")));
});

test("chat permission changes tell the assistant when they become effective", async t => {
  const dataDir = await mkdtemp(join(tmpdir(), "iphone-chat-"));
  t.after(() => rm(dataDir, { force: true, recursive: true }));
  let saved = {};
  let requests = 0;
  const state = {};
  const agents = createCodingAgents({ enabled: true, dataDir, readOwnerState: async () => saved, execute: async () => {
    requests += 1;
    return { stdout: stdout({ chats: [], next: null }) };
  } });
  const turn = () => Object.fromEntries(agents.tools({ state, run: "conversation", askChat: async () => true })
    .map(tool => [tool.name, tool.run]));
  const first = turn();
  assert.equal((await first.agent_chat_access({ ...target, access: "read" })).effectiveAfterReply, true);
  assert.match((await first.agent_chat_list(target)).error, /takes effect/);
  saved = structuredClone(state);
  const next = turn();
  assert.deepEqual((await next.agent_chat_list(target)).chats, []);
  await next.agent_chat_access({ ...target, access: "none" });
  assert.match((await next.agent_chat_list(target)).error, /just revoked/);
  assert.equal(requests, 1);
});
