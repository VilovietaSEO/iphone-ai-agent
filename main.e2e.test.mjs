import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { DatabaseSync } from "node:sqlite";
import { tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath, pathToFileURL } from "node:url";
import { test } from "node:test";
import { openMemoryDatabase } from "./memory/open-memory-database.mjs";
import { defaultOpenRouterModel } from "./providers/provider-descriptors.mjs";

const main = fileURLToPath(new URL("./main.mjs", import.meta.url));
const owner = "+12025550142";
const other = "+12025550143";
const zone = "America/Denver";
const vault = "fixture-private-vault";
const statePath = "executive-text/worker-state-v1";
const contextPath = "executive-text/owner-context-v1";
const modelKey = "fixture-openrouter-key";
const fallbackKey = "fixture-fallback-key";
const scraperKey = "fixture-mcp-key";
const privateMarker = "fixture-private-payload";
const invalidCloud = { EA_GITHUB_OWNER: privateMarker + " owner", EA_VERCEL_SCOPE: privateMarker + " scope" };
const fixtureCloud = { EA_GITHUB_OWNER: "fixture-owner", EA_VERCEL_SCOPE: "fixture-team" };
const cloudSlug = "fixture-held-site";
const limitMs = 6_000;
const row = (id, text, overrides) => JSON.stringify({
  id, chat_id: 90_014_762, sender: owner, text, is_from_me: false, is_group: false, ...overrides,
});

const fixtureModule = `
import { appendFileSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
export const config = JSON.parse(readFileSync(join(homedir(), "script.json"), "utf8"));
const eventsPath = join(homedir(), "events.jsonl");
const memoryPath = join(homedir(), "memory.json");
export const events = () => readFileSync(eventsPath, "utf8").trim().split("\\n").filter(Boolean).map(JSON.parse);
export const record = (event, fields) =>
  appendFileSync(eventsPath, JSON.stringify({ event, run: config.run, ...fields }) + "\\n");
export async function waitForEvent(event, predicate = () => true) {
  const signal = AbortSignal.timeout(4_000);
  while (!events().some(item => item.run === config.run && item.event === event && predicate(item))) {
    await delay(10, undefined, { signal });
  }
}
export const memory = () => JSON.parse(readFileSync(memoryPath, "utf8"));
export function persist(value) {
  writeFileSync(memoryPath + ".pending", JSON.stringify(value));
  renameSync(memoryPath + ".pending", memoryPath);
}
`;

const messagesProgram = `#!/usr/bin/env node
import { setTimeout as delay } from "node:timers/promises";
import { config, events, memory, record, waitForEvent } from "./fixture.mjs";
const [command, ...args] = process.argv.slice(2);
if (command === "watch") {
  process.on("SIGTERM", () => {
    if (config.refuseWatchSigterm) record("watch-refused-sigterm", { pid: process.pid });
    else process.exit(0);
  });
  process.on("exit", () => record("watch-closed", { pid: process.pid }));
  record("watch", { args, pid: process.pid });
  for (const frame of config.frames) {
    if (typeof frame === "string") {
      process.stdout.write(frame + "\\n");
    } else {
      while (events().filter(item => item.run === config.run && item.event === "send").length < frame.afterSends) {
        await delay(10);
      }
    }
  }
  if (config.watchExit) process.exitCode = 0;
  else setInterval(() => {}, 1_000);
} else if (command === "group") {
  const chat = args[args.indexOf("--chat-id") + 1];
  record("verify", { chat });
  if (config.holdVerificationUntilSend === chat) await waitForEvent("send");
  const response = config.chats?.[chat] ?? { service: "iMessage", is_group: false };
  if (response === "outage") {
    record("verification-outage", { chat });
    process.stderr.write(${JSON.stringify(privateMarker)});
    process.exitCode = 1;
  } else {
    process.stdout.write(JSON.stringify(response));
  }
} else if (command === "history" && config.nativeEffect) {
  const effectSent = events().some(item => item.run === config.run && item.event === "native-dispatch");
  const limit = args[args.indexOf("--limit") + 1];
  if (limit === "1" && !effectSent) process.stdout.write(config.frames[0]);
  else if (limit === "12" && effectSent) process.stdout.write(JSON.stringify({
    ...JSON.parse(config.frames[0]), id: 12, is_from_me: true, text: config.nativeEffect.text,
  }));
  else record("unexpected-history", { limit, effectSent });
} else if (command === "send") {
  const { cursor, history } = memory().state;
  if (config.holdSend) {
    process.on("SIGTERM", () => process.exit(1));
    process.on("exit", () => record("send-closed", { pid: process.pid }));
    record("held-send", { pid: process.pid });
  }
  record("send", { args, cursor, historyReply: history.at(-1)?.assistant, pid: process.pid });
  if (config.holdSend) await delay(4_000);
  process.stdout.write(JSON.stringify({ status: "sent" }));
} else {
  record("unexpected-binary-command", { command });
  process.exitCode = 1;
}
`;

const cloudProgram = `
import assert from "node:assert/strict";
import { memory, record } from "./fixture.mjs";
const [provider, ...args] = process.argv.slice(2);
function holdMutation(refuseSigterm) {
  process.on("SIGTERM", () => {
    record("cloud-sigterm", { pid: process.pid });
    if (!refuseSigterm) process.exit(1);
  });
  record("cloud-mutation", { pid: process.pid, cursor: memory().state.cursor });
  setInterval(() => {}, 1_000);
}
if (provider === "github-pages" && args.join(" ") === "api user --jq .login") {
  console.log("fixture-owner");
} else if (provider === "github-pages" && args.join(" ") === "api repos/fixture-owner/${cloudSlug} --jq .full_name") {
  console.error("HTTP 404");
  process.exitCode = 1;
} else if (provider === "github-pages" && args[0] === "repo" && args[1] === "create") {
  assert.equal(args[2], "fixture-owner/${cloudSlug}");
  holdMutation(false);
} else if (provider === "vercel" && args.join(" ") === "verified-team fixture-team") {
  console.log(JSON.stringify({ plan: "hobby" }));
} else if (provider === "vercel" && args.join(" ") === "projects fixture-team ${cloudSlug}") {
  console.log(JSON.stringify({ projects: [] }));
} else if (provider === "vercel" && args[0] === "publish-static") {
  assert.equal(args.length, 4);
  assert.deepEqual(args.slice(1, 3), ["fixture-team", "${cloudSlug}"]);
  holdMutation(true);
} else {
  record("unexpected-cloud-command", { provider, args });
  process.exitCode = 2;
}
`;

