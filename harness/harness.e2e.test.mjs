import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { EventEmitter, once } from "node:events";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { memoryStore } from "../adapters/memory-store.mjs";
import { createAssistant } from "../assistant/create-assistant.mjs";
import { CapabilityAdapterRegistry } from "../capabilities/adapter-registry.mjs";
import { capabilitySettingsSchema } from "../capabilities/adapter-settings.mjs";
import { calendarCapability, createCalendarReader } from "../capabilities/calendar/calendar-window.mjs";
import { createWorker } from "../imessage/worker.mjs";
import { createProductionHarness } from "../main.mjs";
import { createPermissionRouter } from "../permission/permission-router.mjs";
import { loadSkill, useSkillHome } from "../skill-system/skills.mjs";
import { createHarnessAmbientContext } from "./ambient-context.mjs";
import { formatLifeQueue } from "./life-queue.mjs";
import { createHarnessRunStore } from "./run-store.mjs";

const chat = { chatId: 41 };
const actor = { kind: "messages", ...chat };
const approval = /Approve permission ([0-9a-f]{12})/u;
const timeout = 25_000;
const onMac = { timeout, skip: process.platform !== "darwin" };
const noNetwork = {
  connected: false, catalog: [], reads: [], has: () => false,
  call() { throw new Error("The fixture does not have a live connector."); },
};

function toolCall(name, args) {
  return { tool_calls: [{ id: randomUUID(), type: "function", function: { name, arguments: JSON.stringify(args) } }] };
}

function lastTool(messages) {
  const result = messages.findLast(message => message.role === "tool");
  return result && JSON.parse(result.content);
}

async function setup(t, complete, { mcp = noNetwork, remote = {}, local, remoteFactory, taskOwner, calendarReader } = {}) {
  const dataDir = await mkdtemp(join(tmpdir(), "iphone-harness-e2e-"));
  const lifeRoot = join(dataDir, "life");
  const skillRoot = join(dataDir, "skills");
  useSkillHome(skillRoot);
  t.after(() => useSkillHome(null));

  let note;
  const store = memoryStore({
    async call(name, args) {
      if (name === "memory_get") {
        return note ? { ok: true, note: structuredClone(note) } : { ok: false, error: "note not found" };
      }
      assert.equal(name, "memory_put");
      if (note) assert.equal(args.baseRevision, note.revision);
      note = { revision: (note?.revision ?? 0) + 1, path: args.path + ".md", content: args.content };
      return { ok: true, note: structuredClone(note) };
    },
  }, { vault: "Fixture", path: "local/state", owner: "+15551230000", zone: "UTC" });
  await store.provision(0);
  const harness = await createProductionHarness({
    config: { dataDir, lifeRoot, remote, repository: "local/selected" },
    ownerStore: store, mcp, calendarReader, local, remoteFactory,
  });
  const permissionRouter = createPermissionRouter({ adapters: [harness.continuation.adapter] });
  const assistant = createAssistant({ mcp, calendarReader, harness, permissionRouter, statePath: "local/state", complete });
  const sent = [];
  const received = new EventEmitter();
  const worker = createWorker({
    store, assistant, permissionRouter, harnessContinuation: harness.continuation,
    send: async (text, _attachment, options) => {
      sent.push({ text, chatId: options?.chatId });
      received.emit("message");
    },
  });
  harness.attach({ serializeOwnerState: request => taskOwner ? taskOwner(request, worker) : worker.serializeOwnerState(request) });
  t.after(async () => {
    try {
      await worker.shutdown({ timeoutMs: 1000 });
      await harness.close();
    } finally {
      await rm(dataDir, { recursive: true, force: true });
    }
  });

  let row = 0;
  const receive = (text, origin = chat) => worker.receive(++row, text, origin);
  async function message(predicate, cursor = 0) {
    const signal = AbortSignal.timeout(12_000);
    for (;;) {
      const found = sent.slice(cursor).find(predicate);
      if (found) return found;
      try {
        await once(received, "message", { signal });
      } catch (error) {
        throw new Error(`No fixture message matched. Replies: ${JSON.stringify(sent.slice(cursor))}`, { cause: error });
      }
    }
  }
  async function decide(verb, cursor, detail) {
    const prompt = await message(item => approval.test(item.text), cursor);
    assert.equal(prompt.chatId, chat.chatId);
    if (detail) assert.match(prompt.text, detail);
    await receive(verb + " permission " + approval.exec(prompt.text)[1]);
    return prompt;
  }
  return { dataDir, lifeRoot, assistant, harness, store, sent, receive, decide, message };
}

