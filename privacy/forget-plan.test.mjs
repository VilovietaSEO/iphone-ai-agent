import assert from "node:assert/strict";
import { test } from "node:test";
import { createWorker } from "../imessage/worker.mjs";
import { stateSchema } from "../autonomy/schedules.mjs";
import { createForgetCoordinator, forgetCommand } from "./forget-plan.mjs";

const scope = {
  complete: true, limits: ["backups"], targets: [
    { category: "memory", action: "remove", id: "a".repeat(20), version: "1".repeat(20) },
    { category: "work", action: "stop", id: "b".repeat(20), version: "2".repeat(20) },
  ],
};
const title = "private synthetic preference";
const ownerChat = { chatId: 14 };

function fixture() {
  let revision = 1;
  let state = { version: 1, owner: "+15551234567", zone: "America/Denver", cursor: 10, tasks: [], history: [],
    proactivePreference: "Unrelated briefing preference." };
  const store = {
    load: async () => ({ state: structuredClone(state), revision }),
    async save(next, base) {
      assert.equal(base, revision);
      state = stateSchema.parse(structuredClone(next));
      const saved = store.loadWithNextRevision();
      if (f.failClaimReceipt && next.forgetPlan?.status === "claimed") {
        // The receipt was lost after the authoritative save.
        await saved;
        throw Error("fixture save receipt lost");
      }
      return saved;
    },
    loadWithNextRevision() { ++revision; return store.load(); },
  };
  const f = { at: 10000, scope, previewScope: scope, sent: [], ordinary: [], applied: 0, verify: ["memory", "work"], store };
  f.restart = () => createWorker({
    store, now: () => f.at, zone: state.zone,
    assistant: { reply: async (_, text) => { f.ordinary.push(text); return "I’ll keep that in this conversation."; } },
    send: async text => {
      if (f.failTransport) throw Error("fixture timeout");
      f.sent.push(text);
    },
    forgetPlan: createForgetCoordinator({
      now: () => f.at,
      inspect: ({ subject }) => {
        assert.equal(subject, title);
        return f.previewScope;
      },
      revalidate: async () => { await f.beforeRevalidate?.(); return f.scope; },
      apply: async ({ plan, commitWorkerCleanup }) => {
        assert.equal((await store.load()).state.forgetPlan.status, "claimed");
        assert.deepEqual(state.forgetPlan.scope, plan.scope);
        f.applied++;
        if (f.failApply) throw Error("fixture operation uncertain");
        await commitWorkerCleanup(next => { next.todos = []; });
      },
      verify: ({ state: fresh }) => {
        assert.deepEqual(fresh.todos, []);
        return { complete: true, targets: f.verifiedTargets ?? f.scope.targets.filter(item => f.verify.includes(item.category)) };
      },
    }),
  });
  f.preview = worker => worker.arrive(11, "Forget about me: " + title, ownerChat);
  f.plan = async () => (await store.load()).state.forgetPlan;
  return f;
}

test("Forget previews without storing its subject and applies once after a later exact owner reply across restart", async () => {
  const f = fixture();
  await f.preview(f.restart());
  const preview = await f.plan();
  assert.equal(preview.previewAccepted, true);
  assert.equal(f.applied, 0);
  assert.doesNotMatch(JSON.stringify((await f.store.load()).state), /private synthetic preference/);
  assert.match(f.sent[0], /stop 1 related item of future work.*irreversible.*Do you approve this cleanup/u);
  assert.doesNotMatch(f.sent[0], new RegExp(preview.code, "u"));
  const restarted = f.restart();
  await restarted.arrive(12, "Yes", ownerChat);
  assert.equal(f.applied, 0);
  const confirm = `Confirm Forget ${preview.code}`;
  await restarted.arrive(13, confirm, { chatId: 15 });
  assert.equal(f.applied, 0, "the code does not travel to another conversation");
  await restarted.arrive(14, confirm, ownerChat);
  assert.equal((await f.plan()).status, "completed");
  await f.restart().arrive(14, confirm, ownerChat);
  await f.restart().arrive(15, confirm, ownerChat);
  assert.equal(f.applied, 1);
  assert.deepEqual((await f.plan()).receipt.verified, ["memory", "work"]);
  assert.equal((await f.store.load()).state.proactivePreference, "Unrelated briefing preference.");
});