async function stageCloudFixture(home, cloudRoot, provider) {
  const staging = join(cloudRoot, provider + "-" + cloudSlug);
  const launcher = join(home, "Library/Application Support/iPhone-AI-Agent");
  await Promise.all([mkdir(staging, { recursive: true }), mkdir(launcher, { recursive: true })]);
  const fixture = join(home, "cloud-fixture.mjs");
  const draft = {
    provider, slug: cloudSlug, title: "Fixture site", description: "Synthetic source requirements.",
    sourceProperty: { label: "Fixture", url: "https://fixture.example/" }, noncommercial: true,
    sections: ["One", "Two"].map(heading => ({ heading, body: "Synthetic copy.", source: "https://fixture.example/" })),
  };
  await Promise.all([
    writeFile(join(staging, "draft.json"), JSON.stringify(draft)),
    writeFile(fixture, cloudProgram),
    writeFile(join(launcher, "env_credentials.py"), `
import os
import sys

flags = sys.argv[1:7]
command = sys.argv[7:]
if flags == ["run", "--profile", "AA_CLOUD", "--key", "GH_TOKEN", "--"]:
    assert command[0] == "/opt/homebrew/bin/gh"
    provider, args = "github-pages", command[1:]
elif flags == ["run", "--profile", "AA_CLOUD", "--key", "VERCEL_TOKEN", "--"]:
    assert command[0] == "/opt/homebrew/bin/node"
    assert os.path.basename(command[1]) == "vercel-cli.mjs"
    provider, args = "vercel", command[2:]
else:
    raise RuntimeError("Unexpected synthetic invocation")
os.execv(${JSON.stringify(process.execPath)}, [${JSON.stringify(process.execPath)}, ${JSON.stringify(fixture)}, provider, *args])
`),
  ]);
  return join(staging, "publish-receipt.json");
}

const fetchShim = `
import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";
import { config, events, memory, persist, record, waitForEvent } from "./fixture.mjs";

function reject(reason) {
  record("unexpected-request", { reason });
  throw new Error("Unknown fixture request.");
}
globalThis.fetch = async (url, init) => {
  record("request");
  if (init?.method === undefined && url === "https://api.venice.ai/api/v1/models" && config.catalog) {
    record("model-catalog");
    return Response.json({ data: config.catalog });
  }
  if (init?.method === undefined && url === "https://openrouter.ai/api/v1/models?output_modalities=all" && config.durableFixture) {
    return Response.json({ data: [] });
  }
  if (init?.method !== "POST") return reject("method");
  let body;
  try { body = JSON.parse(init.body); } catch { return reject("body"); }
  if (url === "https://mcpscraper.dev/mcp" && init.headers["x-api-key"] === ${JSON.stringify(scraperKey)}) {
    const result = value => Response.json({ jsonrpc: "2.0", id: body.id, result: value });
    const payload = value => result({ structuredContent: value });
    const unavailable = () => Response.json({
      jsonrpc: "2.0", id: body.id, error: { code: -32603, message: ${JSON.stringify(privateMarker)} },
    });
    const tools = ["memory_get", "memory_put"];
    if (body.method === "tools/list") return result({ tools: tools.map(name => ({ name })) });
    if (body.method === "server/discover") return result({ instructions: "Synthetic MCP server." });
    if (body.method !== "tools/call") return reject("MCP method");
    const { name, arguments: args } = body.params;
    if (args.vault !== ${JSON.stringify(vault)}) return reject("vault");
    if (name === "memory_get" && args.path === ${JSON.stringify(contextPath)}) {
      return payload({ ok: true, note: { path: args.path, content: "Synthetic owner context." } });
    }
    if (config.autonomyFixture) {
      const standingPaths = ["soul", "user", "preferences", "tools", "memory", "agents", "heartbeat", "picture"]
        .map(note => "executive-text/standing/" + note);
      if (name === "memory_get" && standingPaths.includes(args.path)) {
        return payload({ ok: false, error: "note not found" });
      }
      if (name === "memory_put" && args.path === "executive-text/task-list") {
        record("task-list-write");
        return payload({ ok: true, note: { path: args.path, revision: 1 } });
      }
    }
    if (args.path !== ${JSON.stringify(statePath)}) return reject("note path");
    const entry = memory();
    if (name === "memory_get") {
      record("load", { revision: entry?.revision });
      if (config.lookupFailure) return unavailable();
      if (!entry) return payload({ ok: false, error: "note not found" });
      const state = config.invalidState ? ${JSON.stringify(privateMarker)} : JSON.stringify(
        config.mismatchedReadback ? { ...entry.state, cursor: 9 } : entry.state,
      );
      return payload({ ok: true, note: { path: args.path, revision: entry.revision, content: state } });
    }
    if (name !== "memory_put") return reject("MCP tool");
    const next = JSON.parse(args.content);
    const revision = entry?.revision;
    if (revision !== args.baseRevision) return reject("base revision");
    if (config.writeFailure) {
      record("write-rejected", { cursor: next.cursor });
      return unavailable();
    }
    if (config.rejectCursor === next.cursor) {
      record("write-rejected", { cursor: next.cursor });
      return payload({ ok: false, conflict: true });
    }
    const nextRevision = (revision ?? 0) + 1;
    persist({ state: next, revision: nextRevision });
    record("save", { cursor: next.cursor, historyReply: next.history.at(-1)?.assistant });
    return payload({ ok: true, note: { path: args.path, revision: nextRevision } });
  }
  if (url === (config.completionAddress ?? "https://openrouter.ai/api/v1/chat/completions") &&
      init.headers.authorization === "Bearer " + (config.expectedModelKey ?? ${JSON.stringify(modelKey)})) {
    if (config.readinessCall) {
      const tool = body.tools?.[0];
      const parameters = tool?.function?.parameters;
      if (body.tools?.length !== 1 || tool.type !== "function" || tool.function.name !== "report_ready" ||
          parameters?.type !== "object" || parameters.additionalProperties !== false ||
          Object.keys(parameters.properties ?? { missing: true }).length !== 0) return reject("readiness schema");
      record("readiness", { model: body.model, url });
      return Response.json({ choices: [{ finish_reason: "tool_calls", message: { tool_calls: [config.readinessCall] } }] });
    }
    if (body.tools?.length === 1 && body.tools[0]?.function?.name === "choose_check_in") {
      const status = JSON.parse(body.messages.at(-1).content);
      if (status.phase !== "opening" || typeof status.request !== "string") return reject("check-in input");
      return Response.json({ choices: [{ finish_reason: "tool_calls", message: { tool_calls: [
        { id: "fixture-check-in", type: "function", function: { name: "choose_check_in", arguments: '{"text":null}' } },
      ] } }] });
    }
    if (config.nativeEffect) {
      const names = body.tools?.map(tool => tool.function?.name) ?? [];
      const available = names.includes("finish_with_message_effect");
      if (available !== config.expectNativeEffect) return reject("unexpected effect tool availability");
      if (!available) {
        return Response.json({ choices: [{ finish_reason: "stop", message: { content: config.nativeEffect.text } }] });
      }
      record("model-effect");
      return Response.json({ choices: [{ finish_reason: "tool_calls", message: { tool_calls: [
        { id: "fixture-native-effect", type: "function", function: {
          name: "finish_with_message_effect", arguments: JSON.stringify(config.nativeEffect),
        } },
      ] } }] });
    }
    if (config.durableFixture) {
      const tools = body.tools?.map(tool => tool.function?.name) ?? [];
      const call = (name, args, id = name) => Response.json({ choices: [{ finish_reason: "tool_calls", message: { tool_calls: [
        { id, type: "function", function: { name, arguments: JSON.stringify(args) } },
      ] } }] });
      if (tools.includes("save_checkpoint")) {
        return Response.json({ choices: [{ finish_reason: "stop", message: { content: "" } }] });
      }
      if (tools.includes("save_facts")) {
        const { exchanges } = JSON.parse(body.messages.at(-1).content);
        const first = exchanges.find(exchange => exchange.user === config.durableFixture.quote);
        if (!first && config.durableFixture.afterRestart) return call("save_facts", { facts: [] });
        if (!first || first.seq !== 1 || "assistant" in first || "tools" in first) return reject("durable evidence");
        record("durable-distill");
        return call("save_facts", { facts: [{ fact: config.durableFixture.fact, kind: "decision",
          quote: first.user, firstTurn: first.seq, lastTurn: first.seq }] });
      }
      const result = body.messages.find(message => message.role === "tool" && message.tool_call_id === "fixture-recall");
      if (result) {
        const { matches } = JSON.parse(result.content);
        if (matches?.[0]?.fact !== config.durableFixture.fact || matches[0].firstTurn !== 1 ||
            Object.hasOwn(matches[0], "quote")) return reject("durable recall result");
        record("durable-recall", { sourceTurn: matches[0].firstTurn });
        return Response.json({ choices: [{ finish_reason: "stop", message: { content: "The Atlas annual plan." } }] });
      }
      if (body.messages.some(message => message.role === "user" && message.content === config.durableFixture.recallTurn)) {
        if (!tools.includes("memory_recall")) return reject("durable recall tool");
        return call("memory_recall", { query: "Atlas annual" }, "fixture-recall");
      }
    }
    if (config.previewRundown) {
      const name = "report_scheduled_result";
      if (!body.tools?.some(tool => tool.function?.name === name) ||
          !body.messages?.some(item => item.content?.includes("Alex's morning rundown."))) return reject("preview input");
      record("scheduled-model");
      return Response.json({ choices: [{ finish_reason: "tool_calls", message: { tool_calls: [
        { id: "fixture-preview", type: "function", function: { name, arguments: '{"disposition":"quiet"}' } },
      ] } }] });
    }
    const turn = body.messages.findLast(item => item.role === "user" && config.turns.includes(item.content));
    if (!turn) return reject("model input");
    record("model", { text: turn.content });
    if (config.holdModelUntilVerification) {
      await waitForEvent("verify", item => item.chat === config.holdModelUntilVerification);
    }
    if (config.holdModelUntilWatchCloses) await waitForEvent("watch-closed");
    if (config.holdModelUntilAbort) {
      try {
        await delay(4_000, undefined, { signal: init.signal });
      } catch (error) {
        if (init.signal.aborted) record("model-abort");
        throw error;
      }
    }
    return Response.json({ choices: [{ finish_reason: "stop", message: { content: "Fixture answer." } }] });
  }
  return reject("URL");
};
process.on("exit", code => {
  const publication = config.observeCloudChild && events().find(item => item.run === config.run && item.event === "cloud-mutation");
  let cloudAlive;
  if (publication) {
    try { process.kill(publication.pid, 0); cloudAlive = true; }
    catch (error) { assert.equal(error.code, "ESRCH"); cloudAlive = false; }
  }
  record("cli-exit", { code, cloudAlive });
});
`;

