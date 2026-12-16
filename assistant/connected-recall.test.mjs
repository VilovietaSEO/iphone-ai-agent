import assert from "node:assert/strict";
import test from "node:test";
import { createConnectedRecall } from "./create-connected-recall.mjs";

const schema = (connection = false) => ({
  type: "object",
  properties: { query: { type: "string" }, limit: { type: "integer", minimum: 1, maximum: 25 },
    ...(connection ? { connectionId: { type: "string" } } : {}) },
  required: connection ? ["query", "connectionId"] : ["query"],
  additionalProperties: false,
});
const discover = (name, inputSchema = schema()) => ({ name, kind: "read", inputSchema });
const ready = (connectionId, provider = "google-mail") => ({ provider, connectionId, status: "connected" });
const gmail = (subject, messageId = "m-4") => ({
  messageId, threadId: "thread-12", subject, snippet: "Excerpt", sentAt: "2026-12-04T18:00:00Z",
});
const gmailPage = (messages, complete = true) => ({
  ok: true, messages, complete, truncated: !complete, nextCursor: complete ? null : "more",
});
const crmPage = items => ({ ok: true, items, pageInfo: { hasNextPage: false, endCursor: null } });
const fixture = (catalog, read, connections = [], other = {}) => {
  const calls = [];
  return {
    calls,
    recall: createConnectedRecall({
      mcp: {
        catalog,
        async call(name, args, timeout) {
          calls.push({ name, ...args });
          assert.ok(timeout > 0 && timeout <= 8_000);
          return read(name, args);
        },
      },
      readAccounts: async () => ({ connections, omittedConnections: 0 }),
      ...other,
    }),
  };
};

test("broad Gmail recall searches every ready mailbox while excluding Slack", async () => {
  const { recall, calls } = fixture([
    discover("gmail_search_messages", schema(true)), discover("slack_search_messages", schema(true)),
  ], (_name, args) => gmailPage([gmail(args.connectionId)]), [
    { ...ready("disconnected"), status: "expired" }, { ...ready("reconnect"), reconnectRequired: true },
    ready("g-1"), ready("g-2", "gmail"), ready("g-3"), ready("s-parent", "slack"),
  ]);
  const answer = await recall.communications("Acme", { providers: ["gmail"] });
  assert.deepEqual(calls, ["g-1", "g-2", "g-3"].map(connectionId =>
    ({ name: "gmail_search_messages", connectionId, query: "Acme", limit: 4 })));
  assert.equal(answer.status, "partial");
  assert.ok(answer.coverage.includes("Gmail account coverage limited"));
  assert.deepEqual(answer.results.map(row => row.ref), ["g-1", "g-2", "g-3"].map(connectionId =>
    ({ provider: "gmail", type: "message", id: "m-4", threadId: "thread-12", connectionId })));
});

test("named Gmail recall only searches the exact mailbox even when it is later in the inventory", async () => {
  const { recall, calls } = fixture([discover("gmail_search_messages", schema(true))],
    () => gmailPage([]), [
      ready("g-first"),
      { ...ready("g-second"), providerAccountEmail: "mail@example.net" },
      { ...ready("g-third"), providerAccountEmail: "mail@example.org" },
    ]);
  const answer = await recall.communications("Acme", { mailbox: "MAIL@example.org", providers: ["gmail"] });
  assert.equal(answer.status, "ok");
  assert.deepEqual(calls, [{ name: "gmail_search_messages", connectionId: "g-third", query: "Acme", limit: 4 }]);
  calls.length = 0;
  assert.equal((await recall.communications("Acme", { mailbox: "other@example.org", providers: ["gmail"] })).status, "unavailable");
  assert.deepEqual(calls, []);
});

test("mixed communications routes keep valid native Slack scope and report failed Gmail without provider diagnostics", async () => {
  const { recall, calls } = fixture([
    discover("gmail_search_messages", schema(true)), discover("slack_search_messages", schema(true)),
  ], name => {
    if (name === "gmail_search_messages") throw new Error("private provider response");
    return { ok: true, messages: { total: 1, matches: [{
      ts: "1764871200.045600", thread_ts: "1764871000.001000", text: "Acme decision", channel: { id: "im7", name: "acme" },
    }] } };
  }, [ready("gmail-owner"), ready("slack-owner", "slack")]);
  const { status, coverage, results } = await recall.communications("Acme");
  assert.equal(calls.length, 2);
  assert.equal(status, "partial");
  assert.deepEqual(coverage, ["Gmail account 1 unavailable", "Slack account 1"]);
  assert.deepEqual(results[0].ref, { provider: "slack", type: "message", id: "1764871200.045600",
    connectionId: "slack-owner", channelId: "im7", threadId: "1764871000.001000" });

  const page = async messages => fixture([discover("slack_search_messages", schema(true))],
    () => ({ ok: true, messages }), [ready("slack-owner", "slack")]).recall.communications("Acme", { providers: ["slack"] });
  assert.deepEqual(await page({ total: 0, matches: [] }),
    { status: "ok", coverage: ["Slack account 1"], results: [] });
  for (const messages of [{ matches: [] }, { total: -1, matches: [] }, { total: "0", matches: [] },
    { total: 0, matches: [{ ts: "1764871200.045600", text: "Acme", channel: { id: "im7" } }] }]) {
    assert.deepEqual(await page(messages), { status: "unavailable", coverage: ["Slack account 1 unavailable"], results: [] });
  }
});

