import assert from "node:assert/strict";
import test from "node:test";
import { z } from "zod";
import { actionTools } from "./build-action-tools.mjs";
import { connectScraper } from "../adapters/mcp-client.mjs";

const connected = { connectionId: "example" };
const email = { ...connected, to: "fixture@example.com", subject: "Fixture", body: "Synthetic test" };
const startDateTime = "2026-12-03T14:00:00-07:00";
const endDateTime = "2026-12-03T14:30:00-07:00";
const joinUrl = "https://zoom.example/j/876";
const eventLink = "https://calendar.example/e/event-12";
const channel = "C123456";
const dateFields = { startDateTime, endDateTime };
const wrapped = result => ({ ok: true, result });
const textResult = value => wrapped({ content: [{ type: "text", text: JSON.stringify(value) }] });
const select = (mcp, name) => actionTools({ mcp }).find(tool => tool.name === name);

function uncertain(value) {
  assert.deepEqual(Object.keys(value), ["error"]);
  assert.match(value.error, /outcome is unknown.*check with the provider/);
}

test("connected actions require operation-specific positive receipts", async t => {
  const cases = [
    ["email_draft_reply", { ...connected, threadId: "thread-1", parentMessageId: "msg-1", body: "Reply" },
      { ok: true, draft: { status: "draft_created", draftId: "draft-1", sent: false, replay: true } },
      { saved: "draft", draftId: "draft-1", did: "Saved a reply draft in Gmail" },
      [{ ok: true, draft: { status: "draft_created", id: "draft-1" } }, { ok: true, draft: { draftId: "draft-1", sent: true } }]],
    ["email_draft_new", { ...email, to: [email.to] }, textResult({ id: "draft-2" }),
      { saved: "draft", draftId: "draft-2", did: "Saved a draft to fixture@example.com: Fixture" },
      [wrapped({ messageId: "msg-1" }), wrapped({ draft: { id: "draft-2", success: false } }), { ...textResult({ id: "draft-2" }), sent: true }]],
    ["email_send_new", email, wrapped({ status: "complete", messageId: "msg-2", replay: true }),
      { sent: true, to: email.to, did: "Sent an email to fixture@example.com: Fixture" },
      [wrapped({ status: "complete", messageId: " " }), wrapped({ id: "msg-2" }), wrapped({ status: "outcome_unknown", messageId: "msg-2" }),
        wrapped({ status: "complete", messageId: "msg-2", sent: false }),
        { ok: true, sent: false, result: { status: "complete", messageId: "msg-2" } },
        wrapped({ sent: false, structuredContent: { status: "complete", messageId: "msg-2", sent: true } }),
        { ...textResult({ status: "complete", messageId: "msg-2" }), sent: "true" }]],
    ["email_send_draft", { ...connected, draftId: "draft-1", about: "Follow-up" },
      wrapped({ structuredContent: { id: "msg-3" } }),
      { sent: true, did: "Sent the draft: Follow-up" }, [wrapped({ draftId: "draft-1" }), textResult({ id: "msg-3", isError: true })]],
    ["email_file", { ...connected, messageId: "msg-4", action: "archive" }, wrapped({ id: "msg-4" }),
      { done: "archive", did: "Filed a message (archive)" }, [wrapped({ id: "different-message" })]],
    ["calendar_event_create", { ...connected, ...dateFields, summary: "Fixture", description: "Plan", attendees: [] },
      wrapped({ id: "event-12", status: "confirmed", htmlLink: eventLink }),
      { created: true, eventId: "event-12", link: eventLink, did: "Created the event “Fixture”" }, [{ ok: true, event: { htmlLink: eventLink } }, { ok: true, created: false, result: { id: "event-12" } }]],
    ["calendar_event_change", { ...connected, eventId: "event-12", summary: "Fixture" },
      textResult({ id: "event-12", status: "confirmed" }),
      { changed: true, did: "Changed the calendar event “Fixture”" }, [wrapped({ id: "different-event" })]],
    ["zoom_meeting_create", { ...connected, startDateTime, topic: "Fixture", agenda: "Plan" }, wrapped({ id: 876, join_url: joinUrl }),
      { created: true, joinUrl, meetingId: 876, did: "Created the Zoom meeting “Fixture”" },
      [wrapped({ join_url: joinUrl }), wrapped({ id: 876, join_url: "http://zoom.example/j/876" }), wrapped({ id: 876, join_url: "https:broken" })]],
    ["slack_message_send", { ...connected, channel, text: "Hello" }, wrapped({ ok: true, channel, ts: "12345.98" }),
      { sent: true, did: "Sent a Slack message to C123456" }, [wrapped({ ok: true, ts: "12345.98" }), wrapped({ ok: true, channel: "C654321", ts: "12345.98" }),
        wrapped({ ok: true, channel, ts: "text" }), wrapped({ ok: false, channel, ts: "12345.98" })]],
  ];

  for (const [name, args, receipt, expected, badReceipts] of cases) {
    await t.test(name, async () => {
      const withResult = response => select({ has: () => true, call: async () => response }, name).run(args);
      assert.deepEqual(await withResult(receipt), expected);
      for (const bad of [undefined, {}, { ok: true }, wrapped({}), { ...receipt, ok: false }, { ...receipt, success: false },
        { ...receipt, error: "provider detail" }, wrapped({ content: [{ type: "text", text: "{" }] }), ...badReceipts]) {
        uncertain(await withResult(bad));
      }
    });
  }
});

