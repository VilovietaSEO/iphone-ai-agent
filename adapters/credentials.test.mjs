import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdir, mkdtemp, readFile, readdir, realpath, rm, stat, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { createAssistant } from "../assistant/create-assistant.mjs";
import { createMessagesWorker as createWorker } from "../imessage/create-messages-worker.mjs";
import { createCredentials } from "./credentials.mjs";
import { createImageTools } from "./fal-images.mjs";
import { createFileTools } from "./local-files.mjs";
import { createServers, serverTools } from "./mcp-servers.mjs";
import { createAutonomy } from "../autonomy/create-autonomy.mjs";
import { createSites } from "../cloud/sites.mjs";
import { rewriteOwnerWords } from "../history/compaction.mjs";
import { memoryStore } from "./memory-store.mjs";
import { createTranscript } from "../history/create-transcript.mjs";

const zone = "America/Denver";
const owner = "+15551234567";
const evening = Date.parse("2026-12-01T02:30:00Z");
const savedAt = "2026-12-01T02:30:00.000Z";
const falKey = "fal-test-0123456789abcdef";
const cloudflareToken = "cf-test-token-abcdef0123456789";
const pagesKey = "pages-test-key-0123456789";
const oddPassword = "p\"a\\ss wörd 12345";
const noKey = "No image key is set. Alex can text you his FAL key and you save it as FAL_KEY; a key is made at fal.ai.";
const notWorkedIn = "That path is in a place the site tools do not work in.";
const outside = /^An argument points outside the project folder\./;
const call = (name, args, id = name) => ({ tool_calls: [{ id, type: "function", function: { name, arguments: JSON.stringify(args) } }] });
const lastResult = seen => JSON.parse(seen.messages.at(-1).content);
const credentialTools = seen => seen.tools.filter(name => name.startsWith("credential_"));
const said = seen => JSON.stringify(seen.messages);
const mode = async path => (await stat(path)).mode & 0o777;

async function folder(t, label) {
  const base = await realpath(await mkdtemp(join(tmpdir(), `aa-${label}-`)));
  t.after(() => rm(base, { recursive: true, force: true }));
  return base;
}

async function filesHolding(dir, value) {
  const found = [];
  for (const entry of await readdir(dir, { withFileTypes: true, recursive: true })) {
    if (!entry.isFile()) continue;
    const file = join(entry.parentPath, entry.name);
    if ((await readFile(file, "utf8")).includes(value)) found.push(relative(dir, file));
  }
  return found.sort();
}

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

async function household(t, { replies = [] } = {}) {
  const base = await folder(t, "credentials-home");
  const data = join(base, "data");
  const home = join(base, "home");
  await mkdir(home);
  const mcp = fakeVault();
  const store = memoryStore(mcp, { vault: "Private", path: "ea/state", owner, zone });
  await store.provision(5);
  const time = { now: evening };
  const seen = [];
  const logs = [];
  const log = line => logs.push(String(line));
  const judge = async kind => ({ fact: "fact", midturn: "add", announcement: "answer", go_ahead: "go" }[kind] ?? null);
  const complete = async (messages, tools) => {
    seen.push({ messages: structuredClone(messages), tools: tools.map(item => item.function.name) });
    return replies.shift();
  };
  const credentials = createCredentials({ dataDir: data, now: () => time.now });
  const autonomy = createAutonomy({ mcp, vault: "Private", zone, playbooks: {}, now: () => time.now, dataDir: data, judge, log });
  await autonomy.start();
  const transcript = createTranscript({ dir: data, now: () => time.now });
  const assistant = createAssistant({ mcp, statePath: "ea/state", complete, now: () => time.now, autonomy, judge, zone, transcript, credentials, log,
    files: createFileTools({ home, protectedFolders: [data] }) });
  const sent = [];
  const worker = createWorker({ store, assistant, now: () => time.now, zone, autonomy, acknowledgeAfterMs: 60_000, transcript, judge, log, send: async text => { sent.push(text); } });
  const stored = async () => (await store.load()).state;
  return { base, data, home, mcp, store, stored, worker, seen, sent, logs, replies, credentials, transcript, time };
}

async function workshop(t, { saved = {} } = {}) {
  const base = await folder(t, "credentials-shop");
  const [bin, home, data] = ["bin", "home", "data"].map(name => join(base, name));
  await mkdir(bin);
  await mkdir(home);
  for (const name of ["git", "gh"]) await writeFile(join(bin, name), "", { mode: 0o755 });
  const credentials = createCredentials({ dataDir: data, now: () => evening });
  for (const [name, value] of Object.entries(saved)) assert.equal((await credentials.save(name, value)).saved, name);
  const ran = [];
  const state = {};
  const sites = createSites({ roots: { artifact: join(base, "artifacts"), site: join(base, "sites") }, folders: [bin], env: { HOME: home }, workbench: join(data, "workbench"),
    protectedFolders: [data], credentials,
    execute: async (file, args, options) => {
      ran.push({ args, env: options.env });
      return { stdout: `signed in with ${options.env.CLOUDFLARE_API_TOKEN ?? "nothing"}\n`, stderr: `the image key on this Mac is ${falKey}\n` };
    } });
  const tools = (run = "conversation") => sites.tools({ state, run, ask: async () => true });
  const run = (name, args = {}) => {
    const tool = tools().find(item => item.name === name);
    const parsed = tool.schema.safeParse(args);
    return parsed.success ? tool.run(parsed.data) : { invalid: true };
  };
  return { base, data, home, credentials, ran, state, tools, run };
}

