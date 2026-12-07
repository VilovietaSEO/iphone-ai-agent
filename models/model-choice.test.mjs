import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chooseModel, createModelCatalog, describeModel, matchModels, modelPattern, refusedByProvider, skillModels } from "./model-choice.mjs";
import { memoryStore } from "../adapters/memory-store.mjs";
import { openRouter } from "../adapters/openrouter-client.mjs";
import { createAssistant } from "../assistant/create-assistant.mjs";
import { createWorker } from "../imessage/worker.mjs";
import { createAutonomy } from "../autonomy/create-autonomy.mjs";
import { settingsOf, settingsSchema } from "../autonomy/autonomy-state.mjs";
import { skillCatalog, useSkillHome } from "../skill-system/skills.mjs";
import { createTranscript } from "../history/create-transcript.mjs";

const zone = "America/Denver";
const owner = "+15551234567";
const morning = Date.parse("2026-11-30T17:00:00Z");
const minute = 60_000;
const usual = "usual/everyday";
const design = "design/big-one";
const fresh = () => ({ version: 1, owner, zone, cursor: 5, tasks: [], history: [] });
const call = (name, args, id = name) => ({ tool_calls: [{ id, type: "function", function: { name, arguments: JSON.stringify(args) } }] });
const trusting = async kind => ({ go_ahead: "go", fact: "fact", midturn: "add", announcement: "answer" })[kind] ?? null;
const refusing = async kind => ({ go_ahead: "ask_first", fact: "fact", midturn: "add", announcement: "answer" })[kind] ?? null;
const refusal = status => Object.assign(new Error(`Assistant model unavailable (HTTP ${status}).`), { status });
const description = "Design a landing page from a brief: layout, type and colour. Use when Alex asks for a page design.";

function fakeVault() {
  const notes = new Map();
  return { notes, reads: [], has: () => true,
    async call(name, args) {
      const found = notes.get(args.path);
      if (name === "memory_get") return found ? { ok: true, note: { path: args.path + ".md", ...found } } : { ok: false, error: "note not found" };
      if (name !== "memory_put") throw new Error("unexpected tool " + name);
      if (found && args.baseRevision !== undefined && args.baseRevision !== found.revision) return { ok: false, conflict: true };
      const revision = (found?.revision ?? 0) + 1;
      notes.set(args.path, { content: args.content, revision });
      return { ok: true, note: { path: args.path + ".md", revision } };
    } };
}

async function skillHome(skills) {
  const dir = join(await mkdtemp(join(tmpdir(), "aa-models-")), "skills");
  for (const [name, model] of Object.entries(skills)) {
    await mkdir(join(dir, name), { recursive: true });
    await writeFile(join(dir, name, "SKILL.md"), `---\nname: ${name}\ndescription: "${description}"\n${model ? `model: ${model}\n` : ""}---\n\nDesign the page for ${name}.\n`);
  }
  useSkillHome(dir);
  return dir;
}

async function household({ replies = [], judge = trusting, modelCatalogs } = {}) {
  const mcp = fakeVault();
  const store = memoryStore(mcp, { vault: "Private", path: "ea/state", owner, zone });
  await store.provision(5);
  const time = { now: morning };
  const dataDir = await mkdtemp(join(tmpdir(), "aa-home-"));
  const seen = [];
  const complete = async (messages, tools, options) => {
    seen.push({ messages: structuredClone(messages), tools: tools.map(item => item.function.name), model: options?.model, provider: options?.provider });
    return replies.shift();
  };
  const autonomy = createAutonomy({ mcp, vault: "Private", zone, playbooks: {}, now: () => time.now, dataDir, judge, complete, usualModel: usual,
    skills: () => skillCatalog(), modelCatalog: async () => [], ...(modelCatalogs ? { modelCatalogs } : {}) });
  await autonomy.start();
  const assistant = createAssistant({ mcp, statePath: "ea/state", complete, now: () => time.now, autonomy, judge, zone });
  const sent = [];
  const transcript = createTranscript({ dir: dataDir, now: () => time.now });
  const worker = createWorker({ store, assistant, now: () => time.now, zone, autonomy, acknowledgeAfterMs: 60_000, transcript, judge, send: async text => { sent.push(text); } });
  return { store, worker, seen, sent, time, replies };
}

const listed = (id, name, created, extra = {}) => ({ id, name, created, context_length: 1_000_000, pricing: { prompt: "0.000003", completion: "0.000015" },
  supported_parameters: ["temperature", "tools"], architecture: { input_modalities: ["text", "image"] }, ...extra });
const openRouterList = () => [
  listed("anthropic/claude-small", "Anthropic: Claude Small", 200, { context_length: 150_000, pricing: { prompt: "0.0000001", completion: "0.0000005" } }),
  listed("google/gemini-notools", "Google: Gemini Flash Preview", 900, { supported_parameters: ["temperature"] }),
  listed("anthropic/claude-big", "Anthropic: Claude Big", 300),
  listed("~google/gemini-flash-latest", "Google: Gemini Flash Latest", 800),
  listed("google/gemini-flash", "Google: Gemini Flash", 400, { architecture: { input_modalities: ["text"] } }),
  listed("openrouter/auto", "Auto Router", 100, { pricing: { prompt: "-1", completion: "-1" } }),
];

