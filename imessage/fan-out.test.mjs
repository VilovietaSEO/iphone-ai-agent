import assert from "node:assert/strict";
import { test } from "node:test";
import { fanOut } from "./fan-out.mjs";

test("work is done side by side up to a limit, in order, and a failure is retried and then reported without stopping the rest", async () => {
  let open = 0, most = 0;
  const waits = [];
  const results = await fanOut([1, 2, 3, 4, 5, 6], async (item, index, attempt) => {
    most = Math.max(most, ++open);
    await new Promise(resolve => setTimeout(resolve, 5));
    open--;
    if (item === 2 && attempt < 3) throw new Error("try again");
    if (item === 5) throw new Error("never works");
    return item * 10;
  }, { atOnce: 4, tries: 3, pause: 100, wait: async ms => { waits.push(ms); } });
  assert.deepEqual(results.map(result => result.value ?? null), [10, 20, 30, 40, null, 60], "answers come back in the order asked");
  assert.deepEqual(results.map(result => result.attempts), [1, 3, 1, 1, 3, 1]);
  assert.equal(results[4].error.message, "never works");
  assert.equal(most, 4, "never more at once than the limit");
  assert.deepEqual([...waits].sort((a, b) => a - b), [100, 100, 200, 200], "each retry waits longer than the last");
  assert.deepEqual(await fanOut([], async () => 1), []);
});
