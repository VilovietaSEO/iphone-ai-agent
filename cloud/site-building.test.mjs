import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdir, mkdtemp, readFile, readdir, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createAssistant } from "../assistant/create-assistant.mjs";
import { createMessagesWorker as createWorker } from "../imessage/create-messages-worker.mjs";
import { createFileTools } from "../adapters/local-files.mjs";
import { createAutonomy } from "../autonomy/create-autonomy.mjs";
import { createSites } from "./sites.mjs";
import { memoryStore } from "../adapters/memory-store.mjs";
import { createTranscript } from "../history/create-transcript.mjs";

const zone = "America/Denver";
const owner = "+15551234567";
const evening = Date.parse("2026-12-01T02:30:00Z");
const preview = "https://acme-landing-abc123.vercel.app";
const call = (name, args, id = name) => ({ tool_calls: [{ id, type: "function", function: { name, arguments: JSON.stringify(args) } }] });
const siteTools = seen => seen.tools.filter(name => name.startsWith("site_"));
const lastResult = seen => JSON.parse(seen.messages.at(-1).content);
const question = project => `May I use Vercel for the project ${project}? You can say yes for this project, yes always, or no.`;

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

async function household(t, { replies = [], withSites = true, withFiles = false } = {}) {
  const base = await realpath(await mkdtemp(join(tmpdir(), "aa-site-building-")));
  t.after(() => rm(base, { recursive: true, force: true }));
  const bin = join(base, "bin");
  await mkdir(bin);
  await mkdir(join(base, "home"));
  for (const name of ["git", "gh", "vercel", "netlify"]) await writeFile(join(bin, name), "", { mode: 0o755 });
  const ran = [];
  const sites = createSites({ roots: { artifact: join(base, "artifacts"), site: join(base, "sites") }, folders: [bin], env: { HOME: join(base, "home") },
    execute: async (file, args, options) => {
      ran.push({ file, args, cwd: options.cwd, shell: options.shell });
      return { stdout: args[0] === "whoami" ? "acme-team-owner\n" : `${preview}\n`, stderr: "" };
    } });
  const judged = [];
  const judge = async (kind, context) => {
    if (kind !== "go_ahead") return { fact: "fact", midturn: "add", announcement: "answer" }[kind] ?? null;
    judged.push(context);
    const [said, change] = context.split("\n\nThe change his assistant wants to make:\n");
    return /yes for this project/i.test(said) && /^Set site permission: Vercel, for the project [a-z-]+, allow$/.test(change) ? "go" : "ask_first";
  };
  const mcp = fakeVault();
  const store = memoryStore(mcp, { vault: "Private", path: "ea/state", owner, zone });
  await store.provision(5);
  const time = { now: evening };
  const seen = [];
  const complete = async (messages, tools) => {
    seen.push({ messages: structuredClone(messages), tools: tools.map(item => item.function.name) });
    return replies.shift();
  };
  const autonomy = createAutonomy({ mcp, vault: "Private", zone, playbooks: {}, now: () => time.now, dataDir: join(base, "data"), judge });
  await autonomy.start();
  const assistant = createAssistant({ mcp, statePath: "ea/state", complete, now: () => time.now, autonomy, judge, zone, ...(withSites ? { sites } : {}),
    ...(withFiles ? { files: createFileTools({ home: join(base, "home"), protectedFolders: [join(base, "data")] }) } : {}) });
  const sent = [];
  const transcript = createTranscript({ dir: join(base, "data"), now: () => time.now });
  const worker = createWorker({ store, assistant, now: () => time.now, zone, autonomy, acknowledgeAfterMs: 60_000, transcript, judge, send: async text => { sent.push(text); } });
  const settings = async () => (await store.load()).state.autonomy?.settings ?? {};
  const goal = async () => (await store.load()).state.autonomy.goals[0];
  return { base, ran, judged, store, worker, seen, sent, replies, settings, goal, deploys: () => ran.filter(item => item.args[0] === "deploy") };
}

const page = "<!doctype html>\n<title>Acme spring sale</title>\n<h1>Spring sale</h1>\n";
const deploy = (project, id) => call("site_command", { project, program: "vercel", args: ["deploy", "--yes"] }, id);
const loadBuilder = id => call("load_skill", { skill: "site-builder" }, id);
const grant = (project, id) => call("site_permission", { provider: "vercel", scope: { project }, allow: true }, id);

