import assert from "node:assert/strict";
import test from "node:test";
import { contextLimits, createJudge } from "./create-judge.mjs";

const validAnswer = { type: "choice", choice: "go", confidence: 0.7 };
const usage = { input_tokens: 8, output_tokens: 2 };

function responseWith(route = validAnswer) {
  return { ok: true, json: async () => ({ answers: { route }, usage }) };
}

test("only known judgment kinds reach the decision request", async () => {
  let requests = 0;
  const judge = createJudge({ key: "fixture-key", request: async () => {
    requests++;
    return responseWith();
  } });

  for (const kind of ["unknown", "constructor", "toString", "__proto__", ["go_ahead"]]) {
    assert.equal(await judge(kind, "fixture request"), null, String(kind));
  }
  assert.equal(requests, 0);
  assert.equal(await judge("go_ahead", "fixture request"), "go");
  assert.equal(requests, 1);
});

test("the owner-intent decision requires a recognized string choice and a bounded numeric score", async () => {
  const malformed = [
    ["numeric string", { confidence: "0.9" }],
    ["null", { confidence: null }],
    ["boolean", { confidence: true }],
    ["above one", { confidence: 1.01 }],
    ["NaN", { confidence: NaN }],
    ["infinity", { confidence: Infinity }],
    ["below threshold", { confidence: 0.69 }],
    ["unoffered choice", { choice: "send" }],
    ["inherited choice names", { choice: "constructor" }],
    ["prototype accessor name", { choice: "__proto__" }],
    ["coercible choice", { choice: ["go"] }],
    ["wrong route type", { type: "text" }],
  ];
  const routes = [
    ...malformed.map(([label, fields]) => [label, { ...validAnswer, ...fields }]),
    ["missing route", null],
    ["array route", Object.assign([], validAnswer)],
    ["inherited route fields", Object.create(validAnswer)],
  ];
  let route;
  const observedUsage = [];
  const judge = createJudge({
    key: "fixture-key",
    request: async () => responseWith(route),
    onUsage: value => observedUsage.push(value),
  });

  for (const [label, value] of routes) {
    route = value;
    assert.equal(await judge("go_ahead", "fixture request"), null, label);
  }
  route = validAnswer;
  assert.equal(await judge("go_ahead", "fixture request"), "go", "the default threshold is inclusive");
  route = { ...validAnswer, choice: "ask_first", confidence: 1 };
  assert.equal(await judge("go_ahead", "fixture request"), "ask_first", "one is a valid confidence");
  assert.deepEqual(observedUsage, Array(routes.length + 2).fill(usage));

  const lowThresholdJudge = createJudge({
    key: "fixture-key",
    threshold: -1,
    request: async () => responseWith(route),
  });
  route = { ...validAnswer, confidence: -0.1 };
  assert.equal(await lowThresholdJudge("go_ahead", "fixture request"), null, "confidence still has to be non-negative");
  route = { ...validAnswer, confidence: 0 };
  assert.equal(await lowThresholdJudge("go_ahead", "fixture request"), "go", "zero is a valid confidence");
});

test("the judge reports static failure categories and limits repeated diagnostics", async () => {
  const privateDetail = "fixture credential and provider content";
  const failures = [
    ["transport error", async () => { throw new Error(privateDetail); }],
    ["JSON error", async () => ({
      ok: true,
      json: async () => { throw new SyntaxError(privateDetail); },
    })],
    ["HTTP error", async () => ({
      ok: false,
      status: 503,
      statusText: privateDetail,
      json: async () => assert.fail("HTTP error bodies must stay unread"),
    })],
  ];
  for (const [category, fail] of failures) {
    const logs = [];
    let request = fail;
    const judge = createJudge({
      key: "fixture-key",
      request: (...args) => request(...args),
      log: line => logs.push(line),
    });
    for (let attempt = 1; attempt <= 20; attempt++) {
      assert.equal(await judge("go_ahead", privateDetail), null);
      assert.equal(logs.length, attempt < 20 ? 1 : 2);
    }
    request = async () => responseWith();
    assert.equal(await judge("go_ahead", "fixture request"), "go");
    request = fail;
    assert.equal(await judge("go_ahead", privateDetail), null);
    assert.deepEqual(logs, Array(3).fill(`The decision model did not answer (${category}); using the cautious default.`));
  }
});

test("the compact-context retry is bounded and keeps a timeout signal", async () => {
  const requests = [];
  const logs = [];
  const judge = createJudge({
    key: "fixture-key",
    request: async (url, { body, signal }) => {
      requests.push({ context: JSON.parse(body).state.request, signal });
      return { ok: false, status: 413 };
    },
    log: line => logs.push(line),
  });
  const focus = "fixture request";
  const options = { background: "earlier fixture talk ".repeat(2000), timeoutMs: 500 };
  assert.equal(await judge("go_ahead", focus, options), null);
  assert.equal(requests.length, 2);
  assert.ok(requests[0].context.length > contextLimits.compact);
  assert.ok(requests[1].context.length <= contextLimits.compact);
  assert.ok(requests[1].context.endsWith(focus));
  assert.ok(requests.every(({ signal }) => signal instanceof AbortSignal));
  assert.equal(await judge("go_ahead", focus, options), null);
  assert.equal(requests.length, 3);
  assert.equal(requests[2].context, requests[1].context);
  assert.equal(logs.length, 2);
  assert.match(logs[0], /refused \d+ characters of context/);
});
