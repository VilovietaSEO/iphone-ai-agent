import assert from "node:assert/strict";
import test from "node:test";
import { cacheGranularity, cachedTokens, commonPrefixLength, formatCounts, judgeCache, main, parseScenarioFlag, promptTokens, scenarios } from "./check-prompt-cache.mjs";

const usage = (prompt, cached) => ({ prompt_tokens: prompt, prompt_tokens_details: { cached_tokens: cached } });

test("token counts read the cached and prompt fields and default to zero", () => {
  assert.equal(cachedTokens(usage(900, 640)), 640);
  assert.equal(promptTokens(usage(900, 640)), 900);
  assert.equal(cachedTokens(undefined), 0);
  assert.equal(cachedTokens({ cache_read_input_tokens: 512 }), 512);
  assert.equal(promptTokens({}), 0);
});

test("xfield stays on the catalog path without explicit completion opt-in", async () => {
  const calls = [];
  const result = await main(["--provider", "xfield", "--scenario", "basic"], { XFIELD_API_KEY: "test" }, async (url, init) => {
    calls.push([new URL(url).pathname, init.method ?? "GET"]);
    return Response.json({ data: [{ id: "test-model" }] });
  });
  assert.equal(result, 0);
  assert.deepEqual(calls, [["/api/v1/models", "GET"]]);
});

test("cache scenarios judge the reported usage instead of treating cache hits as absent", async () => {
  const hits = [0, 0, 600, 1];
  const result = await main(["--scenario", "packets"], { OPENROUTER_API_KEY: "test" }, async () => Response.json({
    usage: usage(600, hits.shift()),
    choices: [{ finish_reason: "tool_calls", message: { tool_calls: [{ function: { name: "ping" } }] } }],
  }));
  assert.equal(result, 1);
  assert.deepEqual(hits, []);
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