async function setup(t, { cursor = null, settledOwnerRows, directAfter = 0, hasState = true, tasks = [], autonomy, cloudProvider } = {}) {
  const home = await mkdtemp(join(tmpdir(), "aa-assistant-e2e-"));
  const eventsPath = join(home, "events.jsonl");
  const memoryPath = join(home, "memory.json");
  const binary = join(home, "imsg");
  const shim = join(home, "fetch-shim.mjs");
  const testEntry = join(home, "deadline-entry.mjs");
  const cloudRoot = cloudProvider ? join(home, "cloud-drafts") : undefined;
  const children = new Set();
  const observations = async () => (await readFile(eventsPath, "utf8")).trim().split("\n").filter(Boolean).map(JSON.parse);

  t.after(async () => {
    try {
      await Promise.all([...children].map(async ({ child, closed }) => {
        child.kill("SIGKILL");
        await closed;
      }));
      const events = await observations().catch(() => []);
      const closed = new Set(events.filter(item => ["watch-closed", "send-closed"].includes(item.event)).map(item => item.pid));
      for (const { pid } of events.filter(item => ["watch", "held-send"].includes(item.event) && !closed.has(item.pid))) {
        try { process.kill(pid, "SIGKILL"); } catch (error) { if (error.code !== "ESRCH") throw error; }
      }
      const reapedCloudRuns = new Set(events.filter(item => item.event === "cli-exit" && item.cloudAlive === false).map(item => item.run));
      for (const { pid } of events.filter(item => item.event === "cloud-mutation" && !reapedCloudRuns.has(item.run))) {
        try {
          process.kill(pid, "SIGKILL");
          const deadline = Date.now() + 2_000;
          while (Date.now() < deadline) {
            await delay(10);
            process.kill(pid, 0);
          }
          assert.fail("Fixture publication child survived cleanup.");
        } catch (error) {
          if (error.code !== "ESRCH") throw error;
        }
      }
    } finally {
      await rm(home, { recursive: true, force: true });
    }
  });

  const cloudReceipt = cloudProvider && await stageCloudFixture(home, cloudRoot, cloudProvider);
  await Promise.all([
    writeFile(eventsPath, ""),
    writeFile(memoryPath, JSON.stringify(hasState ? {
      revision: 1, state: { version: 1, owner, zone, cursor, settledOwnerRows, tasks, history: [], autonomy },
    } : null)),
    writeFile(join(home, "fixture.mjs"), fixtureModule),
    writeFile(binary, messagesProgram, { mode: 0o700 }),
    writeFile(shim, fetchShim),
    writeFile(testEntry, [
      `import { main } from ${JSON.stringify(pathToFileURL(main).href)};`,
      'import { config } from "./fixture.mjs";',
      `await main({ shutdownTimeoutMs: config.shutdownTimeoutMs, cloudRoot: ${JSON.stringify(cloudRoot)} });`,
    ].join("\n")),
  ]);

  let run = 0;
  return {
    cloudReceipt,
    home,
    dataDir: join(home, "data"),
    async start({ mode = "run", env = {}, frames = [], turns = [], ...behavior } = {}) {
      const sequence = ++run;
      await writeFile(join(home, "script.json"), JSON.stringify({ run: sequence, frames, turns, observeCloudChild: Boolean(cloudProvider), ...behavior }));
      const entry = behavior.shutdownTimeoutMs === undefined && !cloudProvider ? main : testEntry;
      const child = spawn(process.execPath, ["--import", shim, entry, mode], {
        env: {
          HOME: home, PATH: [dirname(process.execPath), "/usr/bin", "/bin"].join(delimiter),
          EA_DATA_DIR: join(home, "data"), IMSG_BIN: binary, EA_OWNER_NUMBER: owner,
          MCP_SCRAPER_API_KEY: scraperKey, IMESSAGE_OPENROUTER_KEY: modelKey, EA_STATE_VAULT: vault, EA_MEMORY: "scraper",
          EA_TIME_ZONE: zone, EA_DIRECT_AFTER_ROWID: String(directAfter),
          EA_AUTONOMY: "0", EA_JUDGE: "0", EA_TAPBACK: "0", EA_TRANSCRIPT: "0", EA_THORBIT: "0",
          ...env,
        },
        stdio: ["ignore", "pipe", "pipe"],
      });
      let stderr = "";
      let stdout = "";
      child.stdout.setEncoding("utf8").on("data", chunk => { stdout += chunk; });
      child.stderr.setEncoding("utf8").on("data", chunk => { stderr += chunk; });
      let spawnError;
      child.once("error", error => { spawnError = error; });
      const closed = new Promise(resolve => child.once("close", (code, signal) => resolve({ code, signal })));
      const running = { child, closed };
      children.add(running);
      const deadline = setTimeout(() => child.kill("SIGKILL"), limitMs);
      void closed.then(() => { clearTimeout(deadline); children.delete(running); });

      const events = async () => (await observations()).filter(item => item.run === sequence);
      return {
        async until(predicate) {
          const deadline = Date.now() + limitMs;
          while (Date.now() < deadline) {
            const seen = await events();
            if (predicate(seen)) return;
            if (child.exitCode !== null || child.signalCode !== null || spawnError) break;
            await delay(10);
          }
          assert.fail(`Missing fixture event. CLI diagnostics: ${stderr}`);
        },
        async finish({ stop = false, code = 0, watchExpected = mode === "run" } = {}) {
          if (stop) assert.ok(child.kill("SIGTERM"));
          assert.deepEqual(await closed, { code, signal: null }, stderr);
          assert.ifError(spawnError);
          const seen = await events();
          assert.ok(!seen.some(item => item.event.startsWith("unexpected-")), JSON.stringify(seen));
          const watch = seen.find(item => item.event === "watch");
          const watchClosed = seen.findIndex(item => item.event === "watch-closed" && item.pid === watch?.pid);
          const cliExit = seen.findIndex(item => item.event === "cli-exit" && item.code === code);
          assert.ok(cliExit >= 0, JSON.stringify(seen));
          if (watchExpected) {
            if (behavior.refuseWatchSigterm) {
              const refused = seen.findIndex(item => item.event === "watch-refused-sigterm" && item.pid === watch?.pid);
              assert.ok(refused >= 0 && cliExit > refused, JSON.stringify(seen));
            } else {
              assert.ok(watchClosed >= 0 && cliExit > watchClosed, JSON.stringify(seen));
            }
            assert.throws(() => process.kill(watch.pid, 0), { code: "ESRCH" });
          } else {
            assert.equal(watch, undefined);
          }
          for (const value of [owner, other, vault, modelKey, fallbackKey, scraperKey, privateMarker, "90014762"]) {
            assert.ok(!stderr.includes(value), "CLI diagnostics exposed fixture data");
          }
          return { seen, stderr, stdout };
        },
      };
    },
    async memory() { return JSON.parse(await readFile(memoryPath, "utf8"))?.state; },
  };
}