test("the harness and Life agenda use the selected Calendar when Scraper is disconnected", { timeout }, async t => {
  const at = Date.now();
  const appointment = { id: "test-appointment", title: "Custom Calendar appointment",
    start: new Date(at + 3_600_000).toISOString(), end: new Date(at + 7_200_000).toISOString() };
  const settings = capabilitySettingsSchema.parse({
    version: 1, bindings: { [calendarCapability]: "test-calendar" },
    adapters: { "test-calendar": { transport: "http", url: "https://calendar.example.test/events" } },
  });
  let reads = 0;
  const adapterRegistry = new CapabilityAdapterRegistry(settings, { request: async () => {
    reads++;
    return Response.json({ calendars: [{ id: "work", label: "Custom Calendar", events: [appointment] }] });
  } });
  const calendarReader = createCalendarReader({ mcp: noNetwork, adapterRegistry });
  const home = await setup(t, async () => assert.fail("Publishing the agenda does not call the model."), { calendarReader });
  assert.match(home.harness.describe(["connected"]), /connected\.calendar_events/u);
  const path = join(home.lifeRoot, "calendar", "agenda.json");
  const signal = AbortSignal.timeout(6_000);
  let agenda;
  while (!agenda) {
    try { agenda = JSON.parse(await readFile(path, "utf8")); }
    catch (error) {
      if (error.code !== "ENOENT") throw error;
      await sleep(25, undefined, { signal });
    }
  }
  assert.equal(agenda.events[0].title, appointment.title);
  assert.equal(agenda.events[0].connectionId, "adapter:test-calendar:work");
  assert.equal(reads, 1);
});

test("ordinary Messages leave run_code unloaded and do not surface clipboard through discovery", { timeout }, async t => {
  let ordinaryCalls = 0;
  const home = await setup(t, async (_messages, offered) => {
    ordinaryCalls++;
    assert.ok(!offered.some(tool => tool.function.name === "run_code"));
    return { content: "I like the blue icon too." };
  });
  await home.receive("I like the blue Safari icon.");
  assert.equal(ordinaryCalls, 1);
  assert.deepEqual(home.sent, [{ chatId: chat.chatId, text: "I like the blue icon too." }]);
  await home.receive("Run some JavaScript.", {});
  assert.equal(ordinaryCalls, 2);
  const context = createHarnessAmbientContext();
  assert.ok(!context.discover("read Mac clipboard", "I like the blue Safari icon.").includes("clipboard"));
  assert.ok(context.scopes("Read my Mac clipboard.").includes("clipboard"));
  assert.ok(context.scopes("Use the installed Local Browser skill to read the current Chrome page.").includes("computer"));
  assert.ok(context.scopes("A quick follow-up. Use the Local Browser skill to read the open Chrome page.").includes("computer"));
  assert.ok(!context.scopes("How do browsers work? Check the calendar.").includes("computer"));
  assert.ok(!context.scopes("How do browsers work?").includes("computer"));
});

test("the same run_code entry discovers desktop capabilities for a natural follow-up", { timeout }, async t => {
  let calls = 0;
  const home = await setup(t, async (messages, offered) => {
    calls++;
    const run = offered.filter(tool => tool.function.name === "run_code");
    if (calls === 1) {
      assert.equal(run.length, 0);
      assert.ok(offered.some(tool => tool.function.name === "search_tools"));
      return toolCall("search_tools", { query: "inspect Mac desktop window" });
    }
    assert.equal(run.length, 1);
    assert.match(run[0].function.description, /computer\.inventory/);
    assert.ok(!offered.some(tool => /^computer(?:\.|_)/u.test(tool.function.name)));
    assert.equal(lastTool(messages).nowOffered[0].name, "run_code");
    return { content: "I found the local window controls." };
  });
  await home.receive("Could you bring that one to the front?");
  assert.equal(calls, 2);
  assert.equal(home.sent.at(-1).text, "I found the local window controls.");
});

