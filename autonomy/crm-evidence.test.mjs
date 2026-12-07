import assert from "node:assert/strict";
import test from "node:test";
import { createCrmEvidence } from "./crm-evidence.mjs";

const message = {
  from: "Alex Park <alex@example.test>",
  text: "Send the February renewal draft.",
  subject: "February renewal",
  sentAt: "2026-12-07T16:00:00Z",
};
const thread = { ok: true, messages: [message] };
const task = { evidence: "mail", entityIds: ["one"], title: "Send the February renewal draft." };
const log = { evidence: "mail", entityIds: ["one"], activityType: "email", occurredAt: message.sentAt,
  title: message.subject, content: message.text };

function fixture(name = "gmail_get_thread", result = thread) {
  const evidence = createCrmEvidence();
  evidence.observe("mail", name, { threadId: "thread" }, result);
  for (const [entityId, email] of [["one", "alex@example.test"], ["two", "alex@other.test"]]) {
    evidence.observe(entityId, "crm_person_get", { entityId },
      { ok: true, record: { entityId, displayName: "Alex Park", props: { email } } });
  }
  return evidence;
}

test("scheduled CRM tasks and activities bind to the same message, contact and event time", () => {
  const evidence = fixture();
  assert.equal(evidence.work(task), true);
  assert.equal(evidence.work(log), true);
  assert.equal(evidence.work({ ...task, entityIds: ["two"] }), false);
  assert.equal(evidence.work({ ...task, entityIds: ["unread"] }), false);
  assert.equal(evidence.work({ ...task, title: "Send the February renewal contract." }), false);
  assert.equal(evidence.work({ ...log, occurredAt: "2026-12-07T16:01:00Z" }), false);
  assert.equal(evidence.work({ ...log, content: "The contract is signed." }), false);
});

test("previews, partial or pending results, searches and reused call IDs cannot authorize writes", () => {
  for (const result of [{ ...thread, preview: false }, { ...thread, partial: true },
    { ...thread, messages: [] }, { ...thread, status: "pending" },
    { data: { thread: { ...thread, has_more: true } } }]) {
    assert.equal(fixture("gmail_get_thread", result).work(task), false);
  }
  assert.equal(fixture("gmail_search_messages").work(task), false);
  const evidence = fixture();
  evidence.observe("mail", "gmail_get_thread", { threadId: "thread" }, thread);
  assert.equal(evidence.work(task), false);
});

test("HTML-only Gmail requires a complete text read of a message anchored in the same thread and account", () => {
  const evidence = fixture("gmail_search_messages");
  const mail = { ...message, text: undefined, htmlBody: "<p>Send the February renewal draft.</p>", textBody: null,
    messageId: "message", threadId: "thread", bodyComplete: true };
  const exact = { ...mail, htmlBody: null, textBody: message.text, representation: "text" };
  const args = { connectionId: "account", messageId: "message", representation: "text", includeRawArtifact: false };
  evidence.observe("thread", "gmail_get_thread", { connectionId: "account", threadId: "thread" },
    { ok: true, thread: { threadId: "thread", complete: true, messages: [mail] } });
  assert.equal(evidence.work({ ...log, evidence: "thread" }), false);
  evidence.observe("other-account", "gmail_get_message", { ...args, connectionId: "other" }, { ok: true, message: exact });
  assert.equal(evidence.work({ ...log, evidence: "other-account" }), false);
  evidence.observe("different-thread", "gmail_get_message", args, { ok: true, message: { ...exact, threadId: "other" } });
  assert.equal(evidence.work({ ...log, evidence: "different-thread" }), false);
  evidence.observe("partial-body", "gmail_get_message", args, { ok: true, message: { ...exact, bodyComplete: false } });
  assert.equal(evidence.work({ ...log, evidence: "partial-body" }), false);
  evidence.observe("exact-body", "gmail_get_message", args, { ok: true, message: exact });
  assert.equal(evidence.work({ ...log, evidence: "exact-body" }), true);
});

test("Slack thread evidence resolves the exact author on the same connected workspace", () => {
  const evidence = fixture("gmail_search_messages");
  const ts = "1796659200.123456";
  const args = { connectionId: "workspace", tool: "get-thread-replies", args: { channel_id: "C123", thread_ts: ts } };
  const profile = { ok: true, result: { ok: true, user: { id: "U123", real_name: "Alex Park",
    profile: { email: "alex@example.test" } } } };
  const threadRead = { ok: true, result: { ok: true, has_more: false, messages: [{ ts, user: "U123", text: message.text }] } };
  evidence.observe("thread", "read_service_connection", args, threadRead);
  const evidenceTask = { ...task, evidence: "thread" };
  const user = { connectionId: "other", tool: "get-user-info", args: { user: "U123" } };
  evidence.observe("unrelated-profile", "read_service_connection", { ...user }, profile);
  assert.equal(evidence.work(evidenceTask), false);
  evidence.observe("wrong-profile", "read_service_connection", { ...user, connectionId: "workspace", args: { user: "U234" } }, profile);
  assert.equal(evidence.work(evidenceTask), false);
  evidence.observe("matching-profile", "read_service_connection", { ...user, connectionId: "workspace" }, profile);
  assert.equal(evidence.work(evidenceTask), true);
  evidence.observe("partial-thread", "read_service_connection", args, { ok: true, result: { ...threadRead.result, has_more: true } });
  assert.equal(evidence.work({ ...evidenceTask, evidence: "partial-thread" }), false);
});