const tagged = (seen, event) => seen.filter(item => item.event === event);
const sent = seen => tagged(seen, "send").length > 0;

test("the CLI matches assistant-selected effects to native platform support", async t => {
  for (const effect of ["confetti", "loud"]) {
    await t.test(effect, async t => {
      const chatId = 90_014_762;
      const text = "We got the permit!";
      const nativeEffect = { effect, text };
      const fixture = await setup(t, { cursor: 10, autonomy: { settings: { messageEffects: true } } });
      const directory = join(fixture.home, "Library", "Messages");
      await mkdir(directory, { recursive: true });
      const database = join(directory, "chat.db");
      const db = new DatabaseSync(database);
      try {
        db.exec(`
          CREATE TABLE message (is_from_me INTEGER, is_delivered INTEGER, expressive_send_style_id TEXT);
          CREATE TABLE chat (service_name TEXT);
          CREATE TABLE chat_message_join (message_id INTEGER, chat_id INTEGER);
          INSERT INTO message (ROWID, is_from_me) VALUES (11, 0);
          INSERT INTO chat (ROWID, service_name) VALUES (${chatId}, 'iMessage');
        `);
      } finally {
        db.close();
      }
      const helper = join(fixture.home, "native-helper.mjs");
      const style = effect === "confetti"
        ? "com.apple.messages.effect.CKConfettiEffect" : "com.apple.MobileSMS.expressivesend.loud";
      await writeFile(helper, `#!${process.execPath}
import assert from "node:assert/strict";
import { appendFileSync, readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
const raw = readFileSync(0, "utf8");
if (!raw) {
  console.log("blocked_before_send invalid_request");
  process.exit(2);
}
assert.deepEqual(JSON.parse(raw), ${JSON.stringify({ recipient: owner, effect, text })});
const db = new DatabaseSync(${JSON.stringify(database)});
db.prepare("INSERT INTO message VALUES (1, 1, ?)").run(${JSON.stringify(style)});
db.prepare("INSERT INTO chat_message_join VALUES (12, ?)").run(${chatId});
db.close();
appendFileSync(${JSON.stringify(join(fixture.home, "events.jsonl"))}, JSON.stringify({ run: 1, event: "native-dispatch" }) + "\\n");
`, { mode: 0o700 });
      const expectNativeEffect = process.platform === "darwin";
      const run = await fixture.start({
        frames: [row(11, "The permit finally came through!")],
        env: { EA_MESSAGE_EFFECT_HELPER: helper },
        nativeEffect,
        expectNativeEffect,
      });
      await run.until(seen => tagged(seen, "save").some(event => expectNativeEffect
        ? event.historyReply?.includes("accepted the " + effect + " effect")
        : event.historyReply === text));
      const { seen } = await run.finish({ stop: true });
      assert.equal(tagged(seen, "model-effect").length, expectNativeEffect ? 1 : 0);
      assert.equal(tagged(seen, "native-dispatch").length, expectNativeEffect ? 1 : 0);
      assert.deepEqual(tagged(seen, "send").map(item => item.args.find(arg => arg.startsWith("--text="))),
        expectNativeEffect ? [] : ["--text=" + text]);
    });
  }
});

test("malformed watcher frames do not admit rows or prevent a later direct reply", async t => {
  const fixture = await setup(t, { directAfter: 100 });
  const text = "Tell me the fixture answer.";
  const run = await fixture.start({
    frames: [
      "[invalid-" + privateMarker, "null", "[]", '{"id":9000}', row(9001, privateMarker, { is_group: "false" }),
      row(9002, privateMarker, { chat_id: Number.MAX_SAFE_INTEGER + 1 }),
      JSON.stringify({ type: "status", id: 9003 }), row(100, privateMarker),
      row(102, privateMarker, { sender: other }),
      row(103, privateMarker, { is_group: true }), row(104, privateMarker, { is_from_me: true }),
      row(105, "/ea " + text, { type: "message" }),
    ],
    turns: [text],
  });
  await run.until(sent);
  const { seen, stderr } = await run.finish({ stop: true });
  assert.equal(stderr.match(/skipped a malformed frame/g)?.length, 1);
  assert.deepEqual(tagged(seen, "save").map(item => item.cursor), [99, 105, 105]);
  assert.deepEqual(tagged(seen, "model").map(item => item.text), [text]);
  assert.equal(tagged(seen, "verify").length, 1);
  const [send] = tagged(seen, "send");
  assert.equal(tagged(seen, "send").length, 1);
  assert.equal(send.cursor, 105);
  assert.match(send.historyReply, /Messages receipt pending/);
  assert.deepEqual(seen.filter(item => item.event === "save" || item.event === "send")
    .map(item => item.event), ["save", "save", "send", "save"]);
  assert.ok(send.args.includes("--text=Fixture answer."));
  assert.ok(send.args.includes("--no-sms-fallback"));
  assert.equal((await fixture.memory()).cursor, 105);
  assert.equal((await fixture.memory()).history.at(-1).assistant, "Fixture answer.");
});