test("with the site-builder skill loaded the assistant builds a site, asks before the first deploy, and deploys once Alex says yes for this project", async t => {
  const home = await household(t, { replies: [
    loadBuilder("k1"),
    call("site_project_create", { name: "acme-landing", purpose: "site", kind: "static", about: "A landing page for Acme's spring sale." }, "c1"),
    call("site_file_write", { project: "acme-landing", path: "index.html", content: page }, "w1"),
    deploy("acme-landing", "d1"),
    { content: "The page is written. May I use Vercel for acme-landing? Yes for this project, yes always, or no." },
  ] });
  const { base, ran, judged, worker, seen, sent, replies, settings } = home;
  await worker.receive(6, "Build a landing page for Acme's spring sale and get a preview up.");
  assert.deepEqual(siteTools(seen[0]), [], "no site tool is offered until a skill that names them is in use");
  assert.ok(seen[0].tools.includes("connections_overview"), "the overview is offered from the first round, with no skill loaded");
  assert.ok(seen[0].tools.includes("page_preview_check"), "the page check is offered from the first round, so the rule to run it can always be followed");
  assert.match(seen[0].messages.filter(message => message.role === "system").map(message => String(message.content)).join("\n"), /not done until you have looked at it[\s\S]*page_preview_check[\s\S]*whatever the request says/, "the core text says to check every page");
  assert.deepEqual(siteTools(seen[1]), ["site_project_create", "site_project_list", "site_file_write", "site_file_edit", "site_file_read", "site_file_list", "site_file_grep", "site_file_delete",
    "site_file_fetch", "site_file_copy", "site_command", "site_repo_sync", "site_project_task", "site_local_preview", "site_program_add", "site_program_remove", "site_folder_add", "site_folder_remove", "site_connect", "site_connect_status", "site_program_list", "site_program_discover", "site_permission"]);
  assert.deepEqual(lastResult(seen[2]), { created: "acme-landing", purpose: "site", kind: "static" });
  assert.deepEqual(lastResult(seen[3]), { saved: "index.html", bytes: page.length });
  assert.equal(await readFile(join(base, "sites", "acme-landing", "index.html"), "utf8"), page);
  assert.deepEqual(await readdir(join(base, "sites", "acme-landing")), ["index.html"], "the project folder holds the site and nothing else");
  assert.deepEqual(lastResult(seen[4]), { needsPermission: { provider: "vercel", project: "acme-landing", question: question("acme-landing") } });
  assert.deepEqual(ran, [], "the first deploy ran nothing");
  assert.equal(judged.length, 1);
  assert.match(judged[0], /^What Alex just texted:\nBuild a landing page for Acme's spring sale and get a preview up\.\n\nThe change his assistant wants to make:\nRun in the site project acme-landing: vercel deploy --yes$/);
  assert.equal(sent.at(-1), "Assistant · The page is written. May I use Vercel for acme-landing? Yes for this project, yes always, or no.");
  assert.equal((await settings()).sitePermissions, undefined);

  replies.push(loadBuilder("k2"), grant("acme-landing", "p1"), deploy("acme-landing", "d2"), { content: `The preview is up: ${preview}` });
  await worker.receive(7, "Yes for this project.");
  assert.deepEqual(lastResult(seen[7]), { saved: true, permissions: { always: [], projects: { "acme-landing": ["vercel"] } } });
  assert.deepEqual(lastResult(seen[8]), { exitCode: 0, class: "outward", stdout: `${preview}\n`, stderr: "" });
  assert.deepEqual(ran, [{ file: join(base, "bin", "vercel"), args: ["deploy", "--yes"], cwd: join(base, "sites", "acme-landing"), shell: false }]);
  assert.deepEqual((await settings()).sitePermissions, { always: [], projects: { "acme-landing": ["vercel"] } }, "the grant is kept in the assistant's saved settings");
  assert.equal(sent.at(-1), `Assistant · The preview is up: ${preview}`);
});

test("in a goal the same deploy for a new project runs nothing and blocks the goal with the question, and the goal deploys after Alex's answer is recorded", async t => {
  const home = await household(t, { replies: [
    loadBuilder("k1"),
    call("goal_start", { title: "Bakers Guild page", objective: "A one-page site for the Bakers Guild with a Vercel preview address.", notes: "Nothing written yet.", text: "On it. I’ll text you the preview." }, "g1"),
    call("site_project_create", { name: "bakers-guild", purpose: "site", kind: "static", about: "A one-page site for the Bakers Guild." }, "c1"),
    call("site_file_write", { project: "bakers-guild", path: "index.html", content: page }, "w1"),
    call("site_connect_status", { service: "vercel" }, "s1"),
    deploy("bakers-guild", "d1"),
    call("goal_progress", { status: "blocked", notes: "The page is written in the project bakers-guild. The deploy needs his permission.", text: question("bakers-guild") }, "b1"),
  ] });
  const { base, judged, worker, seen, sent, replies, settings, goal, deploys } = home;
  await worker.receive(6, "Build a one-page site for the Bakers Guild in the background and put a preview on Vercel.");
  assert.deepEqual(sent, ["Assistant · On it. I’ll text you the preview."]);
  assert.deepEqual((await goal()).skills, ["site-builder"]);

  await worker.tick();
  await worker.autonomyTick();
  assert.deepEqual(siteTools(seen[2]), ["site_project_create", "site_project_list", "site_file_write", "site_file_edit", "site_file_read", "site_file_list", "site_file_grep", "site_file_delete",
    "site_file_fetch", "site_file_copy", "site_command", "site_repo_sync", "site_project_task", "site_local_preview", "site_connect_status", "site_program_list", "site_program_discover"], "a goal has the building tools and none that sign in, add a program or record permission");
  assert.deepEqual(lastResult(seen[5]), { service: "vercel", signedIn: true, account: "acme-team-owner" });
  assert.deepEqual(lastResult(seen[6]), { needsPermission: { provider: "vercel", project: "bakers-guild", question: question("bakers-guild") } });
  assert.deepEqual(deploys(), [], "nothing was deployed");
  assert.deepEqual(judged, [], "a background run never counts as Alex asking");
  assert.equal(await readFile(join(base, "sites", "bakers-guild", "index.html"), "utf8"), page, "writing the files needed no permission");
  assert.deepEqual((await settings()).siteAccounts, { vercel: "acme-team-owner" }, "what a background run learns about the account is kept");

  await worker.autonomyTick();
  assert.equal(sent.at(-1), `Assistant · ${question("bakers-guild")}`);
  const blocked = await goal();
  assert.equal(blocked.status, "blocked");
  assert.equal(await worker.autonomyTick(), null, "the goal waits for his answer");

  replies.push(loadBuilder("k2"), grant("bakers-guild", "p1"), call("goal_update", { id: blocked.id, action: "resume", answer: "Yes for this project." }, "u1"),
    { content: "Recorded. Carrying on with the Bakers Guild page." },
    deploy("bakers-guild", "d2"),
    call("goal_progress", { status: "done", notes: "Preview deployed.", text: `The Bakers Guild preview is up: ${preview}` }, "b2"));
  await worker.receive(7, "Yes for this project.");
  assert.deepEqual((await settings()).sitePermissions, { always: [], projects: { "bakers-guild": ["vercel"] } });
  assert.equal((await goal()).status, "active");
  await worker.tick();
  await worker.autonomyTick();
  assert.deepEqual(lastResult(seen.at(-1)), { exitCode: 0, class: "outward", stdout: `${preview}\n`, stderr: "" });
  assert.deepEqual(deploys().map(item => [item.args, item.cwd]), [[["deploy", "--yes"], join(base, "sites", "bakers-guild")]]);
  await worker.autonomyTick();
  assert.equal(sent.at(-1), `Assistant · The Bakers Guild preview is up: ${preview}`);
  assert.equal((await goal()).status, "done");
});

test("without the site tools switched on, loading the site-builder skill offers no site tool", async t => {
  const { worker, seen, sent } = await household(t, { withSites: false, replies: [loadBuilder("k1"), { content: "I can’t build sites on this Mac yet." }] });
  await worker.receive(6, "Build a landing page for Acme's spring sale.");
  assert.deepEqual(siteTools(seen[1]), []);
  assert.deepEqual(seen[1].tools.filter(name => name.startsWith("files_")), [], "and no file tool is offered unless the file tools were given");
  assert.ok(seen[1].tools.includes("view_image"), "the skill still loads, with the tools that exist");
  assert.equal(sent.at(-1), "Assistant · I can’t build sites on this Mac yet.");
});

test("the tools that find, list and read files on the Mac are offered in a conversation and in a background goal with no skill loaded", async t => {
  const fileTools = seen => seen.tools.filter(name => name.startsWith("files_"));
  const { base, worker, seen, sent, goal } = await household(t, { withFiles: true, replies: [
    call("files_read", { path: "~/notes.txt" }, "r1"),
    call("goal_start", { title: "Sort the notes", objective: "Say what is in the home folder.", notes: "The notes file says to call the bank.", text: "On it." }, "g1"),
    call("files_list", { path: "~" }, "l1"),
    call("goal_progress", { status: "done", notes: "Listed the home folder.", text: "Your home folder holds one file, notes.txt." }, "b1"),
  ] });
  await writeFile(join(base, "home", "notes.txt"), "Call the bank.\n");
  await mkdir(join(base, "home", ".ssh"));
  await worker.receive(6, "Read my notes file, then look through my home folder in the background.");
  assert.deepEqual(fileTools(seen[0]), ["files_find", "files_list", "files_read"]);
  assert.deepEqual(siteTools(seen[0]), [], "the site tools still wait for a skill that names them");
  assert.deepEqual(lastResult(seen[1]), { path: "~/notes.txt", page: 1, pages: 1, content: "Call the bank.\n" });
  assert.deepEqual(sent, ["Assistant · On it."]);

  await worker.tick();
  await worker.autonomyTick();
  assert.deepEqual(fileTools(seen[2]), ["files_find", "files_list", "files_read"], "a background goal has them too");
  assert.deepEqual(lastResult(seen[3]).entries.map(entry => entry.name), ["notes.txt"], "and the credential folder is left out there as well");
  await worker.autonomyTick();
  assert.equal(sent.at(-1), "Assistant · Your home folder holds one file, notes.txt.");
  assert.equal((await goal()).status, "done");
});