test("a natural reply can approve only the latest delivered Forget preview in the same chat", async () => {
  const f = fixture();
  const worker = f.restart();
  await f.preview(worker);
  await worker.arrive(12, "Yes.", { chatId: 15 });
  await worker.arrive(13, "Yes.", ownerChat);
  assert.equal(f.applied, 0);
  await worker.arrive(14, "Forget status", ownerChat);
  await worker.arrive(15, "I approve.", ownerChat);
  assert.equal(f.applied, 1);
  assert.equal((await f.plan()).status, "completed");
  await worker.arrive(16, "Yes.", ownerChat);
  assert.equal(f.applied, 1);
});

test("a natural refusal cancels the delivered Forget preview without cleanup", async () => {
  const f = fixture();
  const worker = f.restart();
  await f.preview(worker);
  await worker.arrive(12, "No, thanks.", ownerChat);
  assert.equal(f.applied, 0);
  assert.equal(await f.plan(), undefined);
});

test("an undelivered preview gives a bare yes no authority", async () => {
  const f = fixture();
  const worker = f.restart();
  f.failTransport = true;
  await f.preview(worker);
  f.failTransport = false;
  await worker.arrive(12, "Yes.", ownerChat);
  assert.equal(f.applied, 0);
  assert.equal((await f.plan()).previewAccepted, false);
});

test("Forget withholds execution for changed scope, expired approval or an unconfirmed preview", async t => {
  for (const caseName of ["changed", "expired", "undelivered", "partial inventory"]) {
    await t.test(caseName, async () => {
      const f = fixture();
      if (caseName === "undelivered") f.failTransport = true;
      if (caseName === "partial inventory") f.previewScope = { ...scope, complete: false };
      await f.preview(f.restart());
      f.failTransport = false;
      const plan = await f.plan();
      if (caseName === "partial inventory") {
        assert.equal(plan, undefined);
        assert.match(f.sent.at(-1), /verify the full cleanup scope/);
        return;
      }
      if (caseName === "changed") f.scope = { ...scope, targets: [{ ...scope.targets[0], version: "3".repeat(20) }, scope.targets[1]] };
      if (caseName === "expired") f.at = plan.expiresAt;
      await f.restart().arrive(12, `Confirm Forget ${plan.code}`, ownerChat);
      assert.equal(f.applied, 0);
      if (caseName === "undelivered") assert.equal((await f.plan()).previewAccepted, false);
      if (caseName === "changed") assert.equal((await f.plan()).status, "stale");
    });
  }
});

test("Forget reports incomplete verification and does not replay the claim", async t => {
  for (const operationFailed of [true, false]) {
    await t.test(operationFailed ? "uncertain apply" : "partial verification", async () => {
      const f = fixture();
      f.failApply = operationFailed;
      f.verify = ["memory"];
      await f.preview(f.restart());
      const confirm = `Confirm Forget ${(await f.plan()).code}`;
      await f.restart().arrive(12, confirm, ownerChat);
      assert.equal((await f.plan()).status, "incomplete");
      assert.match(f.sent.at(-1), /incomplete/);
      await f.restart().arrive(13, confirm, ownerChat);
      assert.equal(f.applied, 1);
    });
  }
});

test("an incomplete Forget holds its scope until fresh verification succeeds without replay", async () => {
  const f = fixture();
  f.verify = ["memory"];
  await f.preview(f.restart());
  const original = await f.plan();
  await f.restart().arrive(12, `Confirm Forget ${original.code}`, ownerChat);
  const incomplete = await f.plan();
  await f.restart().arrive(13, "Forget about me: a different preference", ownerChat);
  assert.deepEqual(await f.plan(), incomplete);
  assert.match(f.sent.at(-1), /previous cleanup is still unresolved/);
  await f.restart().arrive(14, "Forget status", ownerChat);
  assert.equal((await f.plan()).status, "incomplete");
  f.verify = ["memory", "work"];
  await f.restart().arrive(15, "Forget status", ownerChat);
  assert.equal((await f.plan()).status, "completed");
  assert.deepEqual((await f.plan()).receipt.verified, ["memory", "work"]);
  assert.match(f.sent.at(-1), /Cleanup verified/);
  assert.equal(f.applied, 1);
});