test("CLI restart replays only unfinished owner work", async t => {
  const fixture = await setup(t, { cursor: 200, settledOwnerRows: [201] });
  const alreadySettled = row(201, "Previously settled above the cursor.");
  const text = "Reply before restart.";
  const unfinished = "Finish this after restart.";
  const first = await fixture.start({
    frames: [alreadySettled, row(202, text), { afterSends: 1 }, row(203, unfinished)],
    turns: [text, unfinished],
    rejectCursor: 203,
  });
  const failure = await first.finish({ code: 1 });
  assert.match(failure.stderr, /worker settlement failed/);
  assert.deepEqual(tagged(failure.seen, "model").map(item => item.text), [text, unfinished]);
  assert.deepEqual(tagged(failure.seen, "send").map(item => item.cursor), [202]);
  assert.deepEqual(tagged(failure.seen, "write-rejected").map(item => item.cursor), [203]);
  assert.equal((await fixture.memory()).cursor, 202);

  const second = await fixture.start({
    frames: [alreadySettled, row(202, text), row(203, unfinished)],
    turns: [unfinished],
  });
  await second.until(sent);
  const { seen } = await second.finish({ stop: true });
  assert.deepEqual(tagged(seen, "watch")[0].args, ["--json", "--since-rowid", "202"]);
  assert.deepEqual(tagged(seen, "model").map(item => item.text), [unfinished]);
  assert.deepEqual(tagged(seen, "send").map(item => item.cursor), [203]);
  assert.deepEqual((await fixture.memory()).history.map(item => item.user), [text, unfinished]);
});

test("chat verification unavailability leaves its row eligible for replay", async t => {
  const fixture = await setup(t, { cursor: 299 });
  const text = "Recover this owner turn.";
  const blocked = row(302, text);
  const later = row(303, privateMarker, { chat_id: 12 });
  for (const badChat of ["outage", { service: privateMarker, is_group: "false" }]) {
    const failing = await fixture.start({ frames: [blocked, later], chats: { 90014762: badChat } });
    const { seen, stderr } = await failing.finish({ code: 1 });
    assert.match(stderr, /chat verification unavailable/);
    assert.deepEqual(tagged(seen, "verify").map(item => item.chat), ["90014762"]);
    assert.ok(!sent(seen));
    assert.equal(tagged(seen, "model").length, 0);
    assert.equal((await fixture.memory()).cursor, 299);
  }

  const recovered = await fixture.start({
    frames: [row(300, privateMarker, { chat_id: 12 }), row(301, privateMarker, { chat_id: 13 }), blocked],
    chats: { 12: { service: "iMessage", is_group: true }, 13: { service: "SMS", is_group: false } },
    turns: [text],
  });
  await recovered.until(sent);
  const { seen } = await recovered.finish({ stop: true });
  assert.deepEqual(tagged(seen, "verify").map(item => item.chat), ["12", "13", "90014762"]);
  assert.deepEqual(tagged(seen, "model").map(item => item.text), [text]);
  assert.deepEqual(tagged(seen, "send").map(item => item.cursor), [302]);
});

test("watcher failure and idle SIGTERM settle differently", async t => {
  const fixture = await setup(t, { cursor: 400 });
  const failed = await fixture.start({ frames: ["[invalid-" + privateMarker], watchExit: true });
  const failure = await failed.finish({ code: 1 });
  assert.match(failure.stderr, /watcher stopped unexpectedly/);
  assert.equal((await fixture.memory()).cursor, 400);

  const idle = await fixture.start();
  await idle.until(seen => tagged(seen, "watch").length && tagged(seen, "load").length >= 3);
  const shutdown = await idle.finish({ stop: true });
  assert.match(shutdown.stderr, /watcher stopped on request/);
  assert.ok(!sent(shutdown.seen));
  assert.equal((await fixture.memory()).cursor, 400);
});

test("a watcher refusing SIGTERM is reaped before the bounded CLI exit", async t => {
  const fixture = await setup(t, { cursor: 400 });
  const running = await fixture.start({ refuseWatchSigterm: true, shutdownTimeoutMs: 150 });
  await running.until(seen => tagged(seen, "watch").length === 1);
  const stopped = await running.finish({ stop: true, code: 1 });
  assert.match(stopped.stderr, /shutdown timed out.*remains unresolved/);
  assert.doesNotMatch(stopped.stderr, /subprocess cleanup could not be confirmed/);
  assert.equal(tagged(stopped.seen, "send").length, 0);
  assert.equal((await fixture.memory()).cursor, 400);
});

test("SIGTERM closes intake and drains an admitted owner turn before exiting", async t => {
  const fixture = await setup(t, { cursor: 500 });
  const prior = "Complete this while stopping.";
  const queued = "Wait for the restarted watcher.";
  const first = row(501, prior);
  const second = row(502, queued, { chat_id: 12 });
  const running = await fixture.start({
    frames: [first, { afterSends: 1 }, second], turns: [prior], holdModelUntilWatchCloses: true,
  });
  await running.until(seen => tagged(seen, "model").length === 1);
  const drained = await running.finish({ stop: true });
  assert.match(drained.stderr, /watcher stopped on request/);
  assert.ok(!drained.stderr.includes(prior) && !drained.stderr.includes(queued));
  assert.deepEqual(tagged(drained.seen, "verify").map(item => item.chat), ["90014762"]);
  assert.deepEqual(drained.seen.filter(item => ["model", "watch-closed", "send", "cli-exit"].includes(item.event))
    .map(item => item.event), ["model", "watch-closed", "send", "cli-exit"]);
  assert.equal((await fixture.memory()).cursor, 501);
  assert.equal((await fixture.memory()).history.at(-1).assistant, "Fixture answer.");

  const replay = await fixture.start({ frames: [first, second], turns: [queued] });
  await replay.until(sent);
  const restarted = await replay.finish({ stop: true });
  assert.deepEqual(tagged(restarted.seen, "model").map(item => item.text), [queued]);
  assert.deepEqual(tagged(restarted.seen, "send").map(item => item.cursor), [502]);
});

test("shutdown timeout cancels an uncommitted model turn and restart replays it", async t => {
  const fixture = await setup(t, { cursor: 600 });
  const text = "Replay this interrupted turn.";
  const frame = row(601, text);
  const running = await fixture.start({
    frames: [frame], turns: [text], holdModelUntilAbort: true, shutdownTimeoutMs: 150,
  });
  await running.until(seen => tagged(seen, "model").length === 1);
  const stopped = await running.finish({ stop: true, code: 1 });
  assert.match(stopped.stderr, /shutdown timed out.*remains unresolved/);
  assert.ok(!stopped.stderr.includes(text));
  assert.deepEqual(stopped.seen.filter(item => ["watch-closed", "model-abort", "cli-exit"].includes(item.event))
    .map(item => item.event), ["watch-closed", "model-abort", "cli-exit"]);
  assert.equal(tagged(stopped.seen, "save").length, 0);
  assert.equal(tagged(stopped.seen, "send").length, 0);
  assert.equal((await fixture.memory()).cursor, 600);

  const replay = await fixture.start({ frames: [frame], turns: [text] });
  await replay.until(sent);
  const restarted = await replay.finish({ stop: true });
  assert.deepEqual(tagged(restarted.seen, "send").map(item => item.cursor), [601]);
});