test("a key is saved under a name, replaced, listed without its value and removed, and a new process finds what was saved", async t => {
  const data = join(await folder(t, "credentials-store"), "data");
  const time = { now: evening };
  const credentials = createCredentials({ dataDir: data, now: () => time.now });
  await credentials.ready();
  assert.deepEqual([credentials.names(), credentials.has("FAL_KEY"), credentials.value("FAL_KEY")], [[], false, undefined]);

  assert.deepEqual(await credentials.save("FAL_KEY", falKey, "  FAL images, his own account  "), { saved: "FAL_KEY" });
  assert.deepEqual(await credentials.save("CLOUDFLARE_API_TOKEN", cloudflareToken), { saved: "CLOUDFLARE_API_TOKEN" });
  assert.deepEqual([credentials.has("FAL_KEY"), credentials.value("FAL_KEY")], [true, falKey]);
  assert.deepEqual(credentials.names(), [{ name: "CLOUDFLARE_API_TOKEN", saved: savedAt }, { name: "FAL_KEY", saved: savedAt, note: "FAL images, his own account" }]);
  assert.ok(!JSON.stringify(credentials.names()).includes(falKey) && !JSON.stringify(credentials.names()).includes(cloudflareToken), "the list holds names, dates and notes only");

  time.now += 60_000;
  assert.deepEqual(await credentials.save("FAL_KEY", "fal-test-replacement-fedcba9876543210"),
    { saved: "FAL_KEY", replaced: true, note: "This replaced the value that was saved under that name before." });
  assert.equal(credentials.value("FAL_KEY"), "fal-test-replacement-fedcba9876543210");
  assert.deepEqual(credentials.names().find(item => item.name === "FAL_KEY"), { name: "FAL_KEY", saved: "2026-12-01T02:31:00.000Z" }, "a replacement carries its own date and note");
  assert.ok(!(await readFile(join(data, "credentials.json"), "utf8")).includes(falKey), "the replaced value is gone from the file");

  const restarted = createCredentials({ dataDir: data });
  await restarted.ready();
  assert.deepEqual([restarted.value("FAL_KEY"), restarted.value("CLOUDFLARE_API_TOKEN")], ["fal-test-replacement-fedcba9876543210", cloudflareToken]);

  assert.deepEqual(await credentials.remove("FAL_KEY"), { removed: "FAL_KEY" });
  assert.deepEqual(await credentials.remove("FAL_KEY"), { error: "No key or password is saved under that name. See credential_list." });
  assert.deepEqual([credentials.has("FAL_KEY"), credentials.names().map(item => item.name)], [false, ["CLOUDFLARE_API_TOKEN"]]);
  assert.deepEqual(Object.keys(JSON.parse(await readFile(join(data, "credentials.json"), "utf8")).credentials), ["CLOUDFLARE_API_TOKEN"]);
});

test("the saved keys file can be read and written only by its owner, and so can its folder, even a folder that was open before", async t => {
  const data = join(await folder(t, "credentials-modes"), "data");
  await mkdir(data, { mode: 0o755 });
  const credentials = createCredentials({ dataDir: data });
  await credentials.save("FAL_KEY", falKey);
  assert.deepEqual([await mode(data), await mode(join(data, "credentials.json"))], [0o700, 0o600]);
  await credentials.save("CLOUDFLARE_API_TOKEN", cloudflareToken);
  await credentials.remove("FAL_KEY");
  assert.deepEqual([await mode(data), await mode(join(data, "credentials.json"))], [0o700, 0o600], "every later write keeps both closed");
  assert.deepEqual(await readdir(data), ["credentials.json"], "the file is written whole and then moved into place, leaving no draft behind");
});

