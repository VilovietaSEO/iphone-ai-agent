import assert from "node:assert/strict";
import { test } from "node:test";
import { createAssistant } from "../assistant/create-assistant.mjs";
import { saveTodo, todoTools, workingContext } from "./todos.mjs";

const zone = "America/Denver";
const at = (time) => Date.parse(`2026-11-30T${time}:00Z`);
const empty = () => ({ zone, cursor: 5, tasks: [], history: [] });
const toolReply = (name, args) => ({ tool_calls: [{
  id: name, type: "function", function: { name, arguments: JSON.stringify(args) },
}] });

test("keeps pending tasks in prompt context, removes completed work, and ages activity out", async () => {
  const state = empty();
  const old = at("15:00") - 3 * 86400000;
  const now = at("16:00");
  saveTodo(state, { title: "Long running task" }, old);
  const done = saveTodo(state, { title: "Completed task" }, now - 1000).item;
  todoTools(state, () => now, true).find(tool => tool.name === "todo_complete").run({ id: done.id });
  const data = workingContext(state, now);
  assert.deepEqual(data.open.map(item => item.title), ["Long running task"]);
  assert.equal(data.recent.length, 2);
  assert.equal(workingContext(state, now + 3 * 86400000).recent.length, 0);
  const assistant = createAssistant({ statePath: "test", mcp: { reads: [] }, now: () => now,
    complete: async (messages, tools) => {
      assert.match(messages[2].content, /Long running task/);
      assert.ok(tools.some(item => item.function.name === "todo_add"), "TODO changes no longer depend on how the text is phrased");
      return { content: "One open item." };
    },
  });
  assert.equal(await assistant.reply(state, "List my TODOs"), "One open item.");
  const direct = createAssistant({ statePath: "test", mcp: { reads: [] }, now: () => now,
    complete: async (_, tools) => {
      assert.ok(tools.some(item => item.function.name === "todo_add"));
      return toolReply("todo_add", { title: "Call Sam" });
    },
  });
  assert.match(await direct.reply(state, "Add to my TODO list: call Sam"), /Added/);
});