const languages = [
  ["javascript", 'const values = [6, 7, 8]; finish({summary: "Total " + values.reduce((a,b) => a + b)});'],
  ["typescript", 'const values: number[] = [6, 7, 8]; finish({summary: "Total " + values.reduce((a,b) => a + b)});'],
  ["python", 'values = [6, 7, 8]\nfinish({"summary": "Total " + str(sum(values))})'],
];

for (const [language, code] of languages) {
  test(`Messages runs ${language} locally and keeps source and workspace output out of the next model call`, onMac, async t => {
    let outcome;
    const home = await setup(t, async (messages, offered) => {
      assert.equal(offered.filter(tool => tool.function.name === "run_code").length, 1);
      outcome = lastTool(messages);
      if (!outcome) return toolCall("run_code", { language, code });
      assert.equal(outcome.backend, "local");
      assert.equal(outcome.summary, "Total 21");
      assert.equal(outcome.outcome, "completed");
      assert.deepEqual(outcome.artifacts, []);
      assert.ok(!JSON.stringify(messages).includes("[6, 7, 8]"));
      return { content: outcome.summary };
    });
    await home.receive(`Run ${language} and total six, seven, and eight.`);
    assert.deepEqual(home.sent.at(-1), { chatId: chat.chatId, text: "Total 21" });
    const receipts = createHarnessRunStore({ dataDir: home.dataDir });
    try {
      const receipt = receipts.readReceipt({ actor, runId: outcome.runId });
      assert.equal(receipt.outcome, "completed");
      assert.equal(receipt.language, language);
      assert.match(receipt.sourceHash, /^[a-f0-9]{64}$/u);
      assert.ok(!JSON.stringify(receipt).includes("[6, 7, 8]"));
    } finally {
      receipts.close();
    }
  });
}

test("an ordinary URL request asks the same chat before egress and honours refusal", onMac, async t => {
  let outcome;
  const code = `try {
    await callTool("http.get", {url: "https://example.com/"});
    finish({summary: "Unexpected request completion"});
  } catch {
    finish({summary: "The page read was declined."});
  }`;
  const home = await setup(t, async (messages, offered) => {
    assert.match(offered.find(tool => tool.function.name === "run_code")?.function.description, /http\.get/);
    outcome = lastTool(messages);
    if (!outcome) return toolCall("run_code", { language: "javascript", code });
    return { content: outcome.summary };
  });
  const running = home.receive("Fetch https://example.com and tell me the title.");
  await home.decide("Decline", 0, /example\.com/);
  await running;
  assert.equal(home.sent.at(-1).text, "The page read was declined.");
  assert.deepEqual(outcome.recentOperations, [{ name: "http.get", outcome: "blocked" }]);
});

test("the local guest uses only the typed connected read and only after exact approval", onMac, async t => {
  const reads = [];
  const inputSchema = {
    type: "object", properties: { query: { type: "string" }, limit: { type: "integer", maximum: 25 } },
    required: ["query"], additionalProperties: false,
  };
  const names = ["crm_person_search", "crm_organization_search"];
  const mcp = {
    connected: true,
    has: name => names.includes(name),
    catalog: names.map(name => ({ name, inputSchema, kind: "read", description: "Search the fixture CRM." })),
    async call(name, args) {
      assert.ok(names.includes(name));
      reads.push([name, args.query]);
      const organization = { entityId: "org-fixture", entityKind: "organization", domain: "crm_organization",
        displayName: "Example Workshop", content: "Fixture relationship", updatedAt: "2026-12-03T20:00:00Z" };
      return { ok: true, items: name === "crm_organization_search" ? [organization] : [],
        pageInfo: { hasNextPage: false, endCursor: null } };
    },
  };
  const code = `const found = await callTool("connected.crm_search", {query: "Example Workshop"});
    finish({summary: found.results[0].title + " found"});`;
  let outcome;
  const home = await setup(t, async (messages, offered) => {
    outcome = lastTool(messages);
    assert.match(offered.find(tool => tool.function.name === "run_code")?.function.description, /connected\.crm_search/);
    if (!outcome) return toolCall("run_code", { language: "javascript", code });
    assert.ok(!JSON.stringify(messages).includes("Fixture relationship"));
    return { content: outcome.summary };
  }, { mcp });
  const running = home.receive("Run code to check the CRM for Example Workshop.");
  const prompt = await home.message(item => approval.test(item.text));
  assert.equal(prompt.chatId, chat.chatId);
  assert.deepEqual(reads, []);
  await home.decide("Approve", 0, /crm_search/);
  await running;
  assert.equal(home.sent.at(-1).text, "Example Workshop found");
  assert.deepEqual(reads, names.map(name => [name, "Example Workshop"]));
  assert.deepEqual(outcome.recentOperations, [{ name: "connected.crm_search", outcome: "confirmed" }]);
});