test("a bad name or a bad value is refused, a full store takes no new name, and no refusal repeats the value", async t => {
  const data = join(await folder(t, "credentials-refusals"), "data");
  const credentials = createCredentials({ dataDir: data, limit: 2 });
  const badName = { error: "A name is 2 to 64 characters: capital letters, digits and underscores, starting with a letter, such as FAL_KEY." };
  for (const name of ["fal_key", "F", "1KEY", "_KEY", "FAL KEY", "FAL-KEY", "K".repeat(65), "", undefined]) assert.deepEqual(await credentials.save(name, falKey), badName, String(name));
  const badValue = "A value is 8 to 4000 characters.";
  for (const value of ["", "2026", "v".repeat(7), "v".repeat(4001), undefined, 12345678]) assert.deepEqual(await credentials.save("FAL_KEY", value), { error: badValue });
  assert.deepEqual(await credentials.save("K".repeat(64), "v".repeat(4000)), { saved: "K".repeat(64) }, "the longest name and the longest value are taken");
  assert.deepEqual(await credentials.save("AB", "v".repeat(8)), { saved: "AB" }, "the shortest name and the shortest value are taken");
  const full = await credentials.save("FAL_KEY", falKey);
  assert.deepEqual(full, { error: "2 saved keys is the most. Remove one first." });
  assert.equal((await credentials.save("AB", "another value")).replaced, true, "a full store still replaces a name it holds");

  const [save, , remove] = credentials.tools({ run: "conversation" });
  for (const value of ["2026", "  1234567  ", "v".repeat(4001)]) {
    assert.deepEqual(save.schema.safeParse({ name: "DOOR_ID", value }).error.issues.map(issue => issue.message), [badValue], "a value that is too short or too long is refused in the same words before the tool runs");
  }
  for (const args of [{ name: "fal_key", value: falKey }, { name: "FAL_KEY", value: "" }, { name: "FAL_KEY", value: "v".repeat(4001) }, { name: "FAL_KEY", value: falKey, note: "n".repeat(201) },
    { name: "FAL_KEY", value: falKey, extra: true }, { name: "FAL_KEY" }]) {
    const parsed = save.schema.safeParse(args);
    assert.equal(parsed.success, false, JSON.stringify(Object.keys(args)));
    assert.ok(!JSON.stringify(parsed.error.issues).includes(falKey), "what the model is told about a refused argument never holds the value");
  }
  assert.equal(remove.schema.safeParse({ name: "fal_key" }).success, false);
  assert.ok(!JSON.stringify([full, await credentials.remove("FAL_KEY")]).includes(falKey));

  const broken = join(await folder(t, "credentials-broken"), "data");
  await mkdir(broken);
  await writeFile(join(broken, "credentials.json"), "{ this is not the saved keys file");
  const unreadable = createCredentials({ dataDir: broken });
  assert.match((await unreadable.save("FAL_KEY", falKey)).error, /^The saved keys file on this Mac could not be read, so nothing was changed\./);
  assert.equal(await readFile(join(broken, "credentials.json"), "utf8"), "{ this is not the saved keys file", "a file that cannot be read is left exactly as it was");
});

test("scrub replaces every saved value of eight or more characters with its name, in plain text and inside JSON, and leaves shorter values alone", async t => {
  const data = join(await folder(t, "credentials-scrub"), "data");
  await mkdir(data);
  await writeFile(join(data, "credentials.json"), JSON.stringify({ version: 1, credentials: { DOOR_ID: { value: "4417", savedAt: evening }, SEVEN_KEY: { value: "abcdefg", savedAt: evening } } }));
  const credentials = createCredentials({ dataDir: data });
  assert.equal(credentials.scrub(`before anything is saved ${falKey}`), `before anything is saved ${falKey}`);
  await credentials.save("FAL_KEY", falKey);
  await credentials.save("FAL_LONGER_KEY", `${falKey}-and-more`);
  await credentials.save("ODD_PASSWORD", oddPassword);
  assert.deepEqual([credentials.value("DOOR_ID"), credentials.value("SEVEN_KEY")], ["4417", "abcdefg"], "shorter values written into the file by hand are still held");
  assert.equal(credentials.scrub(`one ${falKey} two ${falKey}-and-more three ${falKey}`), "one [FAL_KEY] two [FAL_LONGER_KEY] three [FAL_KEY]");
  assert.equal(credentials.scrub(JSON.stringify({ stdout: `password=${oddPassword}\n` })), "{\"stdout\":\"password=[ODD_PASSWORD]\\n\"}", "a value is found in the form JSON writes it in");
  assert.equal(credentials.scrub(`plain ${oddPassword}`), "plain [ODD_PASSWORD]");
  assert.equal(credentials.scrub("door 4417 and abcdefg"), "door 4417 and abcdefg", "a value under eight characters would strike ordinary words and numbers, so it is never looked for");
  assert.equal(credentials.scrub(undefined), "");
  await credentials.remove("FAL_KEY");
  assert.equal(credentials.scrub(`after removal ${falKey}`), `after removal ${falKey}`, "a removed key is no longer looked for");
});