test("shutdown timeout closes a send with unknown acceptance and restart does not resend it", async t => {
  const fixture = await setup(t, { cursor: 700 });
  const text = "Make this delivery attempt uncertain.";
  const next = "Reply only to the new turn.";
  const frame = row(701, text);
  const running = await fixture.start({ frames: [frame], turns: [text], holdSend: true, shutdownTimeoutMs: 150 });
  await running.until(sent);
  const stopped = await running.finish({ stop: true, code: 1 });
  assert.match(stopped.stderr, /shutdown timed out.*remains unresolved/);
  assert.ok(!stopped.stderr.includes(text));
  assert.deepEqual(stopped.seen.filter(item => ["send", "watch-closed", "send-closed", "cli-exit"].includes(item.event))
    .map(item => item.event), ["send", "watch-closed", "send-closed", "cli-exit"]);
  assert.throws(() => process.kill(tagged(stopped.seen, "send")[0].pid, 0), { code: "ESRCH" });
  assert.equal((await fixture.memory()).cursor, 701);
  assert.match((await fixture.memory()).history.at(-1).assistant, /pending.*unknown/);

  const replay = await fixture.start({ frames: [frame, row(702, next)], turns: [next] });
  await replay.until(sent);
  const restarted = await replay.finish({ stop: true });
  assert.deepEqual(tagged(restarted.seen, "model").map(item => item.text), [next]);
  assert.deepEqual(tagged(restarted.seen, "send").map(item => item.cursor), [702]);
});

for (const [provider, label] of [["github-pages", "GitHub Pages"], ["vercel", "Vercel"]]) {
  test(`hard shutdown reaps a held ${label} publication and restart skips the settled command`, async t => {
    const fixture = await setup(t, { cursor: 10, cloudProvider: provider });
    const publication = row(11, `Publish ${label} ${cloudSlug}`);
    const next = "Reply only to the new turn.";
    const running = await fixture.start({ frames: [publication], env: fixtureCloud, shutdownTimeoutMs: 250 });
    await running.until(seen => tagged(seen, "cloud-mutation").length === 1);
    const stopped = await running.finish({ stop: true, code: 1 });
    assert.match(stopped.stderr, /shutdown timed out.*remains unresolved/);
    assert.doesNotMatch(stopped.stderr, /subprocess cleanup could not be confirmed/);
    const [held] = tagged(stopped.seen, "cloud-mutation");
    const [terminated] = tagged(stopped.seen, "cloud-sigterm");
    const [exit] = tagged(stopped.seen, "cli-exit");
    assert.equal(held.cursor, 11);
    assert.equal(terminated.pid, held.pid);
    assert.equal(exit.cloudAlive, false);
    const committed = stopped.seen.findIndex(item => item.event === "save" && item.cursor === 11);
    assert.ok(committed >= 0 && committed < stopped.seen.indexOf(held));
    assert.deepEqual(stopped.seen.filter(item => ["cloud-mutation", "cloud-sigterm", "cli-exit"].includes(item.event))
      .map(item => item.event), ["cloud-mutation", "cloud-sigterm", "cli-exit"]);
    assert.equal((await fixture.memory()).cursor, 11);
    assert.equal(tagged(stopped.seen, "send").length, 0);
    await assert.rejects(readFile(fixture.cloudReceipt), { code: "ENOENT" });

    const replay = await fixture.start({ frames: [publication, row(12, next)], turns: [next], env: fixtureCloud });
    await replay.until(sent);
    const restarted = await replay.finish({ stop: true });
    assert.deepEqual(tagged(restarted.seen, "watch")[0].args, ["--json", "--since-rowid", "11"]);
    assert.equal(tagged(restarted.seen, "cloud-mutation").length, 0);
    assert.deepEqual(tagged(restarted.seen, "model").map(item => item.text), [next]);
    assert.deepEqual(tagged(restarted.seen, "send").map(item => item.cursor), [12]);
  });
}

test("unavailable chat verification during sparse replay preserves the next row", async t => {
  const fixture = await setup(t, { cursor: 6, settledOwnerRows: [10] });
  const prior = "First replayed row.";
  const pending = "Second replayed row.";
  const blocked = row(8, pending, { chat_id: 12 });
  const settled = row(10, "Previously settled above the cursor.");
  const failing = await fixture.start({
    frames: [row(7, prior), blocked, settled],
    turns: [prior], chats: { 12: "outage" },
    holdModelUntilVerification: "12", holdVerificationUntilSend: "12",
  });
  const { seen, stderr } = await failing.finish({ code: 1 });
  assert.match(stderr, /chat verification unavailable/);
  assert.deepEqual(tagged(seen, "verify").map(item => item.chat), ["90014762", "12"]);
  assert.deepEqual(tagged(seen, "model").map(item => item.text), [prior]);
  assert.deepEqual(seen.filter(item => item.event === "send" || item.chat === "12")
    .map(item => item.event), ["verify", "send", "verification-outage"]);
  const { cursor, settledOwnerRows } = await fixture.memory();
  assert.equal(cursor, 7, "row 8 must remain ahead of the durable cursor after the outage");
  assert.deepEqual(settledOwnerRows, [10]);

  const recovered = await fixture.start({ frames: [blocked, settled], turns: [pending] });
  await recovered.until(sent);
  const replay = await recovered.finish({ stop: true });
  assert.deepEqual(tagged(replay.seen, "watch")[0].args, ["--json", "--since-rowid", String(cursor)]);
  assert.deepEqual(tagged(replay.seen, "model").map(item => item.text), [pending]);
  assert.equal(tagged(replay.seen, "send").length, 1);
  assert.deepEqual((await fixture.memory()).history.map(item => item.user), [prior, pending]);
});

test("check-model requires a matching, identified function call with exactly empty arguments", async t => {
  const fixture = await setup(t);
  const call = { id: "ready-1", type: "function", function: { name: "report_ready", arguments: "{}" } };
  for (const readinessCall of [
    { ...call, function: { ...call.function, arguments: "{" + privateMarker } },
    { ...call, function: { ...call.function, arguments: JSON.stringify({ extra: privateMarker }) } },
    { ...call, function: { ...call.function, arguments: "[]" } },
    { ...call, type: undefined },
    { ...call, id: undefined },
    { ...call, id: " " },
    { ...call, function: { ...call.function, name: privateMarker } },
  ]) {
    const process = await fixture.start({ mode: "check-model", readinessCall, env: { OPENROUTER_API_KEY: fallbackKey } });
    const { seen, stderr } = await process.finish({ code: 1 });
    assert.equal(tagged(seen, "readiness").length, 1);
    assert.match(stderr, /did not perform the test tool call/);
    assert.doesNotMatch(stderr, /tool call verified/);
  }
  const valid = await fixture.start({ mode: "check-model", readinessCall: call, expectedModelKey: fallbackKey,
    env: { ...invalidCloud, IMESSAGE_OPENROUTER_KEY: undefined, OPENROUTER_API_KEY: fallbackKey,
      MCP_SCRAPER_API_KEY: undefined, EA_TIME_ZONE: privateMarker } });
  const { seen, stderr } = await valid.finish();
  assert.equal(tagged(seen, "request").length, 1);
  assert.equal(tagged(seen, "readiness").length, 1);
  assert.match(stderr, /Model tool call verified/);
  assert.equal(tagged(seen, "readiness")[0].model, defaultOpenRouterModel, "with no usual model configured the built-in one is checked");

  const chosen = await fixture.start({ mode: "check-model", readinessCall: call, env: { EA_MODEL: " fixture-maker/fixture-model " } });
  const configured = await chosen.finish();
  assert.deepEqual(tagged(configured.seen, "readiness").map(item => item.model), ["fixture-maker/fixture-model"], "the configured usual model is the one checked");
  assert.match(configured.stderr, /Model tool call verified/);

  const malformed = await fixture.start({ mode: "check-model", readinessCall: call, env: { EA_MODEL: privateMarker + " model" } });
  const rejected = await malformed.finish({ code: 1 });
  assert.match(rejected.stderr, /EA_MODEL must be an OpenRouter model name/);
  assert.equal(tagged(rejected.seen, "request").length, 0, "a malformed model name is rejected before any request");
});