async function ownerSession({ text = "Use the big Claude model for page design.", judge = trusting, state = fresh(), ready = [design, "anthropic/claude-big", "anthropic/claude-small"],
  catalog = [{ name: "page-design", description, model: design }, { name: "plain-design", description }, { name: "market-research", description }],
  modelCatalog = async () => openRouterList(), defaultProvider, modelCatalogs, lookupModel, task, inUse = [] } = {}) {
  const tested = [];
  const complete = async (messages, tools, options) => {
    tested.push({ messages, tools: tools.map(item => item.function.name), model: options?.model, provider: options?.provider });
    return ready.includes(options?.model) ? call("ready", {}) : { content: "I cannot do that." };
  };
  const autonomy = createAutonomy({ mcp: fakeVault(), vault: "Private", zone, playbooks: {}, now: () => morning, judge, complete, usualModel: usual,
    skills: async () => catalog, modelCatalog, defaultProvider, modelCatalogs, ...(lookupModel ? { lookupModel } : {}) });
  await autonomy.start();
  const session = autonomy.session({ state, text, task, supported: new Set(), skills: () => inUse });
  const run = (name, args = {}) => {
    const tool = session.tools.find(item => item.name === name);
    return tool.run(tool.schema.parse(args));
  };
  return { session, run, state, tested };
}

test("a model is a provider and a model name joined by one slash, and nothing else", () => {
  for (const name of ["meta/muse-ember", "anthropic/claude-sonnet-4.5", "openai/gpt-5.1:nitro", "x-ai/grok_4", "1st/2nd"]) {
    assert.ok(modelPattern.test(name), name);
  }
  for (const name of ["muse-ember", "meta/", "/muse", "meta/muse/ember", "Meta/muse", "meta/Muse", "meta:free/muse", "meta/muse ember", "meta/muse\n", "-meta/muse",
    "~anthropic/claude-latest", `${"a".repeat(62)}/muse`, `meta/${"a".repeat(82)}`, ""]) {
    assert.equal(modelPattern.test(name), false, name);
  }
  assert.ok(modelPattern.test(`${"a".repeat(61)}/${"b".repeat(81)}`), "the longest name each part allows");
});

test("the model for a call comes from the skill that became active last and names one, and Alex's choice for a skill beats the skill's own file", () => {
  const catalog = [{ name: "page-design", model: design }, { name: "data-viz", model: "chart/maker" }, { name: "market-research" }];
  assert.deepEqual(chooseModel({}, { activeSkills: ["page-design"], catalog }), { provider: "openrouter", model: design });
  assert.deepEqual(chooseModel({}, { activeSkills: ["page-design", "data-viz"], catalog }), { provider: "openrouter", model: "chart/maker" }, "the skill activated last decides");
  assert.deepEqual(chooseModel({}, { activeSkills: ["data-viz", "page-design", "market-research"], catalog }), { provider: "openrouter", model: design },
    "a later skill that names no model does not take the choice away");
  const settings = { models: { skills: { "page-design": "owner/pick", "market-research": "owner/research" } } };
  assert.deepEqual(chooseModel(settings, { activeSkills: ["page-design"], catalog }), { provider: "openrouter", model: "owner/pick" }, "his choice wins over the front matter");
  assert.deepEqual(chooseModel(settings, { activeSkills: ["page-design", "market-research"], catalog }), { provider: "openrouter", model: "owner/research" }, "his choice gives a model to a skill whose file names none");
  assert.deepEqual(chooseModel(settings, { activeSkills: ["data-viz"], catalog }), { provider: "openrouter", model: "chart/maker" });
  assert.deepEqual(skillModels(settings, catalog), [{ skill: "data-viz", model: "chart/maker", from: "the skill's own file" },
    { skill: "market-research", model: "owner/research", from: "Alex's choice" }, { skill: "page-design", model: "owner/pick", from: "Alex's choice" }]);
});

test("with no active skill that names a model there is no model to name, so the usual one is used", () => {
  const catalog = [{ name: "page-design", model: design }, { name: "market-research" }];
  assert.equal(chooseModel({}, { activeSkills: [], catalog }), undefined);
  assert.equal(chooseModel({}, { activeSkills: ["market-research"], catalog }), undefined);
  assert.equal(chooseModel({ models: { skills: { "page-design": "owner/pick" } } }, { activeSkills: ["market-research"], catalog }), undefined, "a choice for a skill that is not active changes nothing");
  assert.equal(chooseModel({}, { activeSkills: ["constructor", "toString"], catalog }), undefined, "a skill name is only ever looked up as a saved entry");
  assert.equal(chooseModel({ models: { skills: {} } }, { activeSkills: ["constructor"], catalog: [] }), undefined);
  assert.equal(chooseModel(undefined, { activeSkills: ["page-design"] }), undefined);
  assert.equal(chooseModel(undefined), undefined);
});

