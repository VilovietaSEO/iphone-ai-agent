import assert from "node:assert/strict";
import test from "node:test";
import { createTaskListWriteFence } from "./task-list-write-fence.mjs";

const claimed = { status: "claimed", scope: { targets: [{ category: "work", id: "10" + "0".repeat(32) }] } };

test("a Forget claim drains the task-list write and suppresses its stale conflict retry", async () => {
  const fence = createTaskListWriteFence();
  let state = {};
  let retry = false;
  let drained = false;
  const load = async () => ({ state });
  const started = Promise.withResolvers();
  const firstWrite = Promise.withResolvers();
  const pending = fence.write(load, async (_snapshot, fresh) => {
    started.resolve();
    await firstWrite.promise;
    retry = Boolean(await fresh());
  });
  await started.promise;
  state = { forgetPlan: claimed };
  const drain = fence.drain().then(() => { drained = true; });
  assert.equal(await fence.write(load, () => assert.fail("a second write ran")), false);
  assert.equal(drained, false);
  firstWrite.resolve();
  await Promise.all([pending, drain]);
  assert.equal(retry, false);
  assert.equal(drained, true);
  assert.equal(await createTaskListWriteFence().write(load, () => assert.fail("restart ignored the claim")), false);
  state = { forgetPlan: { ...claimed, status: "completed" } };
  assert.equal(await fence.write(load, () => true), true);
});