test("provision writes once, verifies readback, and leaves existing state untouched", async t => {
  const fixture = await setup(t, { hasState: false });
  const operations = seen => seen.filter(item => ["load", "save"].includes(item.event)).map(item => item.event);
  const fresh = await fixture.start({ mode: "provision", env: { EA_START_ROWID: "37", IMESSAGE_OPENROUTER_KEY: undefined } });
  const created = await fresh.finish();
  assert.match(created.stderr, /state provisioned and read back/);
  assert.deepEqual(operations(created.seen), ["load", "save", "load"]);
  assert.deepEqual(tagged(created.seen, "load").map(item => item.revision), [undefined, 1]);
  assert.equal((await fixture.memory()).cursor, 37);

  const repeated = await fixture.start({ mode: "provision", env: { ...invalidCloud, EA_START_ROWID: "99" } });
  const existing = await repeated.finish();
  assert.match(existing.stderr, /already provisioned and verified/);
  assert.deepEqual(operations(existing.seen), ["load"]);
  assert.deepEqual(tagged(existing.seen, "load").map(item => item.revision), [1]);
  assert.equal((await fixture.memory()).cursor, 37);
});

test("startup rejects malformed settings before provider I/O and respects CLI modes", async t => {
  const fixture = await setup(t);
  for (const [mode, key, value, env = {}] of [
    ["provision", "EA_TIME_ZONE", privateMarker],
    ["provision", "EA_START_ROWID", "-1"],
    ["provision", "EA_START_ROWID", "9007199254740992"],
    ["run", "EA_DIRECT_AFTER_ROWID", "0x10"],
    ["run", "EA_COMPACT_AT_TOKENS", privateMarker, { EA_TRANSCRIPT: "1" }],
    ["run", "EA_MODEL", privateMarker],
    ["run", "EA_SITE_PROGRAMS", "git,../" + privateMarker],
    ["try-task", "EA_SITE_PROGRAMS", "git,,gh"],
    ["try-task", "EA_OWNER_NUMBER", privateMarker],
  ]) {
    const invalid = await fixture.start({ mode, env: { ...env, [key]: value } });
    const { seen, stderr } = await invalid.finish({ code: 1, watchExpected: false });
    assert.ok(stderr.includes(key));
    assert.equal(tagged(seen, "request").length, 0);
  }
  const discovery = await fixture.start({ mode: "check", env: {
    ...invalidCloud,
    EA_OWNER_NUMBER: undefined, EA_STATE_VAULT: undefined, IMESSAGE_OPENROUTER_KEY: undefined,
    EA_START_ROWID: privateMarker, EA_DIRECT_AFTER_ROWID: privateMarker, EA_COMPACT_AT_TOKENS: privateMarker,
    EA_MODEL: privateMarker, EA_SITE_PROGRAMS: privateMarker + "/x",
  } });
  const { seen, stderr } = await discovery.finish();
  assert.match(stderr, /MCP Scraper connected/);
  assert.equal(tagged(seen, "request").length, 2);
  assert.equal(tagged(seen, "load").length, 0);
});

test("run and try-task reject invalid cloud identities before startup effects", async t => {
  const fixture = await setup(t);
  const initial = await fixture.memory();
  for (const mode of ["run", "try-task"]) {
    for (const [key, value] of Object.entries(invalidCloud)) {
      const invalid = await fixture.start({ mode, env: { EA_AUTONOMY: "1", [key]: value } });
      const { seen, stderr } = await invalid.finish({ code: 1, watchExpected: false });
      assert.ok(stderr.includes(key));
      assert.ok(!stderr.includes(value));
      assert.doesNotMatch(stderr, /Standing schedule/);
      assert.equal(tagged(seen, "request").length, 0);
      assert.deepEqual(await fixture.memory(), initial);
    }
  }
});

test("run reports deferred seeds at schedule capacity and leaves worker state intact", async t => {
  const tasks = Array.from({ length: 24 }, (_, index) => ({
    id: "12345678-1234-4234-8234-" + String(index).padStart(12, "0"),
    title: "Fixture reminder " + index, instruction: "Fixture reminder.", category: "reminder",
    frequency: "once", firstAt: "2035-01-01T00:00:00Z", nextAt: 0, enabled: false,
  }));
  const fixture = await setup(t, { cursor: 41, tasks, autonomy: { paused: true, settings: { meetingReminderMinutes: [] } } });
  const initial = await fixture.memory();
  const running = await fixture.start({ autonomyFixture: true, env: { EA_AUTONOMY: "1" } });
  await running.until(seen => tagged(seen, "watch").length === 1);
  const { seen, stderr } = await running.finish({ stop: true });
  assert.match(stderr, /Standing schedule morning-rundown deferred/);
  assert.match(stderr, /Standing schedule crm-update deferred/);
  assert.doesNotMatch(stderr, /Standing schedule .* (added|recognized)/);
  assert.equal(tagged(seen, "save").length, 0);
  assert.deepEqual(await fixture.memory(), initial);
});

test("run reports an unconfirmed seed save before starting intake", async t => {
  const fixture = await setup(t, { cursor: 41 });
  const initial = await fixture.memory();
  const rejected = await fixture.start({ writeFailure: true, env: { EA_AUTONOMY: "1" } });
  const { seen, stderr } = await rejected.finish({ code: 1, watchExpected: false });
  assert.match(stderr, /standing schedule changes could not be confirmed/);
  assert.doesNotMatch(stderr, /Standing schedule .* added/);
  assert.equal(tagged(seen, "write-rejected").length, 1);
  assert.deepEqual(await fixture.memory(), initial);
});

test("try-task previews a seed-eligible task without persisting seeds", async t => {
  const fixture = await setup(t, { cursor: 41 });
  const initial = await fixture.memory();
  const preview = await fixture.start({
    mode: "try-task", autonomyFixture: true, previewRundown: true,
    env: { EA_AUTONOMY: "1", EA_GITHUB_OWNER: "FixtureOwner", EA_VERCEL_SCOPE: "fixture-team" },
  });
  const { seen, stdout, stderr } = await preview.finish();
  const result = JSON.parse(stdout);
  assert.equal(result.task, "Morning rundown");
  assert.equal(result.disposition, "quiet");
  assert.equal(tagged(seen, "scheduled-model").length, 1);
  assert.equal(tagged(seen, "save").length, 0);
  assert.equal(tagged(seen, "task-list-write").length, 0);
  assert.equal(tagged(seen, "send").length, 0);
  assert.doesNotMatch(stderr, /Standing schedule .* added/);
  assert.deepEqual(await fixture.memory(), initial);
});

