import assert from "node:assert/strict";
import test from "node:test";
import { cacheGranularity, cachedTokens, commonPrefixLength, formatCounts, judgeCache, parseScenarioFlag, promptTokens, scenarios } from "./check-prompt-cache.mjs";

const usage = (prompt, cached) => ({ prompt_tokens: prompt, prompt_tokens_details: { cached_tokens: cached } });

test("token counts read the cached and prompt fields and default to zero", () => {
  assert.equal(cachedTokens(usage(900, 640)), 640);
  assert.equal(promptTokens(usage(900, 640)), 900);
  assert.equal(cachedTokens(undefined), 0);
  assert.equal(promptTokens({}), 0);
});

test("the common prefix length stops at the first difference", () => {
  assert.equal(commonPrefixLength("abcdef", "abcxef"), 3);
  assert.equal(commonPrefixLength("abc", "abcdef"), 3);
  assert.equal(commonPrefixLength("", "abc"), 0);
});

test("a counts line has only token counts", () => {
  assert.equal(formatCounts("call 1", usage(900, 640)), "call 1: prompt_tokens=900 cached_tokens=640");
});

test("judging passes when cached tokens cover the unchanged part within one block", () => {
  assert.equal(judgeCache({ usages: [usage(1000, 900)], unchangedTokens: 900 }).verdict, "pass");
  assert.equal(judgeCache({ usages: [usage(1000, 900 - cacheGranularity)], unchangedTokens: 900 }).verdict, "pass");
  assert.equal(judgeCache({ usages: [usage(1000, 100)], unchangedTokens: 900 }).verdict, "fail");
});

test("zero cached tokens on every call means caching is not observed, which is neither a pass nor reported as one", () => {
  const judged = judgeCache({ usages: [usage(1000, 0), usage(1000, 0)], unchangedTokens: 900 });
  assert.deepEqual(judged, { verdict: "caching not observed for this model", observed: false, pass: false });
  assert.equal(judgeCache({ usages: [usage(1000, 900)], unchangedTokens: 900 }).observed, true);
});

test("the scenario flag picks one scenario, defaults to all and rejects unknown names", () => {
  assert.deepEqual(parseScenarioFlag([]), [...scenarios]);
  assert.deepEqual(parseScenarioFlag(["--scenario", "packets"]), ["packets"]);
  assert.deepEqual(parseScenarioFlag(["--scenario", "other"]), []);
});