test("a conversation is offered the three key tools with their exact descriptions, a background run only the list, and none of them returns a value", async t => {
  const credentials = createCredentials({ dataDir: join(await folder(t, "credentials-tools"), "data"), now: () => evening });
  const talking = credentials.tools({ run: "conversation" });
  assert.deepEqual(talking.map(tool => [tool.name, tool.description]), [
    ["credential_save", "Save an API key, token or password Alex gave you, under a name, so you and your tools can use it from now on. Use it as soon as he sends one. Returns only the name; the value is never shown again. Saving FAL_KEY switches on image generation."],
    ["credential_list", "List the names of the saved keys and passwords, with when each was saved and its note. Values are never returned."],
    ["credential_remove", "Forget one saved key or password by name. Use it when Alex asks."],
  ]);
  for (const run of ["goal", "sweep", "nightly", "scheduled"]) assert.deepEqual(credentials.tools({ run }).map(tool => tool.name), ["credential_list"], run);
  const [save, list, remove] = talking;
  const forgotten = [];
  const [saveAndForget] = credentials.tools({ run: "conversation", forget: rewrite => { forgotten.push(rewrite(`He sent ${falKey} and then ${falKey} again.`)); } });
  const results = [
    await saveAndForget.run(save.schema.parse({ name: "FAL_KEY", value: `  ${falKey}\n`, note: "FAL images" })),
    await save.run({ name: "FAL_KEY", value: falKey }),
    await save.run({ name: "OPENROUTER_API_KEY", value: "or-test-0123456789abcdef" }),
    await save.run({ name: "MCP_SCRAPER_API_KEY", value: "ms-test-0123456789abcdef" }),
    await list.run({}),
    await remove.run({ name: "OPENROUTER_API_KEY" }),
    await remove.run({ name: "NEVER_SAVED_KEY" }),
  ];
  const settingsNote = "The assistant's own model and MCP Scraper keys are read from the settings file at start, so this saved copy does not change them.";
  assert.deepEqual(results, [
    { saved: "FAL_KEY" },
    { saved: "FAL_KEY", replaced: true, note: "This replaced the value that was saved under that name before." },
    { saved: "OPENROUTER_API_KEY", note: settingsNote },
    { saved: "MCP_SCRAPER_API_KEY", note: settingsNote },
    { credentials: [{ name: "FAL_KEY", saved: savedAt }, { name: "MCP_SCRAPER_API_KEY", saved: savedAt }, { name: "OPENROUTER_API_KEY", saved: savedAt }] },
    { removed: "OPENROUTER_API_KEY" },
    { error: "No key or password is saved under that name. See credential_list." },
  ]);
  assert.deepEqual(forgotten, ["He sent [saved as FAL_KEY] and then [saved as FAL_KEY] again."], "a save hands back the way to strike that exact value, and the value is saved without the spaces around it");
  const [saveUnforgotten] = credentials.tools({ run: "conversation", forget: async () => { throw new Error("The transcript could not be written."); } });
  assert.deepEqual(await saveUnforgotten.run({ name: "STRIPE_KEY", value: "stripe-test-0123456789abcdef" }),
    { saved: "STRIPE_KEY", warning: "It is saved, but the text that carried it could not be removed from the conversation kept on this Mac. Tell Alex." });
  assert.deepEqual(await remove.run({ name: "STRIPE_KEY" }), { removed: "STRIPE_KEY" });
  for (const value of [falKey, "or-test-0123456789abcdef", "ms-test-0123456789abcdef"]) assert.ok(!JSON.stringify(results).includes(value));
  assert.ok(talking.every(tool => tool.write === undefined && tool.outward === undefined), "saving a key waits for no second question, so it is saved as soon as he sends it");
});

test("a key Alex texts is saved, and its value is then gone from the run's messages, the stored history, the transcript, every other file and the log", async t => {
  const home = await household(t, { replies: [
    { content: "Got it. Which service is that for?" },
    call("credential_save", { name: "fal key", value: falKey }, "s0"),
    call("credential_save", { name: "FAL_KEY", value: falKey, note: "FAL images, his own account" }, "s1"),
    { content: "Saved as FAL_KEY. You can delete that text from Messages on your devices." },
    call("credential_list", {}, "l1"),
    { content: "One key: FAL_KEY, for images." },
  ] });
  const { base, data, mcp, stored, worker, seen, sent, logs, credentials, time } = home;

  await worker.receive(6, `Keep this for later: ${falKey}`);
  assert.deepEqual(credentialTools(seen[0]), ["credential_save", "credential_list", "credential_remove"], "the three tools are offered in a conversation with no skill loaded");
  assert.ok(said(seen[0]).includes(falKey), "the model sees the key once, in the text that carried it");
  assert.equal((await stored()).history[0].user, `Keep this for later: ${falKey}`, "until it is saved, the text is kept in the stored history as he wrote it");
  assert.deepEqual(await filesHolding(base, falKey), ["data/transcript.jsonl"], "and in the transcript");

  time.now += 60_000;
  await worker.receive(7, "It is my FAL key, for making images.");
  assert.ok(said(seen[1]).includes(falKey), "the earlier text is still in view when he says what the key is for");
  assert.match(lastResult(seen[2]).error, /^The arguments were not accepted\. name: /);
  assert.ok(!seen[2].messages.at(-1).content.includes(falKey), "a refused save does not repeat the value");
  assert.deepEqual(lastResult(seen[3]), { saved: "FAL_KEY" });
  assert.ok(!said(seen[3]).includes(falKey), "the model's very next request no longer holds the value anywhere: not in his earlier text, not in its own tool calls");
  assert.equal(seen[3].messages.filter(item => item.role === "user")[0].content, "Keep this for later: [saved as FAL_KEY]");
  assert.deepEqual(seen[3].messages.flatMap(item => item.tool_calls ?? []).map(item => JSON.parse(item.function.arguments).value), ["[saved as FAL_KEY]", "[saved as FAL_KEY]"]);
  assert.equal(sent.at(-1), "Assistant · Saved as FAL_KEY. You can delete that text from Messages on your devices.");

  assert.equal(credentials.value("FAL_KEY"), falKey);
  assert.deepEqual(await filesHolding(base, falKey), ["data/credentials.json"], "the saved keys file is the only file under the data folder that holds the value");
  assert.deepEqual((await stored()).history.map(pair => pair.user), ["Keep this for later: [saved as FAL_KEY]", "It is my FAL key, for making images."]);
  assert.ok([...mcp.notes.values()].every(note => !note.content.includes(falKey)), "nothing kept in the vault holds the value");
  assert.match(await readFile(join(data, "transcript.jsonl"), "utf8"), /Keep this for later: \[saved as FAL_KEY\]/);

  time.now += 60_000;
  await worker.receive(8, "What keys do you have?");
  assert.deepEqual(lastResult(seen[5]), { credentials: [{ name: "FAL_KEY", saved: "2026-12-01T02:31:00.000Z", note: "FAL images, his own account" }] });
  for (const later of seen.slice(3)) assert.ok(!said(later).includes(falKey), "no later request holds the value");
  const results = seen.flatMap(item => item.messages).filter(item => item.role === "tool").map(item => item.content);
  assert.ok(results.length >= 4 && results.every(content => !content.includes(falKey)), "no tool result or tool error ever held the value");
  assert.ok(logs.every(line => !line.includes(falKey)) && sent.every(text => !text.includes(falKey)), "and neither did a log line or a text sent to him");
  assert.deepEqual(await filesHolding(base, falKey), ["data/credentials.json"]);
});

