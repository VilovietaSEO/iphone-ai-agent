import assert from "node:assert/strict";
import test from "node:test";
import { createLargeResultGate, repeatCeiling } from "./create-large-result-gate.mjs";
import { describeCompaction } from "../history/describe-compaction.mjs";

const big = bytes => JSON.stringify({ rows: "x".repeat(bytes) });

test("a small result passes, and a large one is described first and loaded when asked for again", () => {
  const gate = createLargeResultGate({ limit: 1000 });
  assert.equal(gate.check("tool:{}", big(100)), null);
  const first = gate.check("tool:{}", big(3000));
  assert.deepEqual([first.large, first.loaded, first.bytes > 3000, first.approxTokens > 700], [true, false, true, true]);
  assert.equal(first.preview.length, 500);
  assert.match(first.note, /about 3 KB, more than is usually loaded, so it was not\. Narrow the request .* or repeat exactly the same call to load all of it\./);
  assert.equal(gate.check("tool:{}", big(3000)), null, "the same call repeated loads it");
  assert.equal(gate.check("tool:{\"page\":2}", big(3000)).large, true, "another call is warned about on its own");
});

test("even a repeat has a ceiling, and a result above it asks for a narrower request", () => {
  const gate = createLargeResultGate({ limit: 1000 });
  const huge = big(1000 * repeatCeiling + 500);
  assert.equal(gate.check("a:{}", huge).large, true);
  assert.match(gate.check("a:{}", huge).error, /more than can be loaded even when asked for again\. Narrow the request\./);
  assert.equal(gate.check("b:{}", big(1000 * repeatCeiling - 100)).large, true);
  assert.equal(gate.check("b:{}", big(1000 * repeatCeiling - 100)), null);
});

test("the compaction note says when, through which exchange, how many, and how to read them", () => {
  const at = Date.parse("2026-12-02T23:10:00Z");
  assert.equal(describeCompaction({ at, through: 388, archived: 212, compactions: 3, recovered: false }),
    "Compaction note: older conversation was compacted on 2026-12-02 23:10 UTC, through t388 (212 exchanges). Nothing was deleted: the full text is kept. Search it with conversation_search and read it with conversation_open, for example t388. This is compaction number 3.");
  assert.match(describeCompaction({ at, through: 9, compactions: 1, recovered: true }), /through t9\. Nothing was deleted.*compaction number 1, and it has reduced detail, so look up the exact words when they matter\.$/);
  assert.match(describeCompaction({ at: null, through: 9, compactions: 1 }), /was compacted earlier, through t9\./);
});