test("the saved settings hold a model per skill and nothing else about models", () => {
  const models = { skills: { "page-design": "owner/pick" } };
  assert.deepEqual(settingsSchema.parse({ models }).models, models);
  assert.deepEqual(settingsSchema.parse({ models: {} }).models, {});
  const many = count => Object.fromEntries(Array.from({ length: count }, (unused, index) => [`skill-${index}`, "owner/pick"]));
  for (const bad of [{ default: "owner/pick" }, { runs: { goal: "owner/pick" } }, { skills: { "Page Design": "owner/pick" } }, { skills: { "page-design": "the strong one" } },
    { skills: { "page-design": null } }, { skills: many(13) }]) {
    assert.equal(settingsSchema.safeParse({ models: bad }).success, false, JSON.stringify(bad));
  }
  assert.equal(settingsSchema.safeParse({ models: { skills: many(12) } }).success, true);
  assert.equal(settingsOf(fresh()).models, undefined, "nothing is chosen until Alex chooses");
});

test("the model client sends the model named for one call and reports it with the usage, and otherwise sends its own", async () => {
  const sent = [];
  const reported = [];
  const usage = { prompt_tokens: 4, completion_tokens: 2, cost: 0.001 };
  const complete = openRouter("fixture-key", "a/own", async (url, options) => {
    sent.push(JSON.parse(options.body).model);
    return { ok: true, json: async () => ({ choices: [{ finish_reason: "stop", message: { role: "assistant", content: "Done." } }], usage }) };
  }, (seen, elapsed, used) => reported.push([seen, used]));
  const messages = [{ role: "user", content: "fixture question" }];
  await complete(messages, [], { model: "b/chosen" });
  await complete(messages, []);
  await complete(messages, [], { signal: AbortSignal.timeout(5000) });
  await complete(messages, [], { model: undefined });
  assert.deepEqual(sent, ["b/chosen", "a/own", "a/own", "a/own"]);
  assert.deepEqual(reported, [[usage, "b/chosen"], [usage, "a/own"], [usage, "a/own"], [usage, "a/own"]]);
});

test("a call that runs out of room is retried on the same named model", async () => {
  const sent = [];
  const replies = [{ finish_reason: "length", message: { role: "assistant", content: "" } }, { finish_reason: "stop", message: { role: "assistant", content: "Done." } }];
  const complete = openRouter("fixture-key", "a/own", async (url, options) => {
    sent.push(JSON.parse(options.body).model);
    return { ok: true, json: async () => ({ choices: [replies.shift()] }) };
  });
  assert.equal((await complete([{ role: "user", content: "fixture question" }], [], { model: "b/chosen" })).content, "Done.");
  assert.deepEqual(sent, ["b/chosen", "b/chosen"]);
});

test("switching to a skill's model and back keeps the whole conversation: the next call gets every message the last one had", async () => {
  await skillHome({ "page-design": design });
  try {
    const home = await household({ replies: [call("load_skill", { skill: "page-design" }, "load-1"), { content: "Here is the plan for the bakery page." }] });
    const { worker, seen, sent, time } = home;
    await worker.receive(6, "Plan a landing page for the bakery on Fifth.");
    assert.deepEqual(seen.map(item => item.model), [undefined, design], "the first call is on the usual model, and the call after the skill loads goes to the model that skill names");
    const [first, second] = seen;
    assert.deepEqual(second.messages.slice(0, first.messages.length - 1), first.messages.slice(0, -1), "the system text and everything said before are sent again unchanged");
    const [asked, askedAgain] = [first.messages.at(-1), second.messages[first.messages.length - 1]];
    assert.deepEqual([asked.role, askedAgain.role], ["user", "user"]);
    assert.ok(asked.content.includes("Plan a landing page for the bakery on Fifth."));
    assert.equal(askedAgain.content, asked.content, "his text and its context are sent again byte for byte");
    assert.equal(second.messages.length, first.messages.length + 2, "nothing is dropped and nothing but the tool call and its result is added");
    const [toolCall, toolResult] = second.messages.slice(-2);
    assert.deepEqual([toolCall.role, toolCall.tool_calls[0].id, toolCall.tool_calls[0].function.name], ["assistant", "load-1", "load_skill"]);
    assert.deepEqual([toolResult.role, toolResult.tool_call_id], ["tool", "load-1"]);
    assert.match(toolResult.content, /Design the page for page-design\./, "the new model is handed what the previous model asked for and what came back");
    assert.equal(sent.at(-1), "Here is the plan for the bakery page.");

    time.now += minute;
    home.replies.push({ content: "A hero, the menu, and the map." });
    await worker.receive(7, "What sections did you plan?");
    assert.equal(seen[2].model, undefined, "the next turn starts on the usual model again");
    assert.equal(seen[2].messages[0].content, first.messages[0].content, "the system text is the same for both models");
    const earlier = seen[2].messages.map(item => item.content);
    assert.ok(earlier.includes("Plan a landing page for the bakery on Fifth.") && earlier.includes("Here is the plan for the bakery page."),
      "the usual model still has the exchange the other model took part in");

    time.now += minute;
    home.replies.push({ content: "Warmer colours it is." });
    await worker.receive(8, "/page-design make it warmer");
    assert.equal(seen[3].model, design, "a skill he asks for by name is active from the first call of the turn");
    const later = seen[3].messages.map(item => item.content);
    for (const said of ["Plan a landing page for the bakery on Fifth.", "Here is the plan for the bakery page.", "What sections did you plan?", "A hero, the menu, and the map."]) {
      assert.ok(later.includes(said), `the skill's model is handed the earlier conversation: ${said}`);
    }
    assert.equal(seen.length, 4);
  } finally {
    useSkillHome(null);
  }
});