test("CRM distinguishes covered empty results, malformed output, and unvalidated or non-read discovery", async () => {
  const organization = { entityId: "org-native", displayName: "Acme", domain: "crm_organization", entityKind: "organization",
    content: "Relationship record", updatedAt: "2026-12-03T17:00:00-05:00" };
  const catalog = [discover("crm_person_search"), discover("crm_organization_search")];
  const { recall } = fixture(catalog, name => crmPage(name === "crm_person_search" ? [] : [organization]));
  assert.deepEqual(await recall.crm("Acme"), {
    status: "ok", coverage: ["CRM people", "CRM organizations"], results: [{ title: "Acme",
      summary: "Relationship record", at: "2026-12-03T22:00:00.000Z",
      ref: { provider: "crm", type: "organization", id: "org-native" } }],
  });
  const malformed = fixture(catalog, name => name === "crm_person_search" ? { ok: true, results: [] }
    : crmPage([{ ...organization, domain: "research_organization" }]));
  assert.deepEqual(await malformed.recall.crm("Acme"),
    { status: "unavailable", coverage: ["CRM people unavailable", "CRM organizations unavailable"], results: [] });
  const blocked = fixture([{ ...catalog[0], kind: "write" },
    discover("crm_organization_search", { ...schema(), oneOf: [{ type: "object" }] }),
    discover("slack_search_messages", schema())], () => crmPage([]), [ready("slack-owner", "slack")]);
  assert.equal((await blocked.recall.crm("Acme")).status, "unavailable");
  assert.equal((await blocked.recall.communications("Acme", { providers: ["slack"] })).status, "unavailable");
  assert.deepEqual(blocked.calls, []);
});

test("connected pages cap evidence and keep incomplete or malformed previews distinguishable from an empty mailbox", async () => {
  const catalog = [discover("gmail_search_messages", schema(true))];
  const page = fixture(catalog, () => gmailPage(Array.from({ length: 4 }, (_, index) =>
    gmail("T".repeat(180), `message-${index}`)), false), [ready("g-1"), ready("g-2")]);
  const bounded = await page.recall.communications("Acme", { providers: ["gmail"] });
  assert.equal(bounded.status, "partial");
  assert.equal(bounded.results.length, 4);
  assert.equal(bounded.results[0].title.length, 160);
  assert.ok(bounded.coverage.includes("Results capped at four"));

  const empty = fixture(catalog, () => gmailPage([]), [ready("g-1")]);
  assert.deepEqual(await empty.recall.communications("Acme", { providers: ["gmail"] }),
    { status: "ok", coverage: ["Gmail account 1"], results: [] });
  const invalid = fixture(catalog, () => gmailPage([{ subject: "No ID" }]), [ready("g-1")]);
  assert.equal((await invalid.recall.communications("Acme", { providers: ["gmail"] })).status, "unavailable");
});

test("meetings reads a 60-day calendar window without a receipt, checks query bounds, and retains event scope", async () => {
  const calendarCalls = [];
  const original = { eventId: "event-1", title: "Acme", start: "2026-12-04", connectionId: "c-1" };
  const { recall } = fixture([], () => null, [], {
    now: () => Date.parse("2026-12-04T19:30:00.000Z"),
    async calendarRead(args, options) {
      calendarCalls.push({ args, options });
      return { calendarsRead: 2, calendarsOmitted: 1, events: [original, { ...original, connectionId: "c-2" }] };
    },
  });
  const response = await recall.meetings("Acme");
  assert.equal(response.status, "partial");
  assert.deepEqual(calendarCalls, [{
    args: { from: "2026-11-04T19:30:00.000Z", to: "2027-01-03T19:30:00.000Z", search: "Acme" },
    options: { recordEvidence: false, maxAccounts: 2 },
  }]);
  assert.deepEqual(response.results.map(row => row.ref), ["c-1", "c-2"].map(connectionId =>
    ({ provider: "google-calendar", type: "event", id: "event-1", connectionId, calendarId: "primary" })));
  assert.equal((await recall.meetings("a".repeat(101))).status, "unavailable");
  assert.equal(calendarCalls.length, 1);
});