test("a connected action that lost its acknowledgment stays unknown", async () => {
  let attempts = 0;
  const request = async (_url, { body }) => {
    const { id, method, params } = JSON.parse(body);
    const reply = result => Response.json({ jsonrpc: "2.0", id, result });
    if (method === "tools/list") {
      return reply({ tools: ["memory_get", "memory_put", "gmail_send_message"].map(name => ({ name })) });
    }
    if (method === "server/discover") return reply({});
    assert.equal(method, "tools/call");
    assert.equal(params.name, "gmail_send_message");
    attempts++;
    return new Response("lost acknowledgment", { status: 502 });
  };
  const mcp = await connectScraper("synthetic-key", request);
  const action = select(mcp, "email_send_new");
  uncertain(await action.run(email));
  uncertain(await action.run(email));
  assert.equal(attempts, 1);
});

test("Gmail filing advertises and dispatches each supported label operation", async () => {
  const operations = {
    archive: { removeLabelIds: ["INBOX"] }, to_inbox: { addLabelIds: ["INBOX"] },
    mark_read: { removeLabelIds: ["UNREAD"] }, mark_unread: { addLabelIds: ["UNREAD"] },
    star: { addLabelIds: ["STARRED"] }, unstar: { removeLabelIds: ["STARRED"] },
  };
  const calls = [];
  const messageId = "msg-4";
  const tool = select({ has: () => true, async call(name, args) {
    calls.push({ name, args });
    return wrapped({ id: messageId });
  } }, "email_file");
  const advertised = z.toJSONSchema(tool.schema, { io: "input" }).properties.action.enum;
  assert.deepEqual(advertised, Object.keys(operations));

  for (const action of advertised) {
    assert.deepEqual(await tool.run(tool.schema.parse({ ...connected, messageId, action })),
      { done: action, did: `Filed a message (${action.replace("_", " ")})` });
    assert.equal(calls.length, 1);
    const { name, args: { idempotencyKey, ...request } } = calls.pop();
    assert.equal(name, "call_service_connection_action");
    assert.deepEqual(request, {
      ...connected, tool: "modify-message", args: { id: messageId, ...operations[action] }, confirmed: true,
    });
    assert.match(idempotencyKey, /^ea-[a-f0-9]{40}$/);
  }
});