test("a skill model the provider refuses is replaced by the usual model for that one call, with the same messages", async () => {
  await skillHome({ "page-design": design });
  try {
    const calls = [];
    const logged = [];
    let status = 404;
    const assistant = createAssistant({ mcp: { reads: [] }, statePath: "ea/state", now: () => morning, log: line => logged.push(line),
      complete: async (messages, tools, options) => {
        calls.push({ model: options?.model, messages: structuredClone(messages), tools: tools.map(item => item.function.name), signal: options?.signal });
        if (options?.model) throw refusal(status);
        return { content: "Done on the usual model." };
      } });
    assert.equal(await assistant.reply(fresh(), "/page-design plan the bakery page"), "Done on the usual model.");
    assert.deepEqual(calls.map(item => item.model), [design, undefined], "the refused call is made once more with no model named");
    assert.deepEqual(calls[1].messages, calls[0].messages);
    assert.deepEqual(calls[1].tools, calls[0].tools);
    assert.ok(calls[1].signal instanceof AbortSignal && calls[1].signal === calls[0].signal);
    assert.deepEqual(logged, ["The model named by a skill was refused; the usual model was used."]);

    for (const other of [429, 500, 503]) {
      status = other;
      calls.length = 0;
      await assert.rejects(assistant.reply(fresh(), "/page-design plan the bakery page"), new RegExp(`HTTP ${other}`));
      assert.deepEqual(calls.map(item => item.model), [design], `a ${other} is not a refusal of the model, so nothing is repeated`);
    }
    assert.equal(logged.length, 1);
    assert.deepEqual([400, 404, 413, 499, 429, 399, 500, undefined].map(code => refusedByProvider({ status: code })), [true, true, true, true, false, false, false, false]);

    calls.length = 0;
    assert.equal(await assistant.reply(fresh(), "Plan the bakery page."), "Done on the usual model.");
    assert.deepEqual(calls.map(item => item.model), [undefined], "with no skill naming a model every call is made exactly as before");
  } finally {
    useSkillHome(null);
  }
});

test("Alex's choice for a skill decides the model in a real turn, over the model the skill's file names", async () => {
  await skillHome({ "page-design": design, "plain-design": null });
  try {
    const used = [];
    const assistant = createAssistant({ mcp: { reads: [] }, statePath: "ea/state", now: () => morning,
      complete: async (messages, tools, options) => { used.push(options?.model); return { content: "Done." }; } });
    const state = { ...fresh(), autonomy: { settings: { models: { skills: { "page-design": "owner/pick", "plain-design": "owner/plain" } } } } };
    await assistant.reply(state, "/page-design plan the bakery page");
    await assistant.reply(state, "/plain-design plan the bakery page");
    await assistant.reply(state, "/page-design then /plain-design the bakery page");
    await assistant.reply(state, "Plan the bakery page.");
    assert.deepEqual(used, ["owner/pick", "owner/plain", "owner/plain", undefined]);
  } finally {
    useSkillHome(null);
  }
});

