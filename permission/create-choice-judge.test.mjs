import assert from "node:assert/strict";
import { test } from "node:test";
import { createJudge, judgments } from "./create-judge.mjs";
import { createChoiceJudge } from "./create-choice-judge.mjs";

const choiceCall = (choice, confidence = 1) => ({ tool_calls: [{
  type: "function", function: { name: "report_choice", arguments: JSON.stringify({ choice, confidence }) },
}] });

test("the completion judge can return each known verdict", async () => {
  for (const [kind, { choices }] of Object.entries(judgments)) {
    for (const choice of Object.keys(choices)) {
      const judge = createChoiceJudge({ complete: async () => choiceCall(choice) });
      assert.equal(await judge(kind, "Fixture request."), choice);
    }
  }
});

test("invalid, uncertain and multiple choices use the cautious default", async () => {
  for (const result of [choiceCall("unknown"), choiceCall("go", 0.69), choiceCall("go", 1.01), {
    tool_calls: [...choiceCall("go").tool_calls, ...choiceCall("ask_first").tool_calls],
  }]) {
    const judge = createChoiceJudge({ complete: async () => result });
    assert.equal(await judge("go_ahead", "Fixture request."), null);
  }
});

test("provider failures use the cautious default and do not log owner text", async () => {
  const logged = [];
  const ownerText = "internal fixture marker";
  const judge = createChoiceJudge({ complete: async () => { throw new Error(ownerText); }, log: line => logged.push(line) });
  assert.equal(await judge("go_ahead", ownerText), null);
  assert.match(logged[0], /cautious default/);
  assert.ok(!logged.join("").includes(ownerText));
});

test("the completion judge has the same callable interface as the decisions judge", async () => {
  const judge = createChoiceJudge({ complete: async () => assert.fail("unknown categories cannot send a request") });
  const decisions = createJudge({ key: "fixture", request: async () => assert.fail("unknown categories cannot send a request") });
  assert.equal(judge.length, decisions.length);
  assert.deepEqual(Object.keys(judge), Object.keys(decisions));
  assert.equal(await judge("unknown", "Fixture"), await decisions("unknown", "Fixture"));
});

test("the judge forces its single tool with the exact enum and request context", async () => {
  const judge = createChoiceJudge({ complete: async (messages, tools, options) => {
    assert.equal(messages.length, 2);
    assert.match(messages[0].content, /earlier still stands/);
    assert.match(messages[1].content, /Earlier turn[\s\S]*New request/);
    assert.deepEqual(options.toolChoice, { type: "function", function: { name: "report_choice" } });
    assert.deepEqual(tools[0].function.parameters.properties.choice.enum, ["go", "ask_first"]);
    return choiceCall("ask_first");
  } });
  assert.equal(await judge("go_ahead", "New request", { background: "Earlier turn" }), "ask_first");
});

test("context refusal gets one compact retry, with a shared timeout", async () => {
  const attempts = [];
  const judge = createChoiceJudge({ complete: async (messages, tools, { signal }) => {
    attempts.push({ length: messages[1].content.length, signal });
    if (attempts.length === 1) throw Object.assign(new Error("fixture"), { status: 413 });
    return choiceCall("ask_first");
  } });
  assert.equal(await judge("go_ahead", "a".repeat(16_000)), "ask_first");
  assert.deepEqual(attempts.map(attempt => attempt.length), [16_000, 15_000]);
  assert.equal(attempts[0].signal, attempts[1].signal);
});