test("when the reply fails after a key was saved, the text that carried the key is still stored without it", async t => {
  const { base, mcp, stored, worker, seen, sent, logs } = await household(t, { replies: [call("credential_save", { name: "CLOUDFLARE_API_TOKEN", value: cloudflareToken }, "s1")] });
  await worker.receive(6, `Here is the Cloudflare one ${cloudflareToken} for the deploys.`);
  const state = await stored();
  assert.equal(state.history[0].user, "Here is the Cloudflare one [saved as CLOUDFLARE_API_TOKEN] for the deploys.");
  assert.match(state.activity.at(-1).summary, /^Reply failed \(reply\), on: Here is the Cloudflare one \[saved as CLOUDFLARE_API_TOKEN\]/);
  assert.ok(seen.length >= 2 && seen.slice(1).every(later => !said(later).includes(cloudflareToken)), "the texts written about the failure are given his words without the value");
  assert.ok([...mcp.notes.values()].every(note => !note.content.includes(cloudflareToken)) && logs.every(line => !line.includes(cloudflareToken)) && sent.every(text => !text.includes(cloudflareToken)));
  assert.deepEqual(await filesHolding(base, cloudflareToken), ["data/credentials.json"]);
});

test("a saved value that a tool result carries is replaced with the key's name before the model sees it", async t => {
  const { home, worker, seen, credentials } = await household(t, { replies: [call("files_read", { path: "~/deploy-notes.txt" }, "r1"), { content: "The notes hold two secrets, which I am not repeating." }] });
  await credentials.save("CLOUDFLARE_API_TOKEN", cloudflareToken);
  await credentials.save("ODD_PASSWORD", oddPassword);
  await writeFile(join(home, "deploy-notes.txt"), `export CLOUDFLARE_API_TOKEN="${cloudflareToken}"\nThe panel password is ${oddPassword}\n`);
  await worker.receive(6, "What do my deploy notes say?");
  assert.equal(lastResult(seen[1]).content, "export CLOUDFLARE_API_TOKEN=\"[CLOUDFLARE_API_TOKEN]\"\nThe panel password is [ODD_PASSWORD]\n");
  assert.ok(!said(seen[1]).includes(cloudflareToken) && !said(seen[1]).includes("wörd 12345"));
});

test("a background run is offered the list of saved keys and neither the tool that saves one nor the tool that removes one", async t => {
  const { worker, seen, sent, credentials } = await household(t, { replies: [
    call("goal_start", { title: "Check the saved keys", objective: "Say which keys are saved.", notes: "Nothing looked at yet.", text: "On it." }, "g1"),
    call("credential_list", {}, "l1"),
    call("goal_progress", { status: "done", notes: "Listed the saved keys.", text: "One key is saved: FAL_KEY." }, "b1"),
  ] });
  await credentials.save("FAL_KEY", falKey, "FAL images");
  await worker.receive(6, "In the background, check which keys you have saved.");
  assert.deepEqual(credentialTools(seen[0]), ["credential_save", "credential_list", "credential_remove"]);
  await worker.tick();
  await worker.autonomyTick();
  assert.deepEqual(credentialTools(seen[1]), ["credential_list"], "a goal can see which names exist and can change nothing");
  assert.deepEqual(lastResult(seen[2]), { credentials: [{ name: "FAL_KEY", saved: savedAt, note: "FAL images" }] });
  await worker.autonomyTick();
  assert.equal(sent.at(-1), "Assistant · One key is saved: FAL_KEY.");
  assert.ok(seen.every(item => !said(item).includes(falKey)));
});