test("the models tool finds models by Alex's words, ranks the closest first, and leaves out any that cannot call tools", async () => {
  const { run, session } = await ownerSession();
  assert.match(session.tools.find(item => item.name === "models").description, /^Look up the AI models this assistant can use\./);
  assert.deepEqual((await run("models", { query: "claude" })).models.map(item => item.id), ["anthropic/claude-big", "anthropic/claude-small"], "equal matches are listed newest first");
  assert.deepEqual((await run("models", { query: "Anthropic small" })).models.map(item => item.id), ["anthropic/claude-small", "anthropic/claude-big"], "more of his words matched ranks higher than newer");
  const flash = await run("models", { query: "gemini flash" });
  assert.deepEqual(flash, { provider: "openrouter", models: [{ id: "google/gemini-flash", name: "Google: Gemini Flash", contextLength: 1_000_000, promptPerMillion: 3, completionPerMillion: 15, readsImages: false }] },
    "a model that cannot call tools, and a name this assistant cannot be given, are left out");
  assert.deepEqual((await run("models", { query: "claude small" })).models[0],
    { id: "anthropic/claude-small", name: "Anthropic: Claude Small", contextLength: 150_000, promptPerMillion: 0.1, completionPerMillion: 0.5, readsImages: true });
  assert.deepEqual((await run("models", { query: "claude", limit: 1 })).models.map(item => item.id), ["anthropic/claude-big"]);
  assert.deepEqual((await run("models", { query: "auto router" })).models[0].promptPerMillion, null, "a price OpenRouter does not state is not invented");
  assert.deepEqual(await run("models", { query: "mistral" }), { provider: "openrouter", models: [] });
  assert.equal(matchModels(openRouterList(), "anthropic google auto", 12).length, 4);
  const tool = session.tools.find(item => item.name === "models");
  for (const bad of [{ query: "c" }, { query: "c".repeat(81) }, { limit: 13 }, { limit: 0 }, { maker: "anthropic" }]) assert.equal(tool.schema.safeParse(bad).success, false, JSON.stringify(bad));

  const down = await ownerSession({ modelCatalog: async () => { throw new Error("offline"); } });
  assert.deepEqual(await down.run("models", { query: "claude" }), { error: "The model list could not be read just now." });
});

test("the models tool with no words says which model is in use now and which model each skill uses, in every kind of run", async () => {
  const state = { ...fresh(), autonomy: { settings: { models: { skills: { "plain-design": "anthropic/claude-big" } } } } };
  const choices = [{ skill: "page-design", model: "openrouter:" + design, from: "the skill's own file" }, { skill: "plain-design", model: "openrouter:anthropic/claude-big", from: "Alex's choice" }];
  const idle = await ownerSession({ state, modelCatalog: async () => { throw new Error("offline"); } });
  assert.deepEqual(await idle.run("models"), { provider: "openrouter", onNow: "openrouter:" + usual, usualModel: "openrouter:" + usual, skills: choices, models: [], note: "The model list could not be read just now." }, "the current choices need no model list");
  const working = await ownerSession({ state, inUse: ["page-design", "plain-design"] });
  assert.equal((await working.run("models")).onNow, "openrouter:anthropic/claude-big");
  const goal = await ownerSession({ state, inUse: ["page-design"], task: { category: "goal", goal: { id: "11111111-2222-4333-8444-555555555555", title: "Bakery page", steps: 0 }, maxSteps: 3, workFile: { characters: 0 } } });
  assert.equal((await goal.run("models")).onNow, "openrouter:" + design);
  assert.equal((await goal.run("models", { query: "claude" })).models.length, 2);
  assert.equal(goal.session.tools.some(item => item.name === "skill_model"), false, "only a conversation with Alex can change a skill's model");
});

test("setting a skill's model saves Alex's choice after the model is found, can call tools and answers a test request, and it wins over the skill's file", async () => {
  const { run, state, tested, session } = await ownerSession();
  assert.match(session.tools.find(item => item.name === "skill_model").description, /^Read or change which model a skill uses, when Alex asks\./);
  assert.deepEqual(await run("skill_model"), { usualModel: "openrouter:" + usual, skills: [{ skill: "page-design", model: "openrouter:" + design, from: "the skill's own file" }] });
  assert.equal(tested.length, 0);

  const saved = await run("skill_model", { skill: "page-design", model: "anthropic/claude-big" });
  assert.deepEqual(saved, { saved: true, skill: "page-design", model: "openrouter:anthropic/claude-big", contextLength: 1_000_000, promptPerMillion: 3, completionPerMillion: 15,
    usualModel: "openrouter:" + usual, skills: [{ skill: "page-design", model: "openrouter:anthropic/claude-big", from: "Alex's choice" }] });
  assert.deepEqual(state.autonomy.settings, { models: { skills: { "page-design": "openrouter:anthropic/claude-big" } } });
  assert.deepEqual(chooseModel(settingsOf(state), { activeSkills: ["page-design"], catalog: [{ name: "page-design", model: design }] }), { provider: "openrouter", model: "anthropic/claude-big" });
  assert.deepEqual(tested.map(item => [item.model, item.tools, item.messages.map(message => message.role), item.messages[1].content]),
    [["anthropic/claude-big", ["ready"], ["system", "user"], "Call the tool named ready."]], "the model is tried once for real, with this assistant's own key, before it is saved");

  const small = await run("skill_model", { skill: "market-research", model: "anthropic/claude-small" });
  assert.deepEqual([small.contextLength, small.promptPerMillion, small.completionPerMillion], [150_000, 0.1, 0.5]);
  assert.equal(small.note, "Long conversations will not fit in this model; when that happens that step uses your usual model.");
  assert.equal(saved.note, undefined, "a model with room for a long conversation gets no warning");
  assert.deepEqual(state.autonomy.settings.models.skills, { "page-design": "openrouter:anthropic/claude-big", "market-research": "openrouter:anthropic/claude-small" });
  assert.ok(settingsSchema.safeParse(state.autonomy.settings).success);
});