test("a selected local artifact stays out of Messages context unless its exact text is requested", onMac, async t => {
  const text = "Synthetic bytes for the private artifact fixture.";
  let code = `const artifact = await callTool("artifact.save_text", {text: ${JSON.stringify(text)}});
    finish({summary: "Saved the selected text.", artifacts: [artifact]});`;
  let outcome;
  const home = await setup(t, async (messages, offered) => {
    const runTool = offered.find(tool => tool.function.name === "run_code");
    if (!runTool) {
      return toolCall("search_tools", { query: "read the local artifact" });
    }
    assert.match(runTool.function.description, /artifact\.save_text\(\{text: string\}\)/);
    outcome = lastTool(messages);
    if (!outcome || outcome.nowOffered) return toolCall("run_code", { language: "javascript", code });
    assert.ok(!JSON.stringify(messages).includes(text));
    return { content: outcome.summary };
  });
  const running = home.receive("Run JavaScript and keep the selected result as a local artifact.");
  await home.decide("Approve", 0);
  await running;
  assert.equal(home.sent.at(-1).text, "Saved the selected text.");
  assert.equal(outcome.artifacts.length, 1);
  const reference = { runId: outcome.runId, artifact: outcome.artifacts[0] };
  const receipts = createHarnessRunStore({ dataDir: home.dataDir });
  try {
    const request = { runId: reference.runId, ref: reference.artifact };
    assert.equal(receipts.readArtifact({ ...request, actor }).toString("utf8"), text);
    assert.throws(() => receipts.readArtifact({ ...request, actor: { kind: "messages", chatId: 99 } }));
  } finally {
    receipts.close();
  }
  code = `const page = await callTool("artifact.read_text", ${JSON.stringify(reference)});
    finish({summary: page.text.startsWith("Synthetic bytes") ? "Reopened the exact artifact." : "No matching content."});`;
  const cursor = home.sent.length;
  const reopen = home.receive("Reopen the exact saved code result from that local artifact.");
  const first = await home.message(() => true, cursor);
  assert.match(first.text, approval, JSON.stringify(outcome));
  await home.decide("Approve", cursor, /Local text artifact/);
  await reopen;
  assert.equal(home.sent.at(-1).text, "Reopened the exact artifact.");
  assert.deepEqual(outcome.recentOperations, [{ name: "artifact.read_text", outcome: "confirmed" }]);
});

const fixtureSkill = "messages-package-fixture";