test("rewriting the stored state changes his words wherever they are kept and keeps every field inside its limit", () => {
  const strike = text => text.split(falKey).join("[saved as FAL_KEY]");
  const state = {
    history: [{ at: 1, user: `Use ${falKey}`, assistant: `You sent ${falKey}` }, { at: 2, user: "x".repeat(1990) + falKey.slice(0, 10), assistant: falKey.repeat(60) }],
    checkpoint: { updatedAt: 3, entries: [{ kind: "reference", text: `Alex asked: use ${falKey}`, sources: ["a".repeat(64)] }] },
    activity: [{ at: 4, summary: `Reply failed (reply), on: Use ${falKey}` }],
    autonomy: { goals: [{ asked: `Make an image with ${falKey}`, objective: "Make the image." }], interests: [{ title: "Images", quote: `I want to try ${falKey} for covers` }] },
    todos: [{ title: "Renew the FAL plan" }],
  };
  rewriteOwnerWords(state, strike);
  assert.ok(!JSON.stringify(state).includes(falKey));
  assert.deepEqual([state.history[0], state.checkpoint.entries[0].text, state.activity[0].summary, state.autonomy.goals[0].asked],
    [{ at: 1, user: "Use [saved as FAL_KEY]", assistant: "You sent [saved as FAL_KEY]" }, "Alex asked: use [saved as FAL_KEY]", "Reply failed (reply), on: Use [saved as FAL_KEY]", "Make an image with [saved as FAL_KEY]"]);
  assert.deepEqual([state.history[1].user.length, state.history[1].assistant.length], [2000, 1080], "a field never grows past what the saved state allows");
  assert.deepEqual([state.autonomy.goals[0].objective, state.autonomy.interests[0].quote, state.todos], ["Make the image.", "I want to try [saved as FAL_KEY] for covers", [{ title: "Renew the FAL plan" }]]);
  rewriteOwnerWords({ history: [] }, strike);
});

test("rewriting the transcript changes the turns in view, the archive and the checkpoint, and drops a compaction that was planned before it", async t => {
  const dir = join(await folder(t, "credentials-transcript"), "data");
  const strike = text => text.split(falKey).join("[saved as FAL_KEY]");
  const transcript = createTranscript({ dir, now: () => evening, limit: 20_000 });
  for (const turn of [1, 2, 3, 4]) await transcript.append({ user: `Turn ${turn} carried ${falKey}`, assistant: `Reply ${turn} repeated ${falKey}` });
  assert.equal(await transcript.commit(transcript.plan(), "## Decisions\n- He sent " + falKey + " for images. [t1]\n"), true);
  assert.deepEqual(await filesHolding(dir, falKey), ["archive.jsonl", "checkpoint.json", "transcript.jsonl"], "before the rewrite all three files hold the value");

  const planned = transcript.plan();
  await transcript.rewrite(strike);
  assert.deepEqual(await filesHolding(dir, falKey), []);
  assert.deepEqual(await filesHolding(dir, "[saved as FAL_KEY]"), ["archive.jsonl", "checkpoint.json", "transcript.jsonl"]);
  for (const file of ["archive.jsonl", "checkpoint.json", "transcript.jsonl"]) assert.equal(await mode(join(dir, file)), 0o600, file);
  const view = await transcript.view();
  assert.ok(!JSON.stringify(view).includes(falKey));
  assert.equal(view.messages.length, 6, "no turn is lost");
  assert.equal(await transcript.commit(planned, "## Decisions\n- A summary written from the turns as they were, holding " + falKey + ". [t2]\n"), false,
    "a checkpoint written from the old turns is not accepted");
  assert.deepEqual(await filesHolding(dir, falKey), []);
  assert.deepEqual((await transcript.search("carried turn")).map(match => match.title), ["Turn 4 carried [saved as FAL_KEY]", "Turn 3 carried [saved as FAL_KEY]", "Turn 2 carried [saved as FAL_KEY]", "Turn 1 carried [saved as FAL_KEY]"]);

  const reopened = createTranscript({ dir, now: () => evening, limit: 20_000 });
  assert.deepEqual(await reopened.view(), view, "what a restart reads back is the rewritten conversation");
  await transcript.rewrite(text => text);
  assert.equal(await transcript.commit(transcript.plan(), "## Decisions\n- He saved a key for images. [t2]\n"), true, "compaction carries on from the rewritten turns");
});

test("a command is given a saved key in its environment under the key's own name and nowhere else, and what it prints comes back with every saved value replaced", async t => {
  const { run, ran, tools } = await workshop(t, { saved: { CLOUDFLARE_API_TOKEN: cloudflareToken, FAL_KEY: falKey } });
  assert.ok(tools().find(tool => tool.name === "site_command").description.endsWith(" Name saved keys in credentials to give them to the program as environment variables; you never see their values."));

  assert.deepEqual(await run("site_command", { program: "gh", args: ["api", "user"], credentials: ["CLOUDFLARE_API_TOKEN"] }),
    { exitCode: 0, class: "read", stdout: "signed in with [CLOUDFLARE_API_TOKEN]\n", stderr: "the image key on this Mac is [FAL_KEY]\n" });
  assert.equal(ran[0].env.CLOUDFLARE_API_TOKEN, cloudflareToken, "the program itself receives the real value");
  assert.equal("FAL_KEY" in ran[0].env, false, "a saved key that was not named is not given");
  assert.deepEqual(ran[0].args, ["api", "user"], "the value is never placed in the arguments");

  assert.deepEqual(await run("site_command", { program: "gh", args: ["api", "user"] }), { exitCode: 0, class: "read", stdout: "signed in with nothing\n", stderr: "the image key on this Mac is [FAL_KEY]\n" });
  assert.equal("CLOUDFLARE_API_TOKEN" in ran[1].env, false, "the next command starts without it");
  assert.equal("CLOUDFLARE_API_TOKEN" in process.env, false, "and the assistant's own environment never held it");
});