test("a skill's model is not saved when OpenRouter does not list it, it cannot call tools, it fails the test request, or the skill is unknown", async () => {
  const { run, state, tested } = await ownerSession({ ready: ["anthropic/claude-big"] });
  assert.deepEqual(await run("skill_model", { skill: "page-design", model: "anthropic/claude-huge" }), { error: "OpenRouter has no model by that name." });
  assert.deepEqual(await run("skill_model", { skill: "page-design", model: "google/gemini-notools" }), { error: "That model cannot call tools, so it cannot run this assistant." });
  assert.equal(tested.length, 0, "a model that is not listed or cannot call tools is never sent a request");
  assert.deepEqual(await run("skill_model", { skill: "page-design", model: "google/gemini-flash" }),
    { error: "That model did not answer a test request with this assistant's key, so it was not saved." });
  assert.deepEqual(tested.map(item => item.model), ["google/gemini-flash"]);
  assert.match((await run("skill_model", { skill: "logo-design", model: "anthropic/claude-big" })).error, /^No skill has that name\./);
  assert.equal(state.autonomy?.settings, undefined, "nothing was saved");

  const failing = await ownerSession({ ready: [] });
  failing.tested.push = () => { throw refusal(402); };
  assert.match((await failing.run("skill_model", { skill: "page-design", model: "anthropic/claude-big" })).error, /did not answer a test request/, "a key that cannot use the model is a refusal, never a crash");
  const offline = await ownerSession({ modelCatalog: async () => { throw new Error("offline"); } });
  assert.deepEqual(await offline.run("skill_model", { skill: "page-design", model: "anthropic/claude-big" }), { error: "The model list could not be read just now." });
  const looked = [];
  const injected = await ownerSession({ lookupModel: async id => { looked.push(id); return id === "lab/new-model" ? { id, supported_parameters: ["tools"] } : null; }, ready: ["lab/new-model"],
    modelCatalog: async () => { throw new Error("the injected lookup is the only source asked"); } });
  assert.deepEqual(await injected.run("skill_model", { skill: "page-design", model: "lab/new-model" }), { saved: true, skill: "page-design", model: "openrouter:lab/new-model",
    contextLength: null, promptPerMillion: null, completionPerMillion: null, usualModel: "openrouter:" + usual, skills: [{ skill: "page-design", model: "openrouter:lab/new-model", from: "Alex's choice" }] });
  assert.deepEqual(looked, ["lab/new-model"]);

  const tool = injected.session.tools.find(item => item.name === "skill_model");
  for (const bad of [{ skill: "page-design" }, { model: "anthropic/claude-big" }, { model: null }, { skill: "page-design", model: "claude text" }, { skill: "Page Design", model: null },
    { skill: "page-design", model: "anthropic/claude-big", run: "goal" }]) assert.equal(tool.schema.safeParse(bad).success, false, JSON.stringify(bad));
});

test("null removes Alex's choice for a skill and puts it back on the model its own file names", async () => {
  const state = { ...fresh(), autonomy: { settings: { dailyTexts: 2, models: { skills: { "page-design": "anthropic/claude-big", "plain-design": "anthropic/claude-small" } } } } };
  const { run, tested } = await ownerSession({ state, text: "Put page design back on its own model." });
  const back = await run("skill_model", { skill: "page-design", model: null });
  assert.deepEqual(back, { saved: true, skill: "page-design", usualModel: "openrouter:" + usual,
    skills: [{ skill: "page-design", model: "openrouter:" + design, from: "the skill's own file" }, { skill: "plain-design", model: "openrouter:anthropic/claude-small", from: "Alex's choice" }] });
  assert.deepEqual(state.autonomy.settings, { dailyTexts: 2, models: { skills: { "plain-design": "anthropic/claude-small" } } });
  await run("skill_model", { skill: "plain-design", model: null });
  assert.deepEqual(state.autonomy.settings, { dailyTexts: 2 }, "the last choice removed leaves no empty entry behind, and his other settings are untouched");
  assert.deepEqual((await run("skill_model")).skills, [{ skill: "page-design", model: "openrouter:" + design, from: "the skill's own file" }]);
  assert.equal(tested.length, 0, "removing a choice tests nothing");
});