test("Gmail filing rejects unknown actions at the schema and direct runner", async () => {
  let calls = 0;
  const tool = select({ has: () => true, async call() { calls++; } }, "email_file");
  for (const action of ["delete", "constructor", "toString", "__proto__", ["archive"], undefined]) {
    const args = { ...connected, messageId: "msg-4", action };
    assert.equal(tool.schema.safeParse(args).success, false);
    assert.deepEqual(await tool.run(args), { error: "Invalid filing action." });
  }
  assert.equal(calls, 0);
});

test("only JSON-RPC 2.0 wire receipts can confirm a connected action", async () => {
  let actionVersion = "2.0";
  let attempts = 0;
  const request = async (_url, { body }) => {
    const { id, method, params } = JSON.parse(body);
    if (method === "tools/list") {
      return Response.json({ jsonrpc: "2.0", id, result: {
        tools: ["memory_get", "memory_put", "gmail_send_message"].map(name => ({ name })),
      } });
    }
    if (method === "server/discover") return Response.json({ jsonrpc: "2.0", id, result: {} });
    assert.equal(method, "tools/call");
    assert.equal(params.name, "gmail_send_message");
    attempts++;
    return Response.json({ jsonrpc: actionVersion, id, result: {
      structuredContent: wrapped({ status: "complete", messageId: "msg-2" }),
    } });
  };
  const mcp = await connectScraper("synthetic-key", request);
  assert.deepEqual(await select(mcp, "email_send_new").run(email),
    { sent: true, to: email.to, did: "Sent an email to fixture@example.com: Fixture" });

  actionVersion = "1.0";
  const action = select(mcp, "email_send_new");
  uncertain(await action.run(email));
  uncertain(await action.run(email));
  assert.equal(attempts, 2);
});

test("pre-dispatch denial is distinct from an unknown connected action", async () => {
  let available = true;
  let attempts = 0;
  const mcp = { has: () => available, async call() { attempts++; } };
  const action = select(mcp, "email_send_new");
  available = false;
  assert.deepEqual(await action.run(email), { error: "This connected action was rejected. Nothing was sent or changed." });
  assert.equal(attempts, 0);

  const response = { ok: true, draft: { actionId: "act-1", status: "draft_not_created", code: "draft_unavailable", sent: false, replay: true } };
  const reply = { ...connected, threadId: "thread-1", parentMessageId: "msg-1", body: "Reply" };
  const runReply = result => select({ has: () => true, call: async () => result }, "email_draft_reply").run(reply);
  assert.match((await runReply(response)).error, /Nothing was sent or changed/);
  uncertain(await runReply({ ...response, draft: { ...response.draft, draftId: "unexpected" } }));
  uncertain(await runReply({ ok: false, error: "Nothing was sent or changed" }));
  for (const error of [new Error("502"), new SyntaxError("malformed RPC"), new DOMException("timed out", "TimeoutError")]) {
    uncertain(await select({ has: () => true, async call() { throw error; } }, "email_send_new").run(email));
  }
});

test("confirmed connected activity preserves its output and idempotency key", async () => {
  const calls = [];
  const mcp = { has: () => true, async call(name, args) {
    calls.push({ name, args });
    return wrapped({ status: "complete", messageId: "msg-2", replay: calls.length > 1 });
  } };
  const first = await select(mcp, "email_send_new").run(email);
  const replay = await select(mcp, "email_send_new").run(email);
  assert.deepEqual(first, { sent: true, to: email.to, did: "Sent an email to fixture@example.com: Fixture" });
  assert.deepEqual(replay, first);
  assert.deepEqual(calls[0], calls[1]);
  assert.equal(calls[0].args.confirmed, true);
  assert.match(calls[0].args.idempotencyKey, /^ea-[a-f0-9]{40}$/);

  const legacy = select({ has: () => true, call: async () => ({ ok: true, draft: { id: "draft-legacy" } }) }, "email_draft_reply");
  assert.deepEqual(await legacy.run({ ...connected, threadId: "thread-1", parentMessageId: "msg-1", body: "Reply" }),
    { saved: "draft", draftId: "draft-legacy", did: "Saved a reply draft in Gmail" });
});