test("a command that names a key that is not saved, or a saved name that could steer a program, is refused before the program runs", async t => {
  const { run, ran } = await workshop(t, { saved: { CLOUDFLARE_API_TOKEN: cloudflareToken, GIT_SSH_COMMAND: "a made-up command line" } });
  assert.deepEqual(await run("site_command", { program: "gh", args: ["api", "user"], credentials: ["CLOUDFLARE_API_TOKEN", "STRIPE_KEY", "B2_APPLICATION_KEY"] }),
    { error: "No key is saved under STRIPE_KEY, B2_APPLICATION_KEY. See credential_list." });
  assert.deepEqual(await run("site_command", { program: "git", args: ["status"], credentials: ["GIT_SSH_COMMAND"] }),
    { error: "Only a saved name that ends in _KEY, _TOKEN, _SECRET, _PASSWORD or _ID can be given to a program, because other names can change how a program runs. Save it under such a name." });
  assert.deepEqual(await run("site_command", { program: "gh", args: ["api", "user"], credentials: Array.from({ length: 11 }, () => "CLOUDFLARE_API_TOKEN") }), { invalid: true }, "at most ten names");
  assert.deepEqual(await run("site_command", { program: "gh", args: ["api", "user"], credentials: ["cloudflare_api_token"] }), { invalid: true });
  assert.deepEqual(ran, [], "nothing was run");

  const base = await folder(t, "credentials-no-store");
  await mkdir(join(base, "bin"));
  await writeFile(join(base, "bin", "gh"), "", { mode: 0o755 });
  const without = createSites({ roots: { artifact: join(base, "artifacts"), site: join(base, "sites") }, folders: [join(base, "bin")], env: { HOME: base }, execute: async () => { ran.push("ran"); return { stdout: "", stderr: "" }; } })
    .tools({ state: {}, run: "conversation", ask: async () => true }).find(tool => tool.name === "site_command");
  assert.deepEqual(await without.run({ program: "gh", args: ["api", "user"], credentials: ["CLOUDFLARE_API_TOKEN"] }), { error: "No key is saved under CLOUDFLARE_API_TOKEN. See credential_list." });
  assert.deepEqual(ran, []);
});

test("the saved keys file cannot be read, listed or found by the file tools, and cannot be reached through a named folder or a command's arguments", async t => {
  const { base, data, home, run, ran, state } = await workshop(t, { saved: { FAL_KEY: falKey } });
  const keysFile = join(data, "credentials.json");
  assert.ok((await readFile(keysFile, "utf8")).includes(falKey));
  const files = Object.fromEntries(createFileTools({ home, protectedFolders: [data], execute: async () => ({ stdout: `${keysFile}\n${join(base, "plain.txt")}\n` }) }).map(tool => [tool.name, tool]));
  await writeFile(join(base, "plain.txt"), "Nothing secret.\n");
  await symlink(keysFile, join(base, "shortcut.json"));

  assert.deepEqual(await files.files_read.run({ path: keysFile }), { error: "That file holds credentials, so it is not read." });
  assert.deepEqual(await files.files_read.run({ path: join(base, "shortcut.json") }), { error: "That file holds credentials, so it is not read." }, "a link to it is followed and refused");
  assert.deepEqual(await files.files_list.run({ path: data }), { error: "That folder holds credentials, so it is not listed." });
  assert.deepEqual((await files.files_list.run({ path: base })).entries.map(entry => entry.name).sort(), ["bin", "home", "plain.txt"], "the data folder and the link into it are left out of its parent's listing");
  assert.deepEqual((await files.files_find.run({ query: "credentials", within: base })).matches.map(match => match.path), [join(base, "plain.txt")]);

  state.autonomy = { settings: { siteFolders: { everything: base, keys: data } } };
  assert.deepEqual(await run("site_file_read", { project: "keys", path: "credentials.json" }), { error: "There is no site project by that name. See site_project_list." }, "the data folder is never a folder the site tools work in");
  assert.match((await run("site_folder_add", { name: "saved-keys", path: data })).error, /belongs to the assistant itself/);
  assert.deepEqual(await run("site_file_read", { project: "everything", path: "data/credentials.json" }), { error: notWorkedIn });
  assert.deepEqual(await run("site_file_read", { project: "everything", path: "shortcut.json" }), { error: notWorkedIn });
  assert.deepEqual((await run("site_file_list", { project: "everything" })).files.map(file => file.path).filter(path => path.includes("credentials")), []);
  assert.deepEqual((await run("site_file_read", { project: "everything", path: "plain.txt" })).content, "Nothing secret.\n", "the rest of that folder still reads");

  for (const args of [["hash-object", "data/credentials.json"], ["hash-object", "shortcut.json"], ["hash-object", keysFile], ["hash-object", "--path=data/credentials.json"], ["add", "data"]]) {
    assert.deepEqual(await run("site_command", { project: "everything", program: "git", args }), { error: notWorkedIn }, args.join(" "));
  }
  assert.equal((await run("site_project_create", { name: "acme-landing", purpose: "site", kind: "static", about: "A landing page." })).created, "acme-landing");
  for (const args of [["hash-object", keysFile], ["hash-object", "../../data/credentials.json"], ["hash-object", `--path=${keysFile}`]]) {
    assert.match((await run("site_command", { project: "acme-landing", program: "git", args })).error, outside, args.join(" "));
    assert.match((await run("site_command", { program: "git", args })).error, outside, `with no project: ${args.join(" ")}`);
  }
  assert.deepEqual(ran, [], "no program was started for any of them");
  assert.deepEqual(await filesHolding(base, falKey), ["data/credentials.json"]);
});

