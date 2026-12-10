import assert from "node:assert/strict";
import { test } from "node:test";
import { createFamiliarChrome } from "./familiar-chrome.mjs";

const url = "https://example.com/form";
const fields = [{ action: "o1:e1", text: "Example Name" }];
const submit = "o1:e2";

test("the Chrome form receipt cannot be redeemed by another chat or dispatched twice", async () => {
  const commands = [];
  const port = { async request(command) {
    commands.push(command);
    if (command.operation === "open") return { observed: { url } };
    if (command.operation === "submit_form") {
      return { approval: { id: "d".repeat(64), origin: "https://example.com", fields: ["Name"] } };
    }
    if (command.operation === "commit_form") return { error: "browser_form_submit_uncertain" };
    return { observed: { url, title: "Application form", stable: true, text: "Enter your details" } };
  }, close() {} };
  const chrome = createFamiliarChrome({ port });
  const tools = chrome.tools(`Use Chrome to submit ${url}`, 12, new AbortController().signal);
  await tools.find(tool => tool.name.endsWith("_open")).run({ url });
  const result = await tools.find(tool => tool.name.endsWith("_submit_form")).run({ fields, submit });
  const ref = result.requiresFormApproval;
  assert.equal(JSON.stringify(result).includes("d".repeat(64)), false);
  assert.equal(chrome.approval.admits({ ref, chatId: 12 }, 15), false);
  assert.equal(await chrome.approval.preview({ ref, chatId: 15 }), null);
  const options = { canProceed: async () => true };
  assert.equal((await chrome.approval.execute({ ref, chatId: 15 }, options)).status, "blocked");
  assert.equal((await chrome.approval.execute({ ref, chatId: 12 }, options)).status, "unknown");
  assert.equal((await chrome.approval.execute({ ref, chatId: 12 }, options)).status, "blocked");
  assert.deepEqual(commands.map(command => command.operation), ["open", "submit_form", "commit_form", "observe"]);
  assert.ok(commands.every(command => command.run === commands[0].run));
});

test("a turn cannot open an unrelated site or retry a form after uncertain native input", async () => {
  const commands = [];
  const port = { async request(command) {
    commands.push(command.operation);
    return command.operation === "open" ? { observed: { url } } : { error: "browser_form_submit_uncertain" };
  }, close() {} };
  const tools = createFamiliarChrome({ port }).tools(`Visit ${url} in Chrome`, 12, new AbortController().signal);
  const open = tools.find(tool => tool.name.endsWith("_open"));
  const form = tools.find(tool => tool.name.endsWith("_submit_form"));
  assert.equal((await open.run({ url: "https://example.org/unrelated" })).error, "browser_starting_url_required");
  await open.run({ url });
  assert.equal((await form.run({ fields, submit })).error, "browser_form_submit_uncertain");
  assert.equal((await form.run({ fields, submit })).error, "browser_use_readback_after_form");
  assert.deepEqual(commands, ["open", "submit_form"]);
});

test("a settled pre-input rejection permits a fresh observation and a new form plan", async () => {
  const commands = [];
  const port = { async request(command) {
    commands.push(command.operation);
    if (command.operation === "submit_form" && command.submit === submit) {
      return { error: "browser_observation_expired" };
    }
    return { observed: { url } };
  }, close() {} };
  const tools = createFamiliarChrome({ port }).tools(`Visit ${url} in Chrome`, 12, new AbortController().signal);
  await tools.find(tool => tool.name.endsWith("_open")).run({ url });
  const form = tools.find(tool => tool.name.endsWith("_submit_form"));
  assert.equal((await form.run({ fields, submit })).error, "browser_observation_expired");
  await tools.find(tool => tool.name.endsWith("_observe")).run({});
  assert.equal((await form.run({ fields: [{ action: "o2:e1", text: "Example Name" }], submit: "o2:e2" })).observed.url, url);
  assert.deepEqual(commands, ["open", "submit_form", "observe", "submit_form"]);
});