async function packageZip(dataDir, filename, reference) {
  const root = await mkdtemp(join(dataDir, "package-source-"));
  await mkdir(join(root, "references"));
  await mkdir(join(root, "scripts"));
  await mkdir(join(root, "templates"));
  await Promise.all([
    writeFile(join(root, "SKILL.md"), `---\nname: ${fixtureSkill}\ndescription: A fixture skill.\n---\n\nRead the packaged reference.\n`),
    writeFile(join(root, "references", "note.md"), reference),
    writeFile(join(root, "scripts", "demo.js"), `import { readFileSync, writeFileSync } from "node:fs";
      import { join } from "node:path";
      import { label } from "./label.mjs";
      let readonly = false;
      try { writeFileSync("templates/card.txt", "changed"); } catch { readonly = true; }
      if (!readonly) throw Error("The approved package must be read-only");
      writeFileSync(join(outputDirectory, "test.txt"), "checked");
      console.log(label(process.argv[2], readFileSync("templates/card.txt", "utf8").trim()));`),
    writeFile(join(root, "scripts", "label.mjs"), 'export const label = (name, template) => template.replace("{name}", name);'),
    writeFile(join(root, "templates", "card.txt"), "Checked {name}"),
    writeFile(join(root, "skill-harness.json"), JSON.stringify({
      dependencies: ["references/note.md"], scripts: { "demo.js": { capabilities: [] } },
    })),
  ]);
  const file = join(dataDir, "skill-staging", filename);
  execFileSync("/usr/bin/zip", ["-qr", file, "SKILL.md", "references", "scripts", "templates", "skill-harness.json"], { cwd: root });
  return { kind: "zip", file: filename, sha256: createHash("sha256").update(await readFile(file)).digest("hex") };
}

test("Messages executes a pinned skill, sibling import and template locally without E2B", onMac, async t => {
  let nextRun;
  let outcome;
  const home = await setup(t, async (messages, offered) => {
    assert.ok(offered.some(tool => tool.function.name === "run_code"));
    outcome = lastTool(messages);
    return outcome ? { content: outcome.summary ?? outcome.error } : toolCall("run_code", nextRun);
  }, {
    remoteFactory() { assert.fail("A local skill must not require the remote runtime."); },
  });
  async function install(source, replace) {
    nextRun = { language: "javascript", code: `const stage = await callTool("skills.stage", ${JSON.stringify({
      name: fixtureSkill, source, ...(replace ? { replace: { revision: replace } } : {}),
    })});
      const installed = await callTool("skills.install", {stageId: stage.stageId});
      finish({summary: installed.revision});` };
    const cursor = home.sent.length;
    const running = home.receive(`${replace ? "Replace" : "Install"} the ${fixtureSkill} skill package.`);
    const staged = await home.decide("Approve", cursor, new RegExp(source.file.replace(".", "\\.")));
    const stageIndex = home.sent.indexOf(staged);
    await home.decide("Approve", stageIndex + 1, /revision/);
    await running;
    assert.deepEqual(outcome.recentOperations, [
      { name: "skills.stage", outcome: "confirmed" }, { name: "skills.install", outcome: "confirmed" },
    ]);
    assert.match(outcome.summary, /^[a-f0-9]{64}$/u);
    return outcome.summary;
  }
  const initial = await install(await packageZip(home.dataDir, "first.zip", "Initial reference."));
  assert.equal((await loadSkill.run({ skill: fixtureSkill, resource: "references/note.md", revision: initial })).guidance,
    "Initial reference.");
  const replacement = await install(await packageZip(home.dataDir, "second.zip", "Updated reference."), initial);
  assert.notEqual(replacement, initial);
  assert.equal((await loadSkill.run({ skill: fixtureSkill, resource: "references/note.md", revision: replacement })).guidance,
    "Updated reference.");
  assert.equal((await loadSkill.run({ skill: fixtureSkill, resource: "templates/card.txt", revision: replacement })).guidance,
    "Checked {name}");
  nextRun = { language: "javascript", code: JSON.stringify({
    skill: fixtureSkill, revision: replacement, script: "scripts/demo.js", args: ["sample"],
  }) };
  const cursor = home.sent.length;
  const running = home.receive(`Run the ${fixtureSkill} skill script.`);
  await home.decide("Approve", cursor, /messages-package-fixture using no broker capabilities/);
  await running;
  assert.equal(home.sent.at(-1).text, "Checked sample");
  assert.deepEqual(outcome.recentOperations, [{ name: "skills.run_script", outcome: "confirmed" }]);
});