test("image generation works with a saved FAL_KEY and no key in the settings file, from the moment the key is saved", async t => {
  const credentials = createCredentials({ dataDir: join(await folder(t, "credentials-images"), "data") });
  const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from("a made-up picture, not a real one")]);
  const made = "https://v3.fal.media/files/made-up/result.png";
  const keysSent = [];
  const request = async (url, options = {}) => {
    if (options.method !== "POST") return { ok: true, url, headers: new Headers({ "content-length": String(png.length) }), arrayBuffer: async () => new Uint8Array(png).buffer };
    keysSent.push(options.headers.Authorization);
    return { ok: true, status: 200, json: async () => ({ images: [{ url: made }] }) };
  };
  const [generate] = createImageTools({ key: "", credentials, request });
  const [fromSettings] = createImageTools({ key: "fal-settings-0123456789abcdef", credentials, request });
  const boat = { prompt: "A paper boat on a pond." };

  assert.deepEqual(await generate.run(boat), { error: noKey });
  assert.deepEqual(keysSent, [], "with no key anywhere nothing is sent");
  assert.deepEqual(await fromSettings.run(boat), { url: made, model: "fal-ai/nano-banana-pro" });
  await credentials.save("FAL_KEY", falKey);
  const result = await generate.run(boat);
  assert.deepEqual(result, { url: made, model: "fal-ai/nano-banana-pro" }, "the same tools work with no restart");
  assert.deepEqual(await fromSettings.run(boat), { url: made, model: "fal-ai/nano-banana-pro" });
  assert.deepEqual(keysSent, ["Key fal-settings-0123456789abcdef", `Key ${falKey}`, `Key ${falKey}`], "a saved key is used before the one in the settings file");
  await credentials.remove("FAL_KEY");
  assert.deepEqual(await generate.run(boat), { error: noKey }, "and a removed key stops them again");
  assert.ok(!JSON.stringify(result).includes(falKey));
});

test("an MCP server is connected with a saved key by its name, and giving both a key and a name is refused", async t => {
  const credentials = createCredentials({ dataDir: join(await folder(t, "credentials-servers"), "data") });
  await credentials.save("PAGES_KEY", pagesKey);
  const keysSent = [];
  const json = body => new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
  const request = async (url, init) => {
    const body = JSON.parse(init.body);
    keysSent.push(init.headers["x-api-key"]);
    if (init.headers["x-api-key"] !== pagesKey) return new Response("no", { status: 401 });
    if (body.method === "server/discover") return json({ jsonrpc: "2.0", id: body.id, result: { instructions: "Pages live here." } });
    return json({ jsonrpc: "2.0", id: body.id, result: { tools: [{ name: "searchPages", description: "Search pages by words.", inputSchema: { type: "object", properties: {} }, annotations: { readOnlyHint: true } }] } });
  };
  const servers = createServers({ request });
  const [add, , list] = serverTools(servers, credentials);
  const pages = { name: "Pages", url: "https://pages.example/mcp", keyHeader: "x-api-key" };

  assert.deepEqual(await add.run(add.schema.parse({ ...pages, key: "typed-key", credential: "PAGES_KEY" })), { error: "Give the key itself or the name of a saved one, not both." });
  assert.deepEqual(await add.run(add.schema.parse({ ...pages, credential: "NOTION_KEY" })), { error: "No key is saved under NOTION_KEY. See credential_list." });
  assert.equal(add.schema.safeParse({ ...pages, credential: "pages key" }).success, false);
  assert.deepEqual(keysSent, [], "a refused request reaches no server");
  assert.equal(add.describe({ ...pages, credential: "PAGES_KEY" }), "Connect the MCP server \"Pages\" at https://pages.example/mcp, using the saved key PAGES_KEY");

  const connected = await add.run(add.schema.parse({ ...pages, credential: "PAGES_KEY" }));
  assert.deepEqual([connected.connected, connected.tools, connected.reads], ["Pages", 1, ["pages__search_pages"]]);
  assert.ok(keysSent.length >= 2 && keysSent.every(sent => sent === pagesKey), "the saved value is what the server is sent");
  assert.deepEqual((await list.run({})).servers, [{ name: "Pages", kind: "remote", address: "https://pages.example/mcp", prefix: "pages__", tools: 1, usesKey: true }]);
  assert.ok(!JSON.stringify([connected, await list.run({})]).includes(pagesKey));
  assert.equal((await serverTools(createServers({ request }))[0].run({ ...pages, credential: "PAGES_KEY" })).error, "No key is saved under PAGES_KEY. See credential_list.", "without a store of saved keys a name finds nothing");
});