test("a skill's model does not change unless Alex asked for it, and the settings tool cannot be used to set one", async () => {
  const asked = [];
  const judge = async (kind, context) => { asked.push(context); return refusing(kind); };
  const { run, state, tested, session } = await ownerSession({ judge, text: "How is the day looking?" });
  const refused = await run("skill_model", { skill: "page-design", model: "anthropic/claude-big" });
  assert.match(refused.error, /own text does not ask for this change/);
  assert.match((await run("skill_model", { skill: "page-design", model: null })).error, /own text does not ask for this change/);
  assert.match(asked[0], /What Alex just texted:\nHow is the day looking\?\n\nThe change his assistant wants to make:\nMake the skill page-design use the model anthropic\/claude-big$/);
  assert.equal(state.autonomy?.settings, undefined);
  assert.equal(tested.length, 0);
  assert.deepEqual((await run("skill_model")).skills.map(item => item.skill), ["page-design"], "reading the choices needs no asking");
  assert.equal(session.tools.find(item => item.name === "autonomy_settings").schema.safeParse({ models: { skills: { "page-design": "anthropic/claude-big" } } }).success, false);

  const full = { ...fresh(), autonomy: { settings: { models: { skills: Object.fromEntries(Array.from({ length: 12 }, (unused, index) => [`skill-${index}`, "anthropic/claude-big"])) } } } };
  const crowded = await ownerSession({ state: full });
  assert.match((await crowded.run("skill_model", { skill: "page-design", model: "anthropic/claude-big" })).error, /^12 skills/);
});

test("the live model list is read from OpenRouter once and kept for six hours, and a failed read is never kept", async () => {
  const time = { now: morning };
  const asked = [];
  let answer = () => ({ ok: true, json: async () => ({ data: [...openRouterList(), null, { name: "No id" }] }) });
  const catalog = createModelCatalog({ providerId: "openrouter", now: () => time.now, request: async (url, options) => { asked.push([url, options.signal instanceof AbortSignal, options.redirect]); return answer(); } });
  assert.equal((await catalog()).length, 6, "entries with no id are dropped");
  time.now += 6 * 60 * minute - 1;
  await catalog();
  assert.deepEqual(asked, [["https://openrouter.ai/api/v1/models?output_modalities=all", true, "error"]]);
  time.now += 1;
  answer = () => ({ ok: false, status: 503 });
  await assert.rejects(catalog(), /model list is unavailable/);
  answer = () => ({ ok: true, json: async () => ({ data: [listed("lab/new-model", "Lab: New", 500)] }) });
  assert.deepEqual((await catalog()).map(item => item.id), ["lab/new-model"]);
  assert.equal(asked.length, 3);
});

test("skill model references choose an explicit provider or keep the default provider", () => {
  const activeSkills = ["writing"];
  const catalog = [{ name: "writing", model: "venice:glm-5-3-flash-uncensored" }];
  assert.deepEqual(chooseModel({}, { activeSkills, catalog }), { provider: "venice", model: "glm-5-3-flash-uncensored" });
  const settings = { models: { skills: { writing: "qwen-3.8-27b-uncensored" } } };
  assert.deepEqual(chooseModel(settings, { activeSkills, catalog, defaultProvider: "xfield" }), { provider: "xfield", model: "qwen-3.8-27b-uncensored" });
});

test("Venice lists online text models and reports capability, context and actual per-million prices", async () => {
  const entry = { id: "venice-text", type: "text", context_length: 1_000_000, model_spec: {
    name: "Venice Text", pricing: { input: { usd: 0.2 } },
    capabilities: { supportsFunctionCalling: true, supportsReasoning: true, supportsVision: true },
  } };
  const catalog = createModelCatalog({ providerId: "venice", key: "fixture", request: async (url, options) => {
    assert.equal(url, "https://api.venice.ai/api/v1/models");
    assert.equal(options.headers.authorization, "Bearer fixture");
    return { ok: true, json: async () => ({ data: [entry, { ...entry, type: "image" }, { ...entry, model_spec: { offline: true } }] }) };
  } });
  const models = await catalog();
  assert.equal(models.length, 1);
  assert.deepEqual(models[0].supported_parameters, ["tools"]);
  assert.equal(models[0].supports_reasoning, true);
  assert.deepEqual(describeModel(models[0]), { id: "venice-text", name: "Venice Text", contextLength: 1_000_000, promptPerMillion: 0.2, completionPerMillion: null, readsImages: true });
});

test("xfield lists only text output models and keeps the OpenRouter-shaped data", async () => {
  const entry = listed("a-text-model", "Text", 800, { architecture: { output_modalities: ["text"], input_modalities: ["text"] } });
  const catalog = createModelCatalog({ providerId: "xfield", request: async () =>
    ({ ok: true, json: async () => ({ data: [entry, { ...entry, architecture: { output_modalities: ["image"] } }, { ...entry, architecture: {} }] }) }) });
  assert.deepEqual(await catalog(), [entry]);
});

test("a provider without a catalog reports an empty list and a note without calling the network", async () => {
  const catalog = createModelCatalog({ providerId: "other", request: () => assert.fail("unexpected request") });
  assert.deepEqual(await catalog(), []);
  assert.match(catalog.note, /no model catalog/);
});