for (const [label, request, error] of [
  ["unconfigured", "Run some JavaScript in a remote sandbox.", /E2B key, template and build/],
  ["desktop", "Open Messages on this Mac.", /desktop and clipboard work requires the local backend/],
]) {
  test(`the ${label} remote request does not dispatch either runtime`, { timeout }, async t => {
    const attempted = [];
    let outcome;
    const home = await setup(t, async messages => {
      outcome = lastTool(messages);
      return outcome ? { content: outcome.error } : toolCall("run_code", {
        language: "javascript", backend: "remote", code: 'finish({summary: "Unexpected execution"});',
      });
    }, {
      local: { run() { attempted.push("local"); } },
      ...(label === "desktop" ? { remote: { apiKey: "fixture", templateId: "fixture", buildId: randomUUID() } } : {}),
      remoteFactory() { attempted.push("remote"); throw new Error("Provider execution is disabled in the fixture."); },
    });
    await home.receive(request);
    assert.match(outcome.error, error);
    assert.match(home.sent.at(-1).text, error);
    assert.deepEqual(attempted, []);
  });
}

test("Messages reports an unavailable skill revision before attempting execution", { timeout }, async t => {
  const attempted = [];
  const setupNeeded = /installed skill revision changed/u;
  const home = await setup(t, async (messages, offered) => {
    const outcome = lastTool(messages);
    if (outcome) return { content: outcome.error };
    assert.ok(offered.some(item => item.function.name === "run_code"));
    return toolCall("run_code", { language: "javascript", code: {
      skill: "fixture", revision: "a".repeat(64), script: "demo.js",
    } });
  }, {
    local: { run() { attempted.push("local"); } },
    remoteFactory() { attempted.push("remote"); },
  });
  await home.receive("Run the installed fixture skill script.");
  assert.match(home.sent.at(-1).text, setupNeeded);
  assert.deepEqual(attempted, []);
});

for (const [title, pastDeadline] of [
  ["a held Life write confirms only after a matching owner change", false],
  ["a held Life write reports pending and leaves another chat responsive", true],
]) test(title, onMac, async t => {
  const entered = Promise.withResolvers();
  const release = Promise.withResolvers();
  let outcome;
  const code = `const list = await callTool("life.list_queue", {});
    const {id, digest} = list.proposals[0];
    const value = await callTool("life.approve_queue_item", {id, digest});
    finish({summary: "Life write " + value.queue.status});`;
  const home = await setup(t, async (messages, offered) => {
    if (messages.some(message => message.role === "user" && message.content === "Good morning, separate chat.")) {
      assert.ok(!offered.some(tool => tool.function.name === "run_code"));
      return { content: "Good morning to you too." };
    }
    outcome = lastTool(messages);
    return outcome ? { content: outcome.summary ?? outcome.error } : toolCall("run_code", { language: "javascript", code });
  }, {
    async taskOwner(request, worker) {
      entered.resolve();
      await release.promise;
      return worker.serializeOwnerState(request);
    },
  });
  try {
    const proposed = { id: randomUUID(), name: "todo_add", args: { title: "Held fixture task" } };
    await writeFile(join(home.lifeRoot, "inbox", "queue.md"), formatLifeQueue([proposed]));
    const running = home.receive("Approve the waiting task in my Life inbox.");
    await home.decide("Approve", 0, /Held fixture task/);
    await entered.promise;
    if (pastDeadline) {
      await home.receive("Good morning, separate chat.", { chatId: 99 });
      assert.ok(home.sent.some(item => item.chatId === 99 && item.text === "Good morning to you too."));
    }
    assert.ok(!(await home.store.load()).state.todos?.length);
    assert.ok(!home.sent.some(item => item.text === "Life write confirmed"));
    if (!pastDeadline) release.resolve();
    await running;
    if (pastDeadline) {
      assert.match(outcome.error, /approved and is still pending/);
      assert.ok(!(await home.store.load()).state.todos?.length);
    } else {
      assert.equal(outcome.summary, "Life write confirmed");
      assert.deepEqual((await home.store.load()).state.todos.map(item => item.title), ["Held fixture task"]);
    }
    const receipts = createHarnessRunStore({ dataDir: home.dataDir });
    try {
      assert.equal(receipts.readReceipt({ actor, runId: outcome.runId }).outcome, pastDeadline ? "unknown" : "completed");
    } finally {
      receipts.close();
    }
  } finally {
    release.resolve();
  }
});