test("a request to stop work does not enter Forget", async () => {
  const f = fixture();
  assert.equal(forgetCommand("Actually, forget it."), undefined);
  await f.restart().arrive(11, "Actually, forget it.", ownerChat);
  assert.equal(await f.plan(), undefined);
  assert.deepEqual(f.ordinary, ["Actually, forget it."]);
});

test("an uncertain claim save fences execution and restart leaves the claim unresolved", async () => {
  const f = fixture();
  await f.preview(f.restart());
  const confirm = `Confirm Forget ${(await f.plan()).code}`;
  f.failClaimReceipt = true;
  await assert.rejects(f.restart().arrive(12, confirm, ownerChat), /receipt lost/);
  assert.equal((await f.plan()).status, "claimed");
  assert.equal(f.applied, 0);
  f.failClaimReceipt = false;
  const restarted = f.restart();
  await restarted.arrive(12, confirm, ownerChat);
  await restarted.arrive(13, "Forget status", ownerChat);
  assert.match(f.sent.at(-1), /outcome is incomplete/);
  assert.equal(f.applied, 0);
});

test("withdrawing while confirmation is being rechecked stops it before cleanup", async () => {
  const f = fixture();
  await f.preview(f.restart());
  const confirm = `Confirm Forget ${(await f.plan()).code}`;
  const entered = Promise.withResolvers();
  const release = Promise.withResolvers();
  f.beforeRevalidate = () => { entered.resolve(); return release.promise; };
  const restarted = f.restart();
  const approving = restarted.arrive(12, confirm, ownerChat);
  await entered.promise;
  const withdrawing = restarted.arrive(13, "Cancel Forget", ownerChat);
  release.resolve();
  await Promise.all([approving, withdrawing]);
  assert.equal(f.applied, 0);
  assert.equal(await f.plan(), undefined);
  assert.match(f.sent.at(-1), /Cancelled the Forget preview/);
});

test("each target needs fresh proof even when another target has the same category", async () => {
  const f = fixture();
  const otherMemory = { ...scope.targets[0], id: "c".repeat(20), version: "d".repeat(20) };
  f.scope = f.previewScope = { ...scope, targets: [...scope.targets, otherMemory] };
  f.verifiedTargets = scope.targets;
  await f.preview(f.restart());
  await f.restart().arrive(12, `Confirm Forget ${(await f.plan()).code}`, ownerChat);
  assert.equal((await f.plan()).status, "incomplete");
  assert.deepEqual((await f.plan()).receipt.verified, ["work"]);
  f.verifiedTargets = [...scope.targets, { ...otherMemory, version: "f".repeat(20) }];
  await f.restart().arrive(13, "Forget status", ownerChat);
  assert.equal((await f.plan()).status, "incomplete");
  f.verifiedTargets = f.scope.targets;
  await f.restart().arrive(14, "Forget status", ownerChat);
  assert.equal((await f.plan()).status, "completed");
  await f.restart().arrive(15, "Forget status", ownerChat);
  assert.match(f.sent.at(-1), /excluded backups/u);
  assert.equal(f.applied, 1);
});

test("attachment or voice text cannot approve an exact Messages cleanup", async () => {
  const f = fixture();
  const worker = f.restart();
  await f.preview(worker);
  await worker.arrive(12, "I approve.", { ...ownerChat, ownerText: null });
  assert.equal(f.applied, 0);
  await worker.arrive(13, "Forget status", ownerChat);
  await worker.arrive(14, "I approve.\n[Attachment content]", { ...ownerChat, ownerText: "I approve." });
  assert.equal(f.applied, 1);
});