test("a skill model uses its named provider's catalog and completion", async () => {
  const id = "glm-5-3-flash-uncensored";
  const { run, state, tested } = await ownerSession({ ready: [id],
    modelCatalogs: { openrouter: async () => openRouterList(), venice: async () => [listed(id, "GLM", 200)] } });
  const chosen = await run("skill_model", { skill: "page-design", model: "venice:" + id });
  assert.equal(chosen.model, "venice:" + id);
  assert.equal(state.autonomy.settings.models.skills["page-design"], "venice:" + id);
  assert.deepEqual(tested.map(({ provider, model }) => [provider, model]), [["venice", id]]);
  assert.deepEqual(await run("skill_model", { skill: "page-design", model: "venice:missing" }), { error: "Venice has no model by that name." });
  assert.equal(tested.length, 1);
});

test("a bare model keeps the active provider and the suggested models are listed first", async () => {
  const deepseek = "deepseek-v4-1-flash-uncensored";
  const glm = "glm-5-3-flash-uncensored";
  const { run, tested } = await ownerSession({ defaultProvider: "venice", ready: [glm],
    modelCatalog: async () => [listed("other-model", "Other", 999), listed(glm, "GLM", 100), listed(deepseek, "DeepSeek", 10)] });
  const list = await run("models");
  assert.equal(list.provider, "venice");
  assert.deepEqual(list.models.map(item => item.id), [deepseek, glm, "other-model"]);
  assert.deepEqual((await run("models", { query: "other model" })).models.map(item => item.id), ["other-model"]);
  assert.equal((await run("skill_model", { skill: "page-design", model: glm })).model, "venice:" + glm);
  assert.deepEqual(tested.map(({ provider, model }) => [provider, model]), [["venice", glm]]);
});

test("new uncensored or abliterated xfield Qwen models go ahead of the saved short list", async () => {
  const { run } = await ownerSession({
    defaultProvider: "xfield",
    modelCatalog: async () => [
      { id: "generic-text-model" }, { id: "qwen-3.8-27b-uncensored" }, { id: "qwen-new-abliterated" },
      { id: "known-no-tools", supported_parameters: [] },
    ],
  });
  const listed = await run("models");
  assert.deepEqual(listed.models.map(item => item.id), ["qwen-new-abliterated", "qwen-3.8-27b-uncensored", "generic-text-model"]);
});


test("the assistant reads, switches and restores the usual model from ordinary owner requests", async () => {
  const venice = "zai-org-glm-5-2";
  const xfield = "qwen-4-35b-a3b-uncensored";
  const home = await household({
    replies: [
      call("usual_model", { model: "venice:" + venice }), call("ready", {}), { content: "I’ve switched to GLM 5.2 on Venice." },
      { content: "I’m using GLM 5.2 on Venice." },
      call("usual_model", { model: "xfield:" + xfield }), call("ready", { unexpected: true }), { content: "The Qwen tool check failed. I’m still on Venice." },
      call("usual_model", { model: "xfield:" + xfield }), call("ready", {}), { content: "I’m on Qwen through xField now." },
      call("usual_model", { model: null }), { content: "Back on my startup model." },
      { content: "Hello again." },
    ],
    modelCatalogs: { openrouter: async () => [], venice: async () => [listed(venice, "GLM", 300)], xfield: async () => [listed(xfield, "Qwen", 250)] },
  });
  const origin = { chatId: 1 };
  const usualChoice = async () => (await home.store.load()).state.autonomy.settings.models?.usual;
  assert.equal(home.seen.length, 0);
  await home.worker.arrive(6, "Can you use GLM 5.2 through Venice for our chats from now on?", origin);
  assert.equal(home.sent.at(-1), "I’ve switched to GLM 5.2 on Venice.");
  assert.equal(await usualChoice(), "venice:" + venice);
  const beforeStatus = home.seen.length;
  await home.worker.arrive(7, "Which model are you using right now?", origin);
  assert.equal(home.sent.at(-1), "I’m using GLM 5.2 on Venice.");
  assert.equal(home.seen.slice(beforeStatus).length, 1);
  assert.match(home.seen[beforeStatus].messages.map(message => message.content).join("\n"), /"usualModel":"venice:zai-org-glm-5-2"/u);
  await home.worker.arrive(8, "Try using the xField Qwen model for our chats.", origin);
  assert.equal(home.sent.at(-1), "The Qwen tool check failed. I’m still on Venice.");
  assert.equal(await usualChoice(), "venice:" + venice);
  await home.worker.arrive(9, "Try that xField switch again, please.", origin);
  assert.equal(await usualChoice(), "xfield:" + xfield);
  await home.worker.arrive(10, "Let’s go back to whichever model you started with.", origin);
  assert.equal(await usualChoice(), undefined);
  assert.equal(home.sent.at(-1), "Back on my startup model.");
  await home.worker.arrive(11, "Hello again", origin);
  assert.equal(home.seen.at(-1).provider, undefined);
});
