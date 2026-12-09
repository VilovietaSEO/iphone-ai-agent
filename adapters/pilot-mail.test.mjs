import { test } from "node:test";
import assert from "node:assert/strict";
import { createPilotMail, pilotMailConfig } from "./pilot-mail.mjs";
import { createPermissionRouter } from "../permission/permission-router.mjs";

const alias = "pilot@agents.example.test";
const correspondent = "desk@venue.example";
const sentAt = "2026-12-09T16:00:00.000Z";
const now = () => Date.parse(sentAt);

function fixture({ sendKey = "test-only-send-key", status = 200, receipt, clock = now } = {}) {
  const calls = [];
  const fetched = [];
  let readKeys = [];
  let details = {};
  const config = pilotMailConfig({ alias, readKey: "test-only-read-key", sendKey });
  const pilot = createPilotMail({
    config, now: clock,
    async fetcher(url, options) {
      calls.push({ url, options });
      if (options.method === "POST") {
        fetched.push({ url, options });
        return Response.json(receipt ?? { id: "<test-email-1@agents.example.test>" }, { status });
      }
      if (url.pathname.endsWith("/events")) return Response.json({ items: readKeys });
      const key = url.pathname.split("/").at(-1);
      return Response.json(details[key]);
    },
  });
  return { pilot, calls, fetched, receive(matches, bodies) { readKeys = matches; details = bodies; } };
}

test("a blocked booking continues by approved email, survives restart, and only returns the matched venue reply", async () => {
  let time = now();
  const { pilot, calls, fetched, receive } = fixture({ clock: () => time });
  const state = {};
  const router = createPermissionRouter({ adapters: [pilot.adapter], now });
  // Web form requires a local number. Prepare the alternate route with exact terms.
  const offer = await router.prepare("pilot_mail_send", {
    to: correspondent, subject: "Table for two on Friday", text: "Could you confirm a table for two at 7 pm on Friday?",
  });
  assert.match(offer.details, /Table for two on Friday/);
  assert.equal(router.hasPolicy(state, offer, 1, "proceed"), false);
  const pending = router.route(state, offer, 1, undefined, "proceed");
  assert.match(pending.text, /Approve permission/);
  assert.equal(fetched.length, 0);

  const resumed = JSON.parse(JSON.stringify(state));
  const restarted = createPermissionRouter({ adapters: [pilot.adapter], now });
  const code = resumed.permissionRouting.requests[0].code;
  assert.match(restarted.command(resumed, { action: "approve", code }, 2).text, /no longer pending/);
  assert.match(restarted.command(resumed, { action: "approve", code, standing: true }, 1).text, /one-time/);
  const { dispatch } = restarted.command(resumed, { action: "approve", code }, 1);
  const receipt = await restarted.execute(dispatch, undefined, async () => restarted.canDispatch(resumed, dispatch));
  assert.equal(receipt.status, "confirmed");
  assert.match(receipt.text, /Delivery and booking are still unconfirmed/);
  assert.equal(restarted.settle(resumed, dispatch, receipt.status), true);
  assert.ok(!restarted.command(resumed, { action: "approve", code }, 1).dispatch);
  assert.equal(fetched.length, 1);
  const [sent] = fetched;
  assert.equal(sent.url.href, "https://api.mailgun.net/v3/agents.example.test/messages");
  assert.equal(sent.options.redirect, "error");
  const body = sent.options.body;
  const reference = receipt.text.match(/IA-[0-9a-f]{16}/)[0];
  assert.equal(body.get("to"), correspondent);
  assert.equal(body.get("from"), alias);
  assert.match(body.get("subject"), new RegExp(reference));
  assert.equal((await pilot.replies.run({ reference, from: correspondent, sentAt })).status, "no_reply");

  time += 60_000;
  const subject = `Re: ${body.get("subject")}`;
  const message = { id: "stored-test-confirm", event: "stored",
    timestamp: Date.parse(sentAt) / 1000,
    message: { recipients: [alias], headers: { subject, from: correspondent } },
    storage: { key: "stored15", url: "https://wrong.example/data" } };
  receive([{ ...message, message: { ...message.message, recipients: ["neighbor@agents.example.test"] } },
    { ...message, message: { recipients: [alias], headers: { from: "other@venue.example", subject } } }, message],
    { stored15: { subject, from: correspondent, recipients: alias,
      "body-plain": "Confirmed: table for two at 7 pm Friday. Booking code BK-412." } });
  const reply = await pilot.replies.run({ reference, from: correspondent, sentAt });
  assert.equal(reply.status, "matched");
  assert.equal(reply.untrustedContent, true);
  assert.match(reply.messages[0].text, /Booking code BK-412/);
  const downloads = calls.filter(item => item.url.pathname.startsWith("/v3/domains/"));
  assert.deepEqual(downloads.map(item => item.url.href), ["https://api.mailgun.net/v3/domains/agents.example.test/messages/stored15"]);
  const query = calls.findLast(item => item.url.pathname.endsWith("/events")).url.searchParams;
  assert.equal(query.get("recipients"), alias);
  assert.equal(query.get("ascending"), "no");
  assert.ok(Number(query.get("begin")) > Number(query.get("end")));
});

test("read-only setup exposes its own inbox and refuses searches past provider retention", async () => {
  const { pilot, calls } = fixture({ sendKey: "" });
  assert.ok(!pilot.send && !pilot.adapter);
  assert.equal((await pilot.inbox.run({})).status, "no_reply");
  const old = await pilot.replies.run({ reference: "IA-1234567890abcdef", from: correspondent, sentAt: "2026-12-01T09:00:00.000Z" });
  assert.match(old.error, /24 hours/);
  assert.equal(calls.length, 1);
});

test("a provider response without a queue receipt never reports a send", async () => {
  const { pilot } = fixture({ receipt: { message: "unknown" } });
  const payload = { to: correspondent, subject: "Booking", text: "Friday" };
  const { binding } = await pilot.adapter.preview(payload);
  const result = await pilot.adapter.execute(payload, { binding,
    canProceed: async () => true, request: { code: "123456789abc", fingerprint: "f", requestedAt: now() } });
  assert.equal(result.status, "unknown");
});