test("startup distinguishes invalid state, unavailable lookup and unconfirmed provisioning", async t => {
  const existing = await setup(t);
  const invalid = await existing.start({ mode: "run", invalidState: true });
  assert.match((await invalid.finish({ code: 1, watchExpected: false })).stderr, /state is invalid/);

  const fixture = await setup(t, { hasState: false });
  const unavailable = await fixture.start({ mode: "provision", lookupFailure: true });
  const lookup = await unavailable.finish({ code: 1 });
  assert.match(lookup.stderr, /state unavailable/);
  assert.equal(tagged(lookup.seen, "save").length, 0);
  assert.equal(tagged(lookup.seen, "write-rejected").length, 0);

  const refused = await fixture.start({ mode: "provision", writeFailure: true });
  const rejected = await refused.finish({ code: 1 });
  assert.match(rejected.stderr, /state write unconfirmed/);
  assert.equal(tagged(rejected.seen, "write-rejected").length, 1);
  assert.equal(await fixture.memory(), undefined);

  const unconfirmed = await fixture.start({ mode: "provision", mismatchedReadback: true });
  const mismatch = await unconfirmed.finish({ code: 1 });
  assert.match(mismatch.stderr, /state write unconfirmed/);
  assert.equal(tagged(mismatch.seen, "save").length, 1);
  assert.equal(tagged(mismatch.seen, "load").length, 2);
  assert.equal((await fixture.memory()).cursor, null);
});

test("the CLI refuses an unknown model provider before making a request", async t => {
  const fixture = await setup(t);
  const run = await fixture.start({ mode: "check-model", env: { EA_PROVIDER: "bogus" } });
  const { seen, stderr } = await run.finish({ code: 1 });
  assert.match(stderr, /EA_PROVIDER must be openrouter, venice or xfield/);
  assert.equal(tagged(seen, "request").length, 0);
});

test("the CLI names the required key for the selected provider", async t => {
  const fixture = await setup(t);
  const run = await fixture.start({ mode: "check-model", env: { EA_PROVIDER: "venice" } });
  const { seen, stderr } = await run.finish({ code: 1 });
  assert.match(stderr, /Configure VENICE_API_KEY to use Venice/);
  assert.equal(tagged(seen, "request").length, 0);
});

test("the CLI checks Venice on its default model and logs no selected key", async t => {
  const fixture = await setup(t);
  const completionAddress = "https://api.venice.ai/api/v1/chat/completions";
  const readinessCall = { id: "fixture-ready", type: "function", function: { name: "report_ready", arguments: "{}" } };
  const run = await fixture.start({ mode: "check-model", completionAddress, readinessCall, expectedModelKey: fallbackKey,
    env: { EA_PROVIDER: "venice", VENICE_API_KEY: fallbackKey } });
  const { seen, stderr } = await run.finish();
  assert.equal(tagged(seen, "readiness")[0].url, completionAddress);
  assert.equal(tagged(seen, "readiness")[0].model, "deepseek-v4-1-flash-uncensored");
  assert.match(stderr, /Model: Venice deepseek-v4-1-flash-uncensored/);
  assert.ok(!stderr.includes(fallbackKey));
});

test("a provider prefix in EA_MODEL overrides the default provider", async t => {
  const fixture = await setup(t);
  const completionAddress = "https://api.venice.ai/api/v1/chat/completions";
  const readinessCall = { id: "fixture-ready", type: "function", function: { name: "report_ready", arguments: "{}" } };
  const run = await fixture.start({ mode: "check-model", completionAddress, readinessCall, expectedModelKey: fallbackKey,
    env: { EA_MODEL: "venice:glm-5-3-flash-uncensored", VENICE_API_KEY: fallbackKey } });
  const { seen } = await run.finish();
  assert.equal(tagged(seen, "readiness")[0].url, completionAddress);
  assert.equal(tagged(seen, "readiness")[0].model, "glm-5-3-flash-uncensored");
});

test("the worker lowers compaction limits only when its active model has a smaller window", async t => {
  const fixture = await setup(t);
  const env = { EA_PROVIDER: "venice", VENICE_API_KEY: fallbackKey, EA_TRANSCRIPT: "1" };
  const model = "deepseek-v4-1-flash-uncensored";
  for (const [context, adjusted] of [[131_072, true], [1_000_000, false]]) {
    const run = await fixture.start({ env, catalog: [{ id: model, type: "text", context_length: context }] });
    await run.until(seen => tagged(seen, "watch").length === 1);
    const { stderr, seen } = await run.finish({ stop: true });
    assert.equal(tagged(seen, "model-catalog").length, 1);
    assert.equal(/sets the compaction limit to 91750 tokens/.test(stderr), adjusted);
  }
});

test("the vault-primary worker distills and archives owner turns locally, then recalls a fact after restart", async t => {
  const fixture = await setup(t, { cursor: 10 });
  const durableFixture = { quote: "I chose the Atlas annual plan.", fact: "The owner chose the Atlas annual plan.", recallTurn: "Which Atlas plan did I choose?" };
  const environment = { EA_TRANSCRIPT: "1", EA_COMPACT_AT_TOKENS: "20000" };
  await mkdir(fixture.dataDir, { mode: 0o700 });
  const turns = Array.from({ length: 4 }, (_, index) => ({
    seq: index + 1, at: Date.UTC(2026, 10, 14, 19, index),
    user: index === 0 ? durableFixture.quote : `Previous owner message ${index}`,
    assistant: "Archived output. ".repeat(600),
  }));
  await writeFile(join(fixture.dataDir, "transcript.jsonl"), turns.map(turn => JSON.stringify(turn)).join("\n") + "\n");
  const first = await fixture.start({ env: environment, durableFixture });
  await first.until(seen => tagged(seen, "durable-distill").length === 1 && tagged(seen, "watch").length === 1);
  const completed = await first.finish({ stop: true });
  assert.match(completed.stderr, /Conversation compacted through turn/);
  const archive = await readFile(join(fixture.dataDir, "archive.jsonl"), "utf8");
  assert.equal(JSON.parse(archive.split("\n")[0]).user, durableFixture.quote);
  assert.equal((await fixture.memory()).cursor, 10);
  const database = openMemoryDatabase({ file: join(fixture.dataDir, "memory", "memory.db") });
  try {
    const observed = database.prepare("select fact, first_turn, quote from durable_facts").get();
    assert.deepEqual({ ...observed }, { fact: durableFixture.fact, first_turn: 1, quote: durableFixture.quote });
    assert.equal(database.prepare("select count(*) as count from notes").get().count, 0, "vault state stays out of SQLite notes");
  } finally { database.close(); }

  const second = await fixture.start({ env: environment, frames: [row(11, durableFixture.recallTurn)], durableFixture: { ...durableFixture, afterRestart: true } });
  await second.until(seen => tagged(seen, "durable-recall").length === 1 && sent(seen));
  const recalled = await second.finish({ stop: true });
  assert.equal(tagged(recalled.seen, "durable-recall")[0].sourceTurn, 1);
  assert.ok(tagged(recalled.seen, "send")[0].args.includes("--text=The Atlas annual plan."));
});
