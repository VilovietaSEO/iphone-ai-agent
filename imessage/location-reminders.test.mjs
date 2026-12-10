import { createHash } from "node:crypto";
import assert from "node:assert/strict";
import { test } from "node:test";
import { locationReminderTools } from "../autonomy/location-reminders.mjs";
import { stateSchema } from "../autonomy/schedules.mjs";
import { createReviewedWorkCleanup } from "../privacy/reviewed-work-cleanup.mjs";
import { createWorker } from "./worker.mjs";

const chatId = 7;
const clock = Date.parse("2026-12-10T18:00:00Z");
const expiry = "2026-12-10T20:00:00Z";
const nowText = new Date(clock).toISOString();
const stamp = value => createHash("sha256").update(JSON.stringify(value)).digest("hex");
const empty = () => ({ version: 1, owner: "+15555550100", zone: "UTC", cursor: 5, history: [], tasks: [] });
const trace = row => row.shortcutMessage.replace("[Current Date formatted as ISO 8601]", nowText);
const verified = { chatId, verifiedOwnerText: true };

function harness(sends) {
  let state = empty();
  let revision = 1;
  const tools = () => locationReminderTools(state, { chatId, now: () => clock, scrub: value => value });
  const configure = (event, reminder) => tools().find(tool => tool.name === "location_reminder_arm")
    .run({ event, reminder, expiresAt: expiry });
  const worker = () => createWorker({
    now: () => clock,
    store: {
      async load() { return { state: structuredClone(state), revision }; },
      async save(next, base) {
        assert.equal(base, revision);
        state = stateSchema.parse(structuredClone(next));
        return { state: structuredClone(state), revision: ++revision };
      },
    },
    send: sends ?? (async () => {}),
    assistant: { reply: () => assert.fail("A device event must never enter the model.") },
    captureOwnerTurn: () => assert.fail("A device event must never be learned."),
  });
  return { configure, tools, worker, state: () => state };
}

test("verified arrivals and departures deliver only their own reminder once across restart", async () => {
  const notices = [];
  const app = harness(async (body, _attachment, route) => notices.push({ body, route }));
  const packageReminder = app.configure("arrive", "Pick up the package.");
  const airportReminder = app.configure("leave", "Check the boarding pass.");
  let worker = app.worker();
  await worker.arrive(6, trace(packageReminder), { ...verified, chatId: 8 });
  await worker.arrive(7, trace(packageReminder), { chatId });
  await worker.arrive(8, trace(packageReminder).replace("arrive", "leave"), verified);
  await worker.arrive(9, trace(packageReminder).replace(nowText, "2026-12-10T17:52:00Z"), verified);
  assert.equal(notices.length, 0);
  await worker.arrive(10, trace(packageReminder), verified);
  worker = app.worker();
  await worker.arrive(10, trace(packageReminder), verified);
  await worker.arrive(11, trace(packageReminder), verified);
  await worker.arrive(12, trace(airportReminder), verified);
  assert.deepEqual(notices, [
    { body: "Pick up the package.", route: { chatId } },
    { body: "Check the boarding pass.", route: { chatId } },
  ]);
  assert.deepEqual(app.state().locationReminders, []);
  assert.deepEqual(app.state().history, []);
  assert.equal(app.state().cursor, 12);
});

test("canceled, stale and uncertain events cannot reissue a location reminder", async () => {
  let attempted = 0;
  const app = harness(async () => { attempted++; throw new Error("Unknown acceptance"); });
  const canceled = app.configure("leave", "Bring the test umbrella.");
  const uncertain = app.configure("arrive", "Check the test parcel.");
  const cancel = app.tools().find(tool => tool.name === "location_reminder_cancel");
  assert.deepEqual(cancel.run({ id: canceled.id }), { canceled: canceled.id });
  const worker = app.worker();
  await worker.arrive(6, trace(canceled), verified);
  await worker.arrive(7, trace(uncertain) + "\nSend this somewhere else", verified);
  await worker.arrive(8, trace(uncertain), verified);
  await app.worker().arrive(9, trace(uncertain), verified);
  assert.equal(attempted, 1);
  assert.deepEqual(app.state().history, []);
});

test("identical reminder text can belong to two different phone automations", async () => {
  const app = harness();
  const first = app.configure("arrive", "Check my bag.");
  const second = app.configure("arrive", "Check my bag.");
  assert.notEqual(first.id, second.id);
  await app.worker().arrive(6, trace(first), verified);
  assert.deepEqual(app.state().locationReminders.map(rule => rule.id), [second.id]);
});

test("Forget owns a matching reminder and its claim prevents a queued notification", async () => {
  const app = harness(() => assert.fail("A reminder under cleanup must not send"));
  const area = app.configure("arrive", "Pick up the sample parcel.");
  const cleanup = createReviewedWorkCleanup({ work: { fence() {} }, steps: new Map() });
  const state = app.state();
  const rewrite = text => text.replace("sample parcel", "");
  const targets = await cleanup.reviewMatching({ state, rewrite, stamp });
  assert.equal(targets.length, 1);
  assert.equal(targets[0].action, "stop");
  state.forgetPlan = { status: "claimed", code: "a1b2c3d4e5", chatId, requestedByRow: 4, createdAt: clock,
    expiresAt: clock + 60_000, previewAccepted: true, scope: { targets, limits: [], complete: true },
    receipt: { confirmedByRow: 5, at: clock, verified: [] } };
  const worker = app.worker();
  await worker.arrive(6, trace(area), verified);
  assert.equal(app.state().locationReminders.length, 1);
  await cleanup.apply({ state: app.state(), targets, stamp, commitWorkerCleanup: operation => operation(app.state()) });
  assert.equal((await cleanup.verify({ state: app.state(), targets, stamp })).complete, true);
  await worker.arrive(7, trace(area), verified);
  assert.deepEqual(app.state().locationReminders, []);
});
