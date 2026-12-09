import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import { createPublicResearchWorker } from "./public-research-worker.mjs";
import { normalizeResearchPlan } from "./research-plan.mjs";
import { startGoalTool } from "../goals/start-goal.mjs";
import { updateGoalTool } from "../goals/update-goal.mjs";

const sourceUrl = "https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Status/429";
const request = {
  items: ["MDN HTTP 429", "MDN HTTP 404"],
  brief: "Use the official reference for each HTTP status code.",
  fields: [{ key: "reason", description: "HTTP reason phrase" }],
};
const { items: [item], ...scope } = normalizeResearchPlan(request);
const excerpt = "The HTTP 429 Too Many Requests response signals rate limiting.";
const response = (alter = {}) => ({ fields: [{ key: "reason", source: 1, value: "Too Many Requests", excerpt, ...alter }] });

function fixture({ proposed = response(), patch, brokenHash, replayed = false, modelError, modelProvider = "venice" } = {}) {
  const seen = [];
  const body = JSON.stringify({ url: sourceUrl, bodyMarkdown: `Reference\n${excerpt}` });
  const cut = 40;
  const artifact = "provider-returned-report-id";
  const parts = [body.slice(0, cut), body.slice(cut)];
  const mcp = { has: () => true, async call(name, args, timeout, signal) {
    assert.ok(signal instanceof AbortSignal);
    seen.push({ name, args });
    const intercepted = patch?.(name, args);
    if (intercepted) return intercepted;
    if (name === "search_serp") return { status: "done", organicResults: [
      { url: "http://127.0.0.1/" }, { url: "https://host.internal/" }, { url: sourceUrl },
    ] };
    if (name === "extract_url") return { status: replayed ? "done" : "pending", jobId: "extract-receipt" };
    if (name === "extract_url_status") return { status: "done", result: {
      url: sourceUrl, artifact: { artifactId: artifact, sha256: brokenHash ? "no-match" : createHash("sha256").update(body).digest("hex") },
    } };
    if (name === "report_artifact_read") return { artifactId: artifact,
      totalBytes: Buffer.byteLength(body), text: parts[args.offset ? 1 : 0], nextOffset: args.offset ? null : cut };
    assert.fail(`Unexpected provider call ${name}`);
  } };
  const complete = async (messages, tools, { signal, provider, toolChoice }) => {
    assert.ok(signal instanceof AbortSignal);
    assert.equal(provider, modelProvider);
    assert.deepEqual(tools.map(tool => tool.function.name), ["record_research_fields"]);
    assert.deepEqual(toolChoice, modelProvider === "venice"
      ? { type: "function", function: { name: "record_research_fields" } } : undefined);
    assert.deepEqual(JSON.parse(messages[1].content).pages, [{ url: sourceUrl, text: `Reference\n${excerpt}` }]);
    if (modelError) throw modelError;
    return { tool_calls: [{ function: { name: "record_research_fields", arguments: JSON.stringify(proposed) } }] };
  };
  const run = createPublicResearchWorker({ mcp, complete, wait: () => {} });
  return { seen, run: () => run({ ...scope, item, goalId: "goal-fixture", revision: 1,
    signal: new AbortController().signal, model: { provider: modelProvider } }) };
}

test("a worker follows the extraction receipt and verifies exact source and quote", async () => {
  const { run, seen } = fixture({ replayed: true });
  assert.deepEqual(await run(), { status: "success", fields: { reason: { url: sourceUrl, excerpt, value: "Too Many Requests" } } });
  const firstKeys = seen.map(call => call.args.idempotencyKey);
  assert.deepEqual(seen.map(call => call.name), ["search_serp", "extract_url", "extract_url_status", "report_artifact_read", "report_artifact_read"]);
  assert.equal(seen[1].args.url, sourceUrl);
  seen.length = 0;
  await run();
  assert.deepEqual(seen.map(call => call.args.idempotencyKey), firstKeys);
});

test("a worker rejects an unsupported value, an invented excerpt, and a corrupted report", async () => {
  assert.deepEqual(await fixture({ proposed: response({ value: "Bad Request" }) }).run(), { status: "failure", reason: "unverified" });
  assert.deepEqual(await fixture({ proposed: response({ excerpt: "The server said Too Many Requests but meant nothing." }) }).run(),
    { status: "failure", reason: "unverified" });
  assert.deepEqual(await fixture({ brokenHash: true }).run(), { status: "failure", reason: "unavailable" });
});

test("an OpenRouter worker can choose the research tool without a forced request parameter", async () => {
  const { run } = fixture({ modelProvider: "openrouter" });
  assert.deepEqual(await run(), { status: "success", fields: { reason: { url: sourceUrl, excerpt, value: "Too Many Requests" } } });
});

test("model authorization failure remains distinct from source access", async () => {
  const { run } = fixture({ modelError: Object.assign(new Error("HTTP 401"), { status: 401 }) });
  assert.deepEqual(await run(), { status: "failure", reason: "model_access_denied" });
});

test("a provider rate stop ends the worker before it can look up a replacement source", async () => {
  const { run, seen } = fixture({ patch: name => name === "extract_url"
    ? { status: "failed", error: { code: "provider_rate_limit_stop" } } : undefined });
  assert.deepEqual(await run(), { status: "failure", reason: "rate_limited" });
  assert.deepEqual(seen.map(call => call.name), ["search_serp", "extract_url"]);
});

test("only explicit Wide Research starts a saved public-subject plan, and an amendment invalidates the old revision", async () => {
  const state = { history: [] };
  const steps = new Map();
  let owner = "Do wide research on MDN HTTP 429 and MDN HTTP 404.";
  let ready = false;
  const start = startGoalTool({ state, mutate: change => change(state), ownerText: () => owner, text: owner,
    now: () => 1, inUse: () => [], limits: { activeGoals: 3 }, researchReady: () => ready,
    assignBudget: () => assert.fail("Ran the ordinary goal budget planner.") });
  const args = { title: "HTTP reason phrases", objective: request.brief, notes: "Start clean.", text: "I’m on it.", research: request };
  assert.match((await start.run(args)).error, /unavailable/u);
  ready = true;
  assert.match((await start.run({ ...args, research: { ...request, items: [...request.items, "invented"] } })).error, /explicitly named/u);
  assert.match((await start.run({ ...args, research: undefined })).error, /independent/u);
  const accepted = await start.run(args);
  assert.match(accepted.final, /2 subjects/u);
  const saved = state.autonomy.goals[0];
  assert.deepEqual(saved.research.items.map(item => item.label), request.items);
  const controller = new AbortController();
  steps.set(saved.id, controller);
  const update = updateGoalTool({ state, mutate: change => change(state), now: () => 2, steps, ownerText: () => owner });
  owner = "Replace MDN HTTP 404 with MDN HTTP 403.";
  assert.match(update.run({ id: saved.id, action: "amend", answer: owner }).error, /full revised/u);
  assert.equal(update.run({ id: saved.id, action: "amend", answer: owner,
    research: { ...request, items: ["MDN HTTP 429", "MDN HTTP 403"] } }).status, "active");
  assert.equal(controller.signal.aborted, true);
  assert.equal(saved.revision, 1);
  assert.deepEqual(saved.research.items.map(item => item.label), ["MDN HTTP 429", "MDN HTTP 403"]);
});
