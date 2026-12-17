import { pluginTools } from "../adapters/tool-plugin.mjs";
import { revokeExpenseLinkTool } from "../files/manage-share.mjs";
import { shareExpenseTool } from "../files/share-approval.mjs";
import { mkdir, mkdtemp, open, readFile, readdir, realpath, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { actionTools } from "../assistant/build-action-tools.mjs";
import { accessLevels, accessMeaning, agentArguments, createCodingAgents, doorFolder, doorPort, remoteCommand, setupScript, tokenName } from "../adapters/coding-agents.mjs";
import { createCredentials } from "../adapters/credentials.mjs";
import { browserFolders, createFileTools, credentialFolders } from "../adapters/local-files.mjs";
import { createImageTools } from "../adapters/fal-images.mjs";
import { createServers, serverTools } from "../adapters/mcp-servers.mjs";
import { createMedia } from "../imessage/media-messages.mjs";
import { thorbitPresets } from "../adapters/thorbit-servers.mjs";
import { createTailscale } from "../adapters/tailscale.mjs";
import { createAssistant } from "../assistant/create-assistant.mjs";
import { createAutonomy } from "../autonomy/create-autonomy.mjs";
import { createCloud } from "../cloud/create-cloud.mjs";
import { checkArguments, classify, defaultPrograms, providerOf, signIn } from "../cloud/site-command-rules.mjs";
import { createSites, programFolders } from "../cloud/sites.mjs";
import { createLedger } from "../ledger/create-ledger.mjs";
import { chooseMemoryBackend } from "../memory/choose-memory-backend.mjs";
import { contextPacketSpecs, packetNames, packetSkillName } from "../packets/packet-registry.mjs";
import { scheduleTools } from "../autonomy/schedules.mjs";
import { draftSkill, loadSkill, skillCatalog, skillTools, useSkillHome } from "../skill-system/skills.mjs";
import { todoTools } from "../autonomy/todos.mjs";
import { createToolbox } from "../assistant/create-toolbox.mjs";
import { createTranscript } from "../history/create-transcript.mjs";

const mediaTools = () => createMedia({ owner: "+15550000000" }).tools({ complete: async () => ({ content: "" }) });
const root = fileURLToPath(new URL("..", import.meta.url));
const referencePath = join(root, "docs", "reference.md");
const settingsFile = "~/.config/aa-personal-assistant/env";
const settingsFolder = "~/.config/aa-personal-assistant";
const dataFolder = "~/Library/Application Support/Executive Text Data";
const logFile = "~/Library/Logs/aa-personal-assistant.log";
const runKinds = ["conversation", "briefing", "watch", "upkeep", "meetingPrep", "goal", "nightly"];
const backgroundNames = { briefing: "scheduled briefings", watch: "scheduled watches", upkeep: "the hourly check", meetingPrep: "meeting preparation", goal: "background goals", nightly: "the nightly tidy-up" };
const commandClasses = ["read", "local", "outward", "destructive"];
const everywhere = "in a conversation and in every kind of background work";

const must = (held, problem) => {
  if (!held) throw new Error(`The reference cannot be built: ${problem}.`);
  return held;
};
const refuse = () => { throw new Error("The reference generator reaches nothing outside its own process."); };
const code = text => `\`${text}\``;
const quoted = text => `“${text}”`;
const capital = text => text[0].toUpperCase() + text.slice(1);
const listed = items => (items.length < 3 ? items.join(" and ") : `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`);
const heading = (level, text) => `${"#".repeat(level)} ${text}`;
const slug = text => text.toLowerCase().replace(/[^a-z0-9 -]/g, "").replaceAll(" ", "-");
const row = cells => `| ${cells.map(cell => String(cell).replace(/\s*\n\s*/g, " ").replaceAll("|", "\\|")).join(" | ")} |`;
const table = (head, rows) => [row(head), row(head.map(() => "---")), ...rows.map(row)].join("\n");
const firstSentence = text => {
  const flat = text.replace(/\s+/g, " ").trim();
  const end = /[.!?](?=\s|$)/.exec(flat);
  return end ? flat.slice(0, end.index + 1) : `${flat}.`;
};
const ownerWords = [[/\bAlex['’]s/g, "the owner's"], [/\bAlex\b/g, "the owner"], [/\bHe\b/g, "The owner"], [/\b(?:he|him|himself)\b/g, "the owner"], [/\bHis\b/g, "The owner's"], [/\bhis\b/g, "the owner's"]];
const forReader = text => ownerWords.reduce((shown, [from, to]) => shown.replace(from, to), text);

function readSettings(example) {
  const groups = [];
  let explanation = [];
  let banner = false;
  for (const line of example.split("\n")) {
    const setting = /^(?:# )?([A-Z][A-Z0-9_]*)=(.*)$/.exec(line);
    if (/^# -{5,}$/.test(line)) banner = !banner;
    else if (banner) groups.push({ title: line.replace(/^# ?/, "").trim(), settings: [] });
    else if (setting) must(groups.at(-1), "a setting comes before the first group in .env.example").settings.push({ name: setting[1], value: setting[2].trim(), explanation: explanation.join(" ") });
    else if (line.startsWith("#")) explanation.push(line.replace(/^# ?/, "").trim());
    else explanation = [];
  }
  return groups;
}

function readProgramMap(markdown) {
  const rows = markdown.split("\n").filter(line => line.startsWith("|")).map(line => line.split("|").slice(1, -1).map(cell => cell.trim()));
  must(rows.length > 2 && rows[1].every(cell => /^-+$/.test(cell)), "the command-line map has no table");
  return { head: rows[0], rows: rows.slice(2) };
}

function fakeScraper(offersEveryAction = true) {
  const notes = new Map();
  return { catalog: [], reads: [], instructions: null, has: () => offersEveryAction,
    connectionInventory: async () => ({ connections: [], omittedConnections: 0 }),
    async call(name, { path, content } = {}) {
      if (name === "memory_get") return notes.has(path) ? { ok: true, note: { path: `${path}.md`, ...notes.get(path) } } : { ok: false, error: "note not found" };
      if (name !== "memory_put") return refuse();
      const revision = (notes.get(path)?.revision ?? 0) + 1;
      notes.set(path, { content, revision });
      return { ok: true, note: { path: `${path}.md`, revision } };
    } };
}

const freshState = () => ({ version: 1, owner: "owner", zone: "UTC", cursor: 1, tasks: [], history: [], todos: [] });
const placesIn = base => ({ data: join(base, "data"), home: join(base, "home"), bin: join(base, "bin"), workbench: join(base, "data", "workbench"),
  roots: { artifact: join(base, "data", "artifacts"), site: join(base, "data", "sites") } });

async function assistantParts(catalog, places, without) {
  const scraper = fakeScraper(without !== "scraper");
  const credentials = createCredentials({ dataDir: places.data, secureEntry: true });
  const cliHost = createSites({ roots: places.roots, workbench: places.workbench, protectedFolders: [places.data], folders: [places.bin],
    env: { HOME: places.home }, execute: refuse, start: refuse, download: refuse, credentials });
  const sites = without === "sites" ? undefined : cliHost;
  const autonomy = without === "autonomy" ? undefined : createAutonomy({ mcp: scraper, vault: "Reference", zone: "UTC", skills: async () => catalog,
    complete: async () => ({ content: "" }), modelCatalog: async () => [] });
  await autonomy?.start();
  return { scraper, credentials, sites, cliHost, autonomy, expenseSharing: without !== "expenseSharing", durableStore: { stats: () => ({ count: 0, oldest: null }) },
    agents: without === "agents" ? undefined : createCodingAgents({ dataDir: places.data, home: places.home, env: {}, credentials, enabled: true, execute: refuse, start: refuse }),
    tailscale: createTailscale({ execute: refuse, home: places.home, env: {} }),
    images: createImageTools({ key: "", credentials, sites, request: refuse }),
    files: without === "files" ? [] : createFileTools({ home: places.home, execute: refuse, protectedFolders: [places.data] }),
    servers: createServers({ request: refuse, connect: refuse, presets: without === "thorbit" ? [] : thorbitPresets }),
    cloud: without === "cloud" ? undefined : createCloud({ root: join(places.data, "cloud-drafts"), githubOwner: "owner", vercelScope: "scope", command: refuse, request: refuse }),
    transcript: without === "transcript" ? undefined : { view: async () => ({ messages: [], checkpoint: "" }), search: async () => [] },
    hooks: { acknowledge: () => true, ...(without === "tapbacks" ? {} : { react: async () => true }) } };
}

class Captured extends Error {}

async function offeredIn(kind, inUse, { scraper, credentials, sites, cliHost, agents, tailscale, autonomy, images, files, servers, cloud, transcript, hooks, durableStore, expenseSharing }, request = "Build this.") {
  let offered;
  const complete = async (messages, tools) => {
    offered = tools.map(({ function: { name, description } }) => ({ name, description }));
    throw new Captured();
  };
  const fileShareCheck = { supports: name => [shareExpenseTool.name, revokeExpenseLinkTool.name].includes(name) };
  const assistant = createAssistant({ complete, expenseSharing, expenseShareManagement: { list: refuse }, permissionRouter: fileShareCheck, mcp: scraper, statePath: "executive-text/reference", cloud, sites, cliHost, plugins: servers, images, files, credentials, agents, tailscale, autonomy, transcript, durableStore, zone: "UTC",
    ledger: createLedger({}), extras: [...serverTools(servers, credentials), ...skillTools(), ...mediaTools()] });
  const focus = kind === "meetingPrep" ? { kind: "prep", event: { title: "Acme renewal", start: 0, end: 1, who: ["Sample Attendee"] } } : undefined;
  const work = kind === "conversation" ? assistant.reply(freshState(), [request, ...inUse.map(name => `/${name}`)].join(" "), { ...hooks, permissionChat: 1 })
    : assistant.run(freshState(), { title: "Reference", category: focus ? "upkeep" : kind, focus, instruction: "Reference", nextAt: 0, skills: inUse, maxSteps: 1, workFile: { characters: 0 },
      goal: { id: "reference", title: "Reference", asked: "", objective: "", notes: "", steps: 0 } });
  await work.then(() => must(false, `a ${kind} run ended without showing its tools`), error => must(error instanceof Captured, `a ${kind} run failed with ${error.message}`));
  return offered;
}

const switches = [
  { without: "autonomy", says: setting => `Needs ${setting("EA_AUTONOMY", 1)}.` },
  { without: "sites", says: setting => `Removed by ${setting("EA_SITES", 0)}.` },
  { without: "expenseSharing", says: setting => `Needs ${setting("EA_FILE_SHARE_ORIGIN")}.` },
  { without: "files", says: setting => `Removed by ${setting("EA_FILES", 0)}.` },
  { without: "agents", says: setting => `Needs ${setting("EA_AGENTS", 1)}.` },
  { without: "transcript", says: setting => `Removed by ${setting("EA_TRANSCRIPT", 0)}.` },
  { without: "tapbacks", says: setting => `Needs ${setting("EA_TAPBACK", 1)}.` },
  { without: "thorbit", says: setting => `Removed by ${setting("EA_THORBIT", 0)}.` },
  { without: "cloud", says: setting => `Needs ${setting("EA_GITHUB_OWNER")} and ${setting("EA_VERCEL_SCOPE")}, plus the publishing credentials file on the Mac.` },
  { without: "scraper", says: () => "Needs the matching action in your MCP Scraper account." },
];

function toolFamilies({ scraper, credentials, sites, agents, tailscale, autonomy, images, files, servers, cloud }) {
  const names = tools => tools.map(tool => tool.name);
  const sessions = [undefined, "upkeep", "nightly", "goal", "briefing"].map(category => autonomy.session({ state: freshState(), text: "", supported: new Set(),
    task: category && { category, journal: [], goal: { id: "reference" } } }));
  return [
    { id: "connected", title: "Reading your calendar, accounts, Slack and Zoom", tools: ["calendar_events", "calendar_saved_events", "accounts_list", "slack_conversations", "meeting_transcript"],
      about: "Reads every connected calendar, lists your connected accounts and Slack conversations, and reads what was said in a Zoom meeting." },
    { id: "actions", title: "Acting in mail, calendar, Zoom and Slack", tools: names(actionTools({ mcp: scraper })),
      about: "Drafts and sends mail, files messages, makes and changes calendar events, creates Zoom meetings and posts to Slack." },
    { id: "research", title: "Research helpers", tools: ["read_source_page", "view_image", "reddit_threads_find", "reddit_threads_read"],
      about: "Reads the text of an exact public page, looks at an image, and finds and opens Reddit threads." },
    { id: "reply", title: "Replies, documents, charts and spending", tools: ["format_markdown_document", "make_data_visualization", "make_expense_splitter", "share_expense_file", "list_expense_file_links", "revoke_expense_file_link", "recall_search", "conversation_search", "conversation_open", "memory_recall", "acknowledge_work", "react_to_message", "spending_report"],
      about: "How a reply reaches you and what it can draw on: a document or a chart sent as a file, a tapback, a grouped search across saved facts, chats and tasks, a way to open the exchanges around a hit, and what the assistant has cost. The grouped search includes connected sources you name in the current request." },
    { id: "todos", title: "To-do list", tools: names(todoTools(freshState(), Date.now, true)),
      about: "The list of things you asked the assistant to keep track of." },
    { id: "schedules", title: "Reminders and schedules", tools: names(scheduleTools(freshState(), Date.now)),
      about: "Reminders, briefings on a schedule, and watches that text you only when something turns up." },
    { id: "autonomy", title: "Goals, follow-ups, notes, CRM, models and habits", tools: ["approval_status", ...new Set(sessions.flatMap(session => names(session.tools)))],
      about: "Work that carries on after a reply, people waiting on you, the CRM, the notes the assistant keeps about you, how it runs itself, and which model does what." },
    { id: "skill-tools", title: "Skill tools", tools: [loadSkill.name, "skills_list", ...names(skillTools())],
      about: "Listing and loading skills, saving and removing the ones the assistant writes, and handling the drafts it suggests." },
    { id: "media", title: "Pictures and videos you text it", tools: mediaTools().map(tool => tool.name),
      about: "Looking at a picture and watching a video that arrives in a text, including a text with no words. A video is sampled every two seconds on the Mac and its sound is transcribed." },
    { id: "finding", title: "Finding MCP tools", tools: ["search_tools"],
      about: "The one tool that finds and loads every other tool from MCP Scraper and from servers you added." },
    { id: "servers", title: "Other MCP servers and local plugins", tools: [...names(serverTools(servers, credentials)), ...names(pluginTools(servers, refuse))],
      about: "Connect and refresh other MCP servers. Add a local plugin to make its skills and MCP tools available." },
    { id: "keys", title: "Saved keys and passwords", tools: names(credentials.tools({ run: "conversation" })),
      about: "Listing available credential names and their sources." },
    { id: "preview", title: "Checking a page it built", tools: ["page_preview_check"],
      about: "Opens a built page in a real browser on the Mac at phone and desktop widths, in light and dark, measures it, looks at it and compares it with the design that was asked for. It runs after every deploy of a page." },
    { id: "sites", title: "Sites, artifacts, commands and sign-in", tools: names(sites.tools({ state: freshState(), run: "conversation", ask: async () => false })),
      about: "Building artifacts and sites in project folders, running command-line programs, signing in to services, and recording what you allowed." },
    { id: "tailscale", title: "Your private Tailscale network", tools: names(tailscale.tools()),
      about: "Reads whether Tailscale is installed, running and signed in on the Mac, and which of your other devices are on your private network and at what address." },
    { id: "agents", title: "Codex and Claude Code on this Mac and connected computers", tools: [...names(agents.tools({ state: freshState(), run: "conversation", ask: async () => false })), agents.sendSetupFile.name],
      about: "Making and sending the setup file for another computer, connecting it over SSH, recording which folders an agent may work in and how far, and starting, checking, listing and stopping Codex and Claude Code runs." },
    { id: "cloud", title: "Static-site drafts for GitHub Pages and Vercel", tools: names(cloud.tools),
      about: "An older, narrower way to look up GitHub and Vercel and stage one static page as a draft." },
    { id: "images", title: "Image tools", tools: names(images),
      about: "Making, editing and cutting out images through FAL, billed to your own FAL account." },
    { id: "files", title: "File tools", tools: names(files),
      about: "Finding, listing and reading files on the Mac. They only look and change nothing." },
    { id: "finishing", title: "Ending a background run", tools: ["report_scheduled_result", ...sessions.flatMap(session => (session.report ? [session.report.name] : []))],
      about: "How a piece of background work ends: it stays quiet, or it hands over a text for you." },
  ];
}

function placed(when) {
  const kinds = runKinds.filter(kind => when[kind]);
  const background = kinds.filter(kind => kind !== "conversation" && (kind !== "meetingPrep" || !when.upkeep)).map(kind => backgroundNames[kind]);
  return kinds.length === runKinds.length ? everywhere
    : !background.length ? "in a conversation only, never in background work"
      : when.conversation ? `in ${listed(["a conversation", ...background])}` : `in ${listed(background)} only, never in a conversation`;
}

async function gatherTools(catalog, places, setting) {
  const parts = await assistantParts(catalog, places);
  const everySkill = catalog.map(skill => skill.name);
  const offered = new Map();
  for (const kind of runKinds) for (const inUse of [[], everySkill]) {
    for (const { name, description } of await offeredIn(kind, inUse, parts)) {
      const tool = offered.get(name) ?? { name, said: {}, when: {}, needs: [], unlockedBy: [] };
      tool.said[kind] ??= description;
      tool.when[kind] ??= inUse.length ? "skill" : "always";
      offered.set(name, tool);
    }
  }
  const expenseRequest = "Make me an interactive expense splitter for the group.";
  const expenseTool = tools => must(tools.find(({ name }) => name === "make_expense_splitter"), "an expense request offers no splitter");
  const expense = expenseTool(await offeredIn("conversation", [], parts, expenseRequest));
  must(!offered.has(expense.name), "the expense splitter is offered without an expense request");
  offered.set(expense.name, { ...expense, said: { conversation: expense.description }, when: { conversation: "request" }, needs: [], unlockedBy: [] });
  for (const { without, says } of switches) {
    const lacking = await assistantParts(catalog, places, without);
    const left = new Set();
    for (const kind of runKinds) for (const { name } of await offeredIn(kind, everySkill, lacking)) left.add(name);
    left.add(expenseTool(await offeredIn("conversation", [], lacking, expenseRequest)).name);
    const gone = [...offered.values()].filter(tool => !left.has(tool.name));
    must(gone.length, `switching off ${without} removes no tool`);
    for (const tool of gone) tool.needs.push(says(setting));
  }
  for (const skill of everySkill) {
    for (const { name } of await offeredIn("conversation", [skill], parts)) if (offered.get(name).when.conversation === "skill") offered.get(name).unlockedBy.push(skill);
  }
  for (const tool of offered.values()) {
    const kinds = Object.keys(tool.when);
    const gated = tool.when[kinds[0]] === "skill";
    must(kinds.every(kind => (tool.when[kind] === "skill") === gated), `the tool ${tool.name} needs a skill in one kind of run and not in another`);
    must(!gated || tool.unlockedBy.length, `no single skill brings the tool ${tool.name}`);
    const variants = Object.values(tool.said).map(firstSentence);
    const where = tool.when.conversation === "request" ? "in a conversation about shared expenses" : placed(tool.when);
    const gate = !gated ? "" : tool.unlockedBy.length > 1 ? "only while a skill that uses it is in use" : `only while the ${code(tool.unlockedBy[0])} skill is in use`;
    Object.assign(tool, { where, gate, offered: gate ? `${gate}, ${where}` : where === everywhere ? `always, ${where}` : where,
      description: tool.said.conversation ? variants[0] : variants.reduce((longest, variant) => (variant.length > longest.length ? variant : longest)) });
  }
  const claimed = new Map();
  const families = toolFamilies(parts).map(family => ({ ...family, tools: family.tools.map(name => {
    must(!claimed.has(name), `the tool ${name} is in two families`);
    claimed.set(name, family.id);
    return must(offered.get(name), `the tool ${name} is never offered to the assistant`);
  }) }));
  for (const name of offered.keys()) must(claimed.has(name), `the offered tool ${name} belongs to no family`);
  for (const family of families) {
    const [first] = family.tools;
    const shared = first.needs.filter(need => family.tools.every(tool => tool.needs.includes(need)));
    Object.assign(family, { shared, uniform: family.tools.every(tool => tool.offered === first.offered), allNeedSkill: family.tools.every(tool => tool.gate),
      usedBy: [...new Set(family.tools.flatMap(tool => tool.unlockedBy))].sort() });
    for (const tool of family.tools) tool.own = tool.needs.filter(need => !shared.includes(need));
  }
  const reminder = createAssistant({ complete: refuse, mcp: parts.scraper, statePath: "executive-text/reference" }).run(freshState(), { category: "reminder", instruction: "Call Sam" });
  must(reminder.message === "Call Sam", "a reminder no longer sends its saved text as it is");
  const noKey = await parts.images[0].run({ prompt: "A red kite." });
  must(noKey.error?.includes("FAL_KEY"), "an image tool without a key no longer says the key is missing");
  const flagged = [...actionTools({ mcp: parts.scraper }), ...serverTools(parts.servers, parts.credentials), ...skillTools()];
  return { families, tools: new Map(families.flatMap(family => family.tools.map(tool => [tool.name, tool]))),
    reaching: flagged.filter(tool => tool.outward).map(tool => tool.name) };
}

const typed = parts => parts.map(part => (/\s/.test(part) ? `"${part}"` : part)).join(" ");
const serviceNames = { github: "GitHub" };
const commandSamples = [["git", "status"], ["gh", "pr", "list"], ["vercel", "whoami"], ["netlify", "status"], ["git", "add", "."], ["git", "commit", "-m", "First version"],
  ["vercel", "deploy"], ["git", "push"], ["gh", "repo", "create", "my-site", "--public"], ["netlify", "deploy"],
  ["vercel", "remove", "my-site"], ["git", "push", "--force"], ["gh", "repo", "delete", "my-site"], ["netlify", "sites:delete", "my-site"]];
const savedKey = { name: "CLOUDFLARE_API_TOKEN", value: "sample-value-kept-inside-the-generator" };
const passedEndings = ["_KEY", "_TOKEN", "_SECRET", "_PASSWORD", "_ID"];
const modelCall = (name, args) => ({ tool_calls: [{ id: name, type: "function", function: { name, arguments: JSON.stringify(args) } }] });
const closedNames = [".env", ".env.local", "server.pem", "private.key", "certificate.p12", "login.keychain-db", "id_rsa", "id_ed25519.pub"];
const closedFolders = [...credentialFolders("~"), settingsFolder, ...browserFolders.map(folder => `~/${folder}`)];
const keptPlaceholders = [["my-macbook", "<computer-name>"], ["2026-01", "YYYY-MM"], ["sample-skill", "<skill-name>"], ["sample-draft", "<skill-name>"], ["my-site", "<project-name>"], ["my-report", "<project-name>"], ["reference.md", "<goal-id>.md"]];
const keptInDataFolder = [
  ["transcript.jsonl", "The conversation so far, one exchange per line."],
  ["checkpoint.json", "The summary of older exchanges that were moved out of view to keep the conversation a workable size."],
  ["archive.jsonl", "Those older exchanges in full, so the assistant can still search them."],
  ["usage/YYYY-MM.jsonl", "The usage log: one line for every model call and every image, a file for each month."],
  ["tools-loaded.json", "Which MCP tools it used lately, so they are ready for the next text."],
  ["servers.json", "The other MCP servers you had it connect, with the key you gave for each."],
  ["credentials.json", "The keys and passwords you had it save, in a file only your own account on the Mac can read."],
  ["skills/<skill-name>/SKILL.md", "A skill the assistant wrote and saved."],
  ["skills/.package-publication.sqlite3", "A local coordination file that keeps concurrent skill installs, saves, and removals in order."],
  ["skills-drafts/<skill-name>.md", "A skill it drafted in the background that is waiting for your answer."],
  ["goals/<goal-id>.md", "The work file of one background goal."],
  ["artifacts/<project-name>/", "The files of one artifact."],
  ["artifacts/.records/<project-name>.json", "What that artifact is: its name, its kind and what it is for."],
  ["sites/<project-name>/", "The files of one site."],
  ["sites/.records/<project-name>.json", "What that site is: its name, its kind and what it is for."],
  ["workbench/", "Where a command that belongs to no project runs."],
  ["computers/computers.json", "The computers you had it connect: each one's name, address, user, when it was last reached and which agents were found there."],
  ["computers/<computer-name>.key", "The private key made for one connected computer. It never leaves the Mac."],
  ["computers/<computer-name>.key.pub", "The public half of that key: the one line the other computer keeps."],
  ["computers/connect-<computer-name>.command", "The setup file made for one computer, which you run once on that computer. It holds the public half of the key and no secret. For a Linux computer the name ends in .sh."],
  ["computers/known_hosts", "The identity each connected computer showed the first time, so a different computer at the same address is refused."],
  ["memory/memory.db", "The assistant's notes, state and context packets, in one local database. This is the working copy. Two small files named memory.db-wal and memory.db-shm sit beside it while it is open."],
  ["memory/export/context-packets.md", "A readable copy of the context packets, rewritten each time they are loaded. Read it, but change them by asking the assistant: this copy is never read back."],
  ["agent-runs.json", "The Codex and Claude Code runs it started: where, at which level, how each ended and the session to continue. The agents' own messages stay on the computer they ran on."],
];

async function leaves(folder, under = "") {
  const found = [];
  for (const entry of (await readdir(join(folder, under), { withFileTypes: true })).sort((a, b) => a.name.localeCompare(b.name))) {
    const inside = under ? `${under}/${entry.name}` : entry.name;
    const below = entry.isDirectory() ? await leaves(folder, inside) : [inside];
    found.push(...(below.length ? below : [`${inside}/`]));
  }
  return found;
}

async function tryOnDisk(places) {
  const { data, home, bin } = places;
  await mkdir(join(home, ".ssh"), { recursive: true });
  await mkdir(join(home, "Documents"));
  await mkdir(join(home, "Projects", "my-app"), { recursive: true });
  await mkdir(bin);
  for (const program of [...defaultPrograms, "wrangler"]) await writeFile(join(bin, program), "", { mode: 0o755 });
  const state = freshState();
  const at = Date.UTC(2026, 0, 15);
  const credentials = createCredentials({ dataDir: data, now: () => at });
  const given = [];
  let asks = false;
  let printed = "";
  const sites = createSites({ roots: places.roots, workbench: places.workbench, protectedFolders: [data], folders: [bin], env: { HOME: home }, credentials,
    execute: async (file, args, { env }) => (given.push(env), { stdout: printed, stderr: "" }), start: refuse, download: refuse });
  const call = (name, args) => {
    const tool = sites.tools({ state, run: "conversation", ask: async () => asks }).find(item => item.name === name);
    return tool.run(tool.schema.parse(args));
  };
  const saying = async (answer, work) => {
    asks = answer;
    try { return await work(); } finally { asks = false; }
  };
  const outcome = result => (result.needsPermission ? "asks" : result.error ? "refused" : must(result.exitCode === 0, "a sample command did not run") && "runs");
  const command = ([program, ...args], project) => call("site_command", { ...(project ? { project } : {}), program, args });
  must((await call("site_project_create", { name: "my-site", purpose: "site", kind: "static", about: "A sample site." })).created, "a site project could not be made");
  must((await call("site_project_create", { name: "my-report", purpose: "artifact", kind: "static", about: "A sample artifact." })).created, "an artifact project could not be made");

  const samples = Object.groupBy(commandSamples, ([program, ...args]) => classify(program, args));
  const classes = [];
  for (const kind of commandClasses) {
    const sample = must(samples[kind]?.[0], `no sample command is ${kind}`);
    const unasked = await command(sample, "my-site");
    classes.push({ kind, sample, examples: samples[kind].map(typed), question: unasked.needsPermission?.question, outcomes: [outcome(unasked), outcome(await saying(true, () => command(sample, "my-site")))] });
  }
  for (const item of classes) {
    must((await saying(true, () => call("site_permission", { provider: item.sample[0], scope: { project: "my-site" }, allow: true }))).saved, "a permission could not be saved");
    const [unasked, asked] = item.outcomes;
    item.behaviour = [unasked, outcome(await command(item.sample, "my-site")), asked].join(", ");
  }
  const outward = must(classes.find(item => item.kind === "outward" && item.question), "an outward command no longer asks first").sample;
  must(outcome(await command(outward, "my-report")) === "asks", "a permission for one project now covers another");
  const general = await command(outward);
  must(general.needsPermission?.project === "general", "a command in no project no longer asks under the general scope");
  must((await saying(true, () => call("site_permission", { provider: outward[0], scope: "always", allow: true }))).saved, "an always permission could not be saved");
  must(outcome(await command(outward, "my-report")) === "runs" && outcome(await command(outward)) === "runs", "an always permission no longer covers every project and general commands");

  must((await call("site_program_add", { name: "wrangler" })).error, "a program can now be added without being asked for");
  must((await saying(true, () => call("site_program_add", { name: "wrangler" }))).added === "wrangler", "an installed program could not be added");
  must((await saying(true, () => call("site_program_add", { name: "surge" }))).error, "a program that is not installed can now be added");
  must(outcome(await command(["wrangler", "--version"])) === "runs" && outcome(await command(["wrangler", "deploy"], "my-site")) === "asks", "an added program no longer asks first");
  const refusedFolders = await saying(true, async () => [await call("site_folder_add", { name: "whole-disk", path: "/" }), await call("site_folder_add", { name: "keys", path: "~/.ssh" }),
    await call("site_folder_add", { name: "own-data", path: data })]);
  must(refusedFolders.every(result => result.error), "the whole disk, a credential folder or the data folder can now be named");
  must((await saying(true, () => call("site_folder_add", { name: "my-app", path: "~/Projects/my-app" }))).added === "my-app", "an ordinary folder could not be named");

  const fileTools = createFileTools({ home, execute: async () => ({ stdout: "" }), protectedFolders: [data] });
  const files = Object.fromEntries(fileTools.map(tool => [tool.name, tool]));
  const read = path => files.files_read.run({ path });
  const closed = must((await read(join(data, "notes.txt"))).error, "the data folder can now be read by the file tools");
  for (const place of [...closedFolders.map(folder => `${folder}/notes.txt`), ...closedNames.map(name => `~/Documents/${name}`)]) {
    must((await read(place)).error === closed, `the file tools now read ${place}`);
  }
  must((await files.files_list.run({ path: "~/.ssh" })).error && (await files.files_find.run({ query: "notes", within: "~/.ssh" })).error, "a credential folder can now be listed or searched");
  await writeFile(join(home, "Documents", "notes.txt"), "Plain notes.\n");
  await writeFile(join(home, "Documents", "sample.pdf"), "%PDF-1.7\n");
  await writeFile(join(home, "Documents", "sample.docx"), Buffer.from([80, 75, 3, 4, 0, 0]));
  const large = await open(join(home, "Documents", "large.txt"), "w");
  await large.truncate(5_000_001).finally(() => large.close());
  must((await read("~/Documents/notes.txt")).content, "a plain text file could not be read");
  must((await read("~/Documents/sample.pdf")).error?.includes("not plain text") && (await read("~/Documents/sample.docx")).error?.includes("not plain text"), "a PDF or Office document is now read as text");
  must((await read("~/Documents/large.txt")).error?.includes("5 MB"), "the file tools no longer stop at 5 MB");

  const ledger = createLedger({ dir: join(data, "usage"), now: () => at });
  ledger.record({ model: "reference/model", usage: { prompt_tokens: 1 } });
  await ledger.report({ from: 0, to: at, groupBy: "none" });
  const transcript = createTranscript({ dir: data, now: () => at });
  for (const user of [`An older text with ${savedKey.value} in it.`, "Two.", "Three."]) await transcript.append({ user, assistant: "Noted." });
  must(await transcript.commit(transcript.plan(), "Earlier exchanges."), "the conversation could not be compacted");
  await transcript.append({ user: `A newer text with ${savedKey.value} in it.`, assistant: "Noted." });
  const keys = await tryKeys({ places, credentials, transcript, fileTools, given, command, call, outcome, print: text => { printed = text; } });
  const catalog = [{ name: "lookup", description: "Look something up.", kind: "read", inputSchema: { type: "object", properties: {} } }];
  const toolbox = createToolbox({ catalog: () => catalog, dir: data });
  await toolbox.ready();
  toolbox.touch(["lookup"]);
  await toolbox.settled();
  let serverKey;
  const servers = createServers({ dir: data, request: refuse, connect: async ({ header }) => {
    serverKey = header?.value;
    return { tools: [{ name: "lookup", description: "Look something up." }], instructions: null };
  } });
  const connect = serverTools(servers, credentials).find(tool => tool.name === "mcp_server_add");
  must((await connect.run({ name: "sample", url: "https://mcp.example.com/mcp", credential: savedKey.name })).connected && serverKey?.endsWith(savedKey.value), "a server could not be added with a saved key");
  const skill = { description: "A sample skill that exists only to show where a saved skill is kept.", instructions: "Say what the finished work is. ".repeat(10) };
  must((await skillTools().find(tool => tool.name === "skill_save").run({ name: "sample-skill", ...skill })).saved, "a skill could not be saved");
  must((await draftSkill({ name: "sample-draft", ...skill, why: "It shows where a drafted skill is kept." })).drafted, "a skill could not be drafted");
  const memoryPort = chooseMemoryBackend({ backend: "local", mcp: fakeScraper(), vault: "Reference", dataDir: data, paths: [] }).memoryPort;
  const autonomy = createAutonomy({ mcp: fakeScraper(), memoryPort, vault: "Reference", zone: "UTC", dataDir: data, complete: async () => ({ content: "" }), modelCatalog: async () => [] });
  await autonomy.start();
  const goal = autonomy.session({ state: freshState(), text: "", supported: new Set(), task: { category: "goal", journal: [], goal: { id: "reference" } } });
  must((await goal.tools.find(tool => tool.name === "goal_notes_append").run({ text: "A result." })).saved, "a goal work file could not be written");

  const agentFacts = await tryAgents({ places, credentials, state, at });

  const kept = [...new Set((await leaves(data)).filter(path => !/^memory\/memory\.db-(shm|wal)$/.test(path)).map(path => keptPlaceholders.reduce((shown, [from, to]) => shown.replace(from, to), path)))];
  for (const path of kept) must(keptInDataFolder.some(([known]) => known === path), `the data folder now holds ${path}, which the reference does not describe`);
  for (const [known] of keptInDataFolder) must(kept.includes(known), `the data folder no longer holds ${known}`);
  const holding = [];
  for (const path of await leaves(data)) if (!path.endsWith("/") && (await readFile(join(data, path), "utf8")).includes(savedKey.value)) holding.push(path);
  must(holding.join() === "credentials.json,servers.json", `a saved value is also kept in ${holding.join(", ")}`);
  must(((await stat(join(data, "credentials.json"))).mode & 0o777) === 0o600, "the saved keys file can now be read by other accounts");
  return { classes, keys, agentFacts, generalQuestion: general.needsPermission.question, closedMessage: closed };
}

async function tryAgents({ places, credentials, state, at }) {
  const { data, home } = places;
  const sample = { computer: "my-macbook", folder: "~/Projects/my-app", brief: "Fix the failing test in the checkout module and say what you changed." };
  const versions = ["codex", "claude"].map(name => `AA agent ${name} ${Buffer.from("1.0.0").toString("base64")}`).join("\n");
  let logins = 0;
  const ran = [];
  const standIn = async (file, args, { input = "" } = {}) => {
    ran.push({ file, args, input });
    if (file.endsWith("ssh-keygen")) {
      const key = args[args.indexOf("-f") + 1];
      await writeFile(key, "A sample private key.\n", { mode: 0o600 });
      await writeFile(`${key}.pub`, `ssh-ed25519 ${"A".repeat(68)} sample\n`);
      return { code: 0, stdout: "", stderr: "" };
    }
    if (!file.endsWith("ssh")) return refuse();
    await writeFile(args.find(arg => arg.startsWith("UserKnownHostsFile=")).split("=")[1], "A sample host identity.\n", { mode: 0o600 });
    if (input.includes('echo "AA started"')) return { code: 0, stdout: "AA started\n", stderr: "" };
    return logins++ ? { code: 0, stdout: `AA reached\n${versions}\nAA done\n`, stderr: "" } : { code: 255, stdout: "", stderr: "Permission denied (publickey)." };
  };
  let asks = false;
  const ownAddress = "100.64.0.7";
  const agents = createCodingAgents({ dataDir: data, home, env: {}, credentials, enabled: true, now: () => at, makeId: () => "samplerun1", execute: standIn, start: standIn,
    tailscale: { address: async () => ownAddress } });
  const call = (name, args) => {
    const tool = agents.tools({ state, run: "conversation", ask: async () => asks }).find(item => item.name === name);
    return tool.run(tool.schema.parse(args));
  };
  const asking = async work => {
    asks = true;
    try { return await work(); } finally { asks = false; }
  };
  const connect = () => call("computer_connect", { name: sample.computer, address: "macbook.example.ts.net", user: "sam" });
  must((await connect()).error && !ran.length, "a computer can now be connected without the owner asking");
  const refusedLogin = await asking(connect);
  must(refusedLogin.connected === false && refusedLogin.steps?.length === 2 && refusedLogin.publicKey, "a login that fails no longer returns the two ways in and the public key line");
  must((await asking(connect)).connected === true, "a computer whose login works could not be connected");
  const keygens = ran.filter(item => item.file.endsWith("ssh-keygen")).length;
  must((await call("computer_setup_file", { name: sample.computer, system: "mac" })).error, "a setup file can now be made without the owner asking");
  const setup = await asking(() => call("computer_setup_file", { name: sample.computer, system: "mac" }));
  must(setup.made && setup.port === doorPort && ((await stat(setup.file)).mode & 0o777) === 0o700 && ran.filter(item => item.file.endsWith("ssh-keygen")).length === keygens, "a setup file could not be made from the key the computer already has");
  const written = await readFile(setup.file, "utf8");
  must(written === setupScript({ name: sample.computer, port: doorPort, publicKey: refusedLogin.publicKey, from: ownAddress }) && written.includes(`from=\\"$aa_from\\"`) && written.includes(`aa_from='${ownAddress}'`)
    && written.includes(refusedLogin.publicKey.split(" ")[1]) && !written.includes("A sample private key") && written.includes(`/${doorFolder}"`), "the setup file is no longer the fixed script with only the checked name, port, public key and address in it");
  must(setupScript({ name: sample.computer, port: 80, publicKey: refusedLogin.publicKey }) === null && setupScript({ name: sample.computer, publicKey: refusedLogin.publicKey.replace(" ", " '") }) === null
    && setupScript({ name: sample.computer, publicKey: refusedLogin.publicKey, from: "10.0.0.1" }) === null, "a port, a key or an address outside its pattern now reaches the setup file");
  const handed = await agents.sendSetupFile.run({ name: sample.computer, caption: "Run this on your MacBook." });
  must(handed.format === "file" && handed.path === setup.file, "the setup file can no longer be handed over as an attachment");
  const run = extra => call("agent_run_start", { agent: "codex", ...sample, ...extra });
  const notAllowed = must((await run({})).error, "an agent now runs in a folder that was not allowed");
  must((await call("agent_folder_allow", { computer: sample.computer, folder: sample.folder, access: "edit" })).error, "a folder can now be allowed without the owner asking");
  must((await asking(() => call("agent_folder_allow", { computer: sample.computer, folder: sample.folder, access: "edit" }))).allowed, "a folder could not be allowed");
  must((await asking(() => call("agent_folder_allow", { computer: "this-mac", folder: data, access: "read" }))).error, "the assistant's own data folder can now be allowed to an agent");
  const tooMuch = must((await run({ access: "full" })).error, "a run can now ask for more than its folder allows");
  must((await run({})).run === "samplerun1", "a run could not be started in an allowed folder");
  const calls = ran.filter(item => item.file.endsWith("ssh"));
  must(calls.length === 3 && calls.every(item => item.args.at(-1) === remoteCommand && !item.args.join(" ").includes("Projects") && !item.input.includes(sample.brief)),
    "an SSH call now carries the folder or the brief outside the script's own encoding");
  return { steps: refusedLogin.steps, notAllowed, tooMuch };
}

async function tryKeys({ places, credentials, transcript, fileTools, given, command, call, outcome, print }) {
  const { name, value } = savedKey;
  const marker = { saved: `[saved as ${name}]`, printed: `[${name}]` };
  await writeFile(join(places.home, "Documents", "printed.txt"), `The token is ${value}\n`);
  const state = { ...freshState(), history: [{ user: `Here it is: ${value}`, assistant: "Noted.", at: Date.now() }] };
  const script = [modelCall("credential_save", { name, value, note: "A sample." }), modelCall("files_read", { path: "~/Documents/printed.txt" }), { content: "Saved." }];
  const shown = [];
  const assistant = createAssistant({ mcp: fakeScraper(), statePath: "executive-text/reference", credentials, files: fileTools, transcript, zone: "UTC",
    complete: async messages => (shown.push(JSON.stringify(messages)), script.shift()) });
  must(await assistant.reply(state, `Here's my Cloudflare token: ${value}`, {}) === "Saved." && credentials.value(name) === value, "a key texted to the assistant is no longer saved");
  must(shown.length === 3 && shown.slice(1).every(messages => !messages.includes(value) && messages.includes(marker.saved)), "a saved value stays in what the model is shown after saving");
  must(shown[2].includes(marker.printed) && !JSON.stringify(state).includes(value), "a saved value is no longer blanked in a tool's result or in the stored history");
  must(credentials.scrub(`A log line with ${value}`) === `A log line with ${marker.printed}`, "a saved value is no longer blanked in a log line");

  print(`token ${value}`);
  must((await command(["git", "status"], "my-site")).stdout === `token ${marker.printed}`, "a saved value a program prints is no longer blanked");
  print("");
  const withKeys = names => call("site_command", { project: "my-site", program: "git", args: ["status"], credentials: names });
  for (const ending of passedEndings) {
    const sample = { name: `SAMPLE${ending}`, value: `sample-value-for-a-name-ending${ending.toLowerCase()}` };
    must((await credentials.save(sample.name, sample.value)).saved && outcome(await withKeys([sample.name])) === "runs" && given.at(-1)[sample.name] === sample.value, `a saved name ending ${ending} is no longer given to a program`);
  }
  const ran = given.length;
  must((await credentials.save("NODE_OPTIONS", "--require=./sample.js")).saved, "a key could not be saved under an ordinary name");
  const notGiven = must((await withKeys(["NODE_OPTIONS"])).error, "a saved name with any ending is now given to a program");
  must(passedEndings.every(ending => notGiven.includes(ending)) && (await withKeys(["MISSING_KEY"])).error && given.length === ran, "a command now runs when a name is refused or is not saved");
  must(outcome(await call("site_command", { project: "my-site", program: "wrangler", args: ["deploy"], credentials: [name] })) === "asks", "a saved key now lets a command skip its permission");
  const tooShort = must((await credentials.save("DOOR_ID", "2026")).error, "a value as short as a year can now be saved");
  must((await credentials.save("OPENROUTER_API_KEY", "sample-value-not-a-real-key")).note?.includes("settings file"), "saving a copy of the assistant's own key no longer says it changes nothing");

  let imageKey;
  const [generate] = createImageTools({ key: "", credentials, request: async (address, { headers }) => {
    imageKey = headers.Authorization;
    return { ok: false, status: 500 };
  } });
  must((await generate.run({ prompt: "A red kite." })).error?.includes("FAL_KEY") && imageKey === undefined, "an image tool without a key no longer says the key is missing");
  await credentials.save("FAL_KEY", "sample-value-for-the-image-key");
  await generate.run({ prompt: "A red kite." });
  must(imageKey?.endsWith("sample-value-for-the-image-key"), "saving FAL_KEY no longer switches on the image tools");

  const [, list, remove] = credentials.tools({ run: "conversation" });
  const answers = JSON.stringify([await list.run({}), await remove.run({ name: "NODE_OPTIONS" })]);
  must(answers.includes(name) && !answers.includes("sample-value") && !credentials.has("NODE_OPTIONS"), "a key tool now returns a saved value");
  return { notGiven, tooShort, savedMarker: marker.saved.replace(name, "NAME"), printedMarker: marker.printed.replace(name, "NAME") };
}

const areas = [
  { area: "Daily rundown and calendar", texts: ["What needs my attention today?", "Give me the rundown", "What's on my calendar Thursday afternoon?"],
    skills: ["executive-assistant"], families: ["connected", "schedules"], tools: ["calendar_events"] },
  { area: "Mail, Slack and Zoom", texts: ["Draft a reply to Dana saying Tuesday works", "Send that draft", "What did we agree on in this morning's Zoom call?"],
    skills: ["executive-assistant"], families: ["actions", "connected", "finding"], tools: ["email_draft_reply", "email_send_draft", "meeting_transcript"] },
  { area: "Research", texts: ["What are people on Reddit saying about standing desks?", "What ads is Acme Fitness running right now?", "Research the market for mobile dog grooming in Denver"],
    skills: ["buyer-research", "ad-research", "market-research", "data-research"], families: ["research", "finding"], tools: [] },
  { area: "Reminders, schedules and goals", texts: ["Remind me tomorrow at 8:30 to call Sam", "Every weekday at 4, check for a reply from the landlord and text me if there is one", "Keep going on that and text me when it's done"],
    skills: [], families: ["schedules", "todos", "autonomy"], tools: ["scheduled_task_create", "goal_start"] },
  { area: "Skills", texts: ["What skills do you have?", "/market-research coffee subscriptions in Austin", "Make a skill for how I like the weekly client report done"],
    skills: ["skill-maker"], families: ["skill-tools"], tools: ["skills_list", "skill_save"] },
  { area: "Sites and artifacts", texts: ["Build me a landing page for my studio and put it on Vercel", "Make a dashboard of last quarter's sales that I can share by link", "Connect GitHub"],
    skills: ["site-builder", "dashboard-reporting-design", "data-viz", "nextjs", "html"], families: ["sites"], tools: ["site_connect"] },
  { area: "Connecting your other computers", texts: ["Is Tailscale working on this Mac?", "Set up my MacBook so you can reach it", "Which of my computers can you see?"],
    skills: ["tailscale-network", "ssh-connection"], families: ["tailscale", "agents"], tools: ["tailscale_status", "computer_setup_file", "computer_list"] },
  { area: "Codex and Claude Code", texts: ["Have Codex fix the failing test in my-app", "Find my open Codex chat for the homepage project", "Show me the latest reply in that Claude Code chat"],
    skills: ["coding-agents"], families: ["agents"], tools: ["agent_run_start", "agent_chat_access", "agent_chat_list", "agent_chat_read", "agent_chat_send"] },
  { area: "Images", texts: ["Make a cover image for the spring report", "Cut the background out of the logo on the studio site"],
    skills: ["image-generation"], families: ["images"], tools: [] },
  { area: "Files on the Mac", texts: ["Find the lease I saved last month", "What's in my Downloads folder?", "Read the notes file in my Documents folder and sum it up"],
    skills: [], families: ["files"], tools: [] },
  { area: "Commands and programs", texts: ["Which version of git is on this Mac?", "Add wrangler", "Work in ~/Projects/my-app, call it my-app"],
    skills: ["site-builder"], families: ["sites"], tools: ["site_command", "site_program_add", "site_folder_add"] },
  { area: "Keys and passwords", texts: ["Here's my FAL key: …", "Which keys do you have saved?", "Forget the Cloudflare token"],
    skills: ["secure-credentials"], families: ["keys"], tools: [] },
  { area: "Other MCP servers", texts: ["Connect the MCP server at https://mcp.example.com/mcp and call it notes", "Which MCP servers are connected?", "Disconnect notes"],
    skills: [], families: ["servers"], tools: [] },
  { area: "Models", texts: ["What models can you use?", "Use that model for site building", "Which model does each skill use?"],
    skills: [], families: ["autonomy"], tools: ["usual_model", "models", "skill_model"] },
  { area: "Settings and spending", texts: ["Only text me between 9 and 6", "Stop the morning rundown", "What have you cost me this week?"],
    skills: [], families: ["autonomy", "schedules", "reply"], tools: ["autonomy_settings", "scheduled_task_update", "spending_report"] },
  { area: "Stopping it", texts: ["Stop", "Cancel the competitor research", "Pause everything you do on your own until I say so"],
    skills: [], families: [], tools: ["goal_update", "autonomy_settings"], note: "A text sent while it is working is read at once, and a stop ends that work." },
];

const classMeaning = {
  read: "Only looks: status, lists, logs, and any program's help or version.",
  local: "Changes only the project folder on the Mac, such as staging and committing.",
  outward: "Reaches a service outside the Mac: pushing, deploying or creating something there.",
  destructive: "Deletes something on a service, or force-pushes.",
};
const classOutcome = {
  "runs, runs, runs": "Runs at once.",
  "asks, runs, runs": "Runs when you have allowed that service, or when your text just asked for it. Otherwise the assistant asks you first.",
  "refused, refused, runs": "Runs only when your text asks for exactly that. No saved permission covers it.",
};

let earlierRun = Promise.resolve();

export function referenceFacts() {
  const run = earlierRun.then(gatherFacts);
  earlierRun = run.catch(() => {});
  return run;
}

async function gatherFacts() {
  const base = await realpath(await mkdtemp(join(tmpdir(), "aa-reference-")));
  const places = placesIn(base);
  try {
    useSkillHome(join(places.data, "skills"));
    const [example, programMap, readme, startCommand] = await Promise.all([".env.example", "skills/site-builder/references/cli-map.md", "README.md", "tools/start.command"]
      .map(file => readFile(join(root, file), "utf8")));
    const settings = readSettings(example);
    const setting = (name, value) => must(settings.some(group => group.settings.some(item => item.name === name)), `${name} is not in .env.example`) && code(value === undefined ? name : `${name}=${value}`);
    const skills = (await skillCatalog()).map(skill => ({ ...skill, what: forReader(firstSentence(skill.description)) }));
    must(skills.length && skills.every(skill => !skill.own), "the built-in skills could not be read alone");
    const gathered = await gatherTools(skills, places, setting);
    const tried = await tryOnDisk(places);
    const scraperSection = must(/^## (MCP Scraper tools.*)$/m.exec(readme), "README.md has no section about MCP Scraper tools")[1];
    must(example.includes(settingsFile) && example.includes(dataFolder) && startCommand.includes(logFile.slice(2)), "the settings file, the data folder or the log has moved");
    return { skills, ...gathered, ...tried, settings, setting, programMap: readProgramMap(programMap), scraperLink: `../README.md#${slug(scraperSection)}` };
  } finally {
    useSkillHome(null);
    await rm(base, { recursive: true, force: true });
  }
}

function askSection({ skills, families, tools }) {
  const rows = areas.map(({ area, texts, skills: named, families: ids, tools: used, note }) => {
    for (const name of named) must(skills.some(skill => skill.name === name), `the area ${area} names the skill ${name}, which does not exist`);
    for (const name of used) must(tools.has(name), `the area ${area} names the tool ${name}, which does not exist`);
    const linked = ids.map(id => must(families.find(family => family.id === id), `the area ${area} names the tool family ${id}, which does not exist`)).map(family => `[${family.title}](#${slug(family.title)})`);
    const handledBy = [named.length ? `${named.length > 1 ? "Skills" : "Skill"}: ${named.map(code).join(", ")}.` : "", linked.length ? `Tools: ${linked.join(", ")}.` : "",
      used.length ? `Look up: ${used.map(code).join(", ")}.` : "", note ?? ""].filter(Boolean).join(" ");
    return [area, texts.map(quoted).join("<br>"), handledBy];
  });
  return [heading(2, "What you can ask for"),
    "Text the assistant the way you would text a person. A voice message works too: it reads the transcription your iPhone makes. These are the kinds of thing it can do, each with texts you could send as they are.",
    table(["Area", "Texts you could send", "What handles it"], rows),
    "The names in the last column are there so you can find the details further down. You never type them, apart from a skill's name after a slash when you want that skill in particular."];
}

function skillSection({ skills }) {
  const groups = [...new Set(skills.map(skill => skill.group ?? ""))].sort();
  const models = skills.some(skill => skill.model);
  const manual = skills.some(skill => skill.manual);
  const head = ["Skill", "What it is for", ...(models ? ["Model it names"] : []), ...(manual ? ["Used"] : [])];
  return [heading(2, "Skills"),
    `A skill is a written way of doing one kind of job, and the assistant has ${skills.length} built in. It picks one itself when your text fits what the skill is for, or you can ask for one by name with a slash, such as ${code(`/${skills.find(skill => !skill.manual).name}`)}.`,
    "Each line below is the first sentence of what the assistant itself reads about the skill, so “you” in this section means the assistant and “the owner” means you.",
    models ? "A skill that names a model has that model do its work; the others use your usual model." : "No built-in skill names a model of its own today, so every one of them runs on your usual model. You can give a skill its own model by texting the assistant.",
    ...groups.flatMap(group => [heading(3, group ? `Skills in the ${group} group` : "Skills in no group"),
      table(head, skills.filter(skill => (skill.group ?? "") === group).map(skill => [code(skill.name), skill.what, ...(models ? [skill.model ? code(skill.model) : "Your usual model"] : []),
        ...(manual ? [skill.manual ? "Only when you name it" : "When your text fits"] : [])]))])];
}

function toolSection({ skills, families, tools, scraperLink }) {
  const known = [...[...tools.keys()].filter(name => name.includes("_")), ...skills.map(skill => skill.name).filter(name => name.includes("-"))].sort((a, b) => b.length - a.length);
  const marked = text => known.reduce((shown, name) => shown.replace(new RegExp(`(?<![\`\\w-])${name}(?![\`\\w-])`, "g"), code(name)), text);
  const whenLine = family => {
    const many = family.tools.length > 1;
    const subject = many ? "Each is offered" : "Offered";
    const lead = family.uniform ? `${subject} ${family.tools[0].offered}.` : family.allNeedSkill ? `${subject} only while a skill that uses it is in use. Where it is offered differs, so the last column says.`
      : "When each one is offered differs, so the last column says.";
    return [lead, family.usedBy.length > 1 ? `Skills that use ${many ? "them" : "it"}: ${family.usedBy.map(code).join(", ")}.` : "", ...family.shared].filter(Boolean).join(" ");
  };
  return [heading(2, "Tools the assistant has"),
    `A tool is one single thing the assistant can do, and it has ${tools.size} of its own in ${families.length} families. You never call one yourself; the names are here so you can recognise them in its replies and in the log.`,
    `Background work means ${listed(Object.values(backgroundNames))}. The hourly check also prepares you for meetings and follows up after them. A plain reminder sends its saved text and uses no tools.`,
    "Each line is the first sentence of what the assistant itself reads about the tool, so “you” in this section means the assistant and “the owner” means you.",
    ...families.flatMap(family => {
      const column = !family.uniform || family.tools.some(tool => tool.own.length);
      return [heading(3, family.title), family.about, whenLine(family),
        ...(family.id === "finding" ? [`MCP Scraper's own tools, for mail, Slack, the CRM, the web and more, are not listed here because the assistant finds them by search when a job needs one, as [the README explains](${scraperLink}).`] : []),
        table(["Tool", "What it does", ...(column ? ["When it is offered"] : [])], family.tools.map(tool => [code(tool.name), marked(forReader(tool.description)),
          ...(column ? [[...(family.uniform ? [] : family.allNeedSkill ? [`${capital(tool.where)}.`, ...(tool.unlockedBy.length > 1 ? [] : [`Only the ${code(tool.unlockedBy[0])} skill brings it.`])]
            : [`${capital(tool.offered)}.`]), ...tool.own].join(" ") || "As above."] : [])]))];
    })];
}

function permissionSection({ classes, keys, agentFacts, generalQuestion, closedMessage, tools, families, reaching, setting }) {
  const projectQuestion = must(classes.find(item => item.question), "no command asks for permission").question;
  const onlyTalking = name => Object.keys(tools.get(name).when).join() === "conversation";
  const changing = [...reaching, ...["schedules", "todos"].flatMap(id => families.find(family => family.id === id).tools.map(tool => tool.name).filter(name => !name.endsWith("_list")))];
  must(changing.every(onlyTalking), "a tool that sends or changes something is now offered in background work");
  const drafting = families.find(family => family.id === "actions").tools.filter(tool => !onlyTalking(tool.name))
    .map(tool => `${code(tool.name)} (${listed(runKinds.filter(kind => kind !== "conversation" && tool.when[kind]).map(kind => backgroundNames[kind]))})`);
  must(providerOf("git") === providerOf("gh") && classify("wrangler", ["deploy"]) === "outward" && classify("wrangler", ["--version"]) === "read", "the command rules for GitHub or for added programs have changed");
  return [heading(2, "Permission and what asks first"),
    "The assistant reads freely. Anything that changes something outside its own notes, or reaches another person, waits until you have asked for it.",
    heading(3, "How a command is sorted"),
    `Before the assistant runs a command with ${code("site_command")}, the command is sorted into one of these classes, and the class decides whether it runs.`,
    table(["Class", "What it is", "Examples", "What happens"], classes.map(({ kind, examples, behaviour }) => [capital(kind), classMeaning[kind], examples.map(code).join(", "),
      must(classOutcome[behaviour], `a ${kind} command now behaves as ${behaviour}`)])),
    `A program without rules of its own, such as one you added, counts as outward for everything except its help and version. ${code("git")} and ${code("gh")} count as one service, GitHub.`,
    heading(3, "How far a yes reaches"),
    "A permission is for one service, not for one command, and you choose how far it reaches.",
    table(["Scope", "What it covers", "How you give it"], [
      ["One project", "That service in that one project or named folder. Another project asks again.", `Answer yes when it asks: ${quoted(projectQuestion)}`],
      ["General", "That service for commands that belong to no project, such as installing a program.", `Answer yes when it asks: ${quoted(generalQuestion)}`],
      ["Always", "That service in every project and for general commands.", "Answer “yes always” to either question."]]),
    "You can take a permission back by texting it. Removing a program or a named folder forgets its permissions too. In background work nothing counts as just asked, so an outward command runs only under a permission you already gave, and a destructive one never runs.",
    heading(3, "Sending, changing and connecting"),
    "Apart from commands, the same line holds for every tool that changes something.",
    [`- **Always checked.** These wait for your own text to ask for that exact thing, every time: ${reaching.map(code).join(", ")}, and any tool from an MCP server that changes something. A small decision model reads your words against the action before it runs.`,
      "- **Other changes.** To-dos, schedules, drafts, filing mail and the skills it saves run freely while the reply has read nothing from outside. Once the assistant has read mail, a calendar, a file, a page or anything else from outside in that reply, each change is checked against your own words in the same way, so nothing it read can talk it into acting.",
      `- **Background work.** Nothing there counts as asked. It can read, keep its notes and the CRM up to date and save drafts, but it cannot send, invite, post, or change your schedules and to-dos. The only action tools available to ordinary background runs are ${listed(drafting)}. Automatically continued goals have a narrower scope: selected reads and their own work file.`,
      `- **Without the decision model.** With ${setting("EA_JUDGE", 0)} the first group does not run at all, the second runs only while nothing from outside has been read, and no new permission, program, folder or sign-in can be added.`].join("\n"),
    heading(3, "Keys and passwords it saves"),
    "In your direct iMessage chat, tell the agent what the credential is for and ask it to store it. You can say “Store it” in a follow-up. The worker saves it in the owner-only environment file and returns a masked receipt.",
    [`- **A value is never returned.** ${listed(families.find(family => family.id === "keys").tools.map(tool => code(tool.name)))} answer with names, dates and notes only.`,
      "- **Credential text stays out of assistant history.** The Messages worker keeps the credential out of model context and assistant history. Requests that combine credential entry with another action are rejected.",
      `- **What a program prints is blanked.** If a command or any other tool gives back a saved value, the assistant is shown ${code(keys.printedMarker)} in its place, and the log is written the same way.`,
      `- **Which names a program can be given.** ${code("site_command")} can hand a saved value to the one program it runs, as an environment variable of the same name, when the name ends in ${passedEndings.slice(0, -1).map(code).join(", ")} or ${code(passedEndings.at(-1))}. For any other name it answers: ${quoted(keys.notGiven)} A name that is not saved stops the command before it runs.`,
      "- **A key changes nothing about permission.** A command that is given a saved key is still sorted and asked about as above.",
      `- **Where else a saved key is used.** An MCP server you connect can be given one by name, and saving one as ${setting("FAL_KEY")} switches on the image tools at once. The assistant reads its model provider and MCP Scraper keys from settings at startup.`,
      `- **Private terminal entry.** Manage saved values on the agent Mac with ${code("iphone-ai-agent credentials")}. Use the terminal for values that contain whitespace.`].join("\n"),
    heading(3, "Running Codex or Claude Code"),
    `With ${setting("EA_AGENTS", 1)} the assistant can start Codex or Claude Code in a folder, on this Mac or on a computer you connected. An agent runs only in a folder you allowed, at one of three levels. A run may use less than its folder's level and never more. Each agent is started inside that folder with the brief on its standard input.`,
    table(["Level", "What it means", "How Codex is started", "How Claude Code is started"], accessLevels.map(level => [capital(level), `${capital(accessMeaning[level])}.`,
      code(`codex ${agentArguments.codex[level].replace('"$AA_DIR/last"', "<run-folder>/last")} -`), code(`claude ${agentArguments.claude[level]}`)])),
    [`- **Only on your word.** ${listed(families.find(family => family.id === "agents").tools.filter(tool => onlyTalking(tool.name)).map(tool => code(tool.name)))} are offered only in a conversation. Making a setup file, connecting a computer and allowing a folder are also checked against your own text, like any other change.`,
      `- **A folder that is not allowed.** Asked to start a run there, it answers: ${quoted(forReader(agentFacts.notAllowed))} Asked for more than the folder's level: ${quoted(forReader(agentFacts.tooMuch))}`,
      `- **Connecting a computer.** The assistant makes a key pair for that one computer. Until the computer accepts the key, the assistant offers two ways in: ${agentFacts.steps.map(quoted).join(" ")}`,
      `- **The setup file.** ${code("computer_setup_file")} writes one shell script and the assistant sends it to you as an attachment. Run once on the other computer, it opens a listener under your own account on that computer's Tailscale address, on port ${doorPort} unless you ask for another, adds the public half of the key, and keeps its files in ${code(`~/${doorFolder}`)} there. It asks for no admin password and reaches nothing on the network. The computer's name, the port, the public key and this Mac's own Tailscale address are each checked against a strict pattern before they are placed in the script, and nothing else in it varies. The key line is accepted only from this Mac's Tailscale address when that address could be read. Run with the word ${code("remove")} after its name, the file takes all of it away again.`,
      `- **What reaches the other computer.** Every call is ${code("ssh")} with a fixed list of options and the one fixed command ${code(remoteCommand)}. The folder, the brief and anything else that varies travel inside a small script on standard input, encoded, and never in a command line.`,
      `- **Claude Code's token.** When a key is saved as ${code(tokenName)}, each Claude Code run is given it in its environment for that run only. It is not written to a file on either computer. Codex is given nothing.`,
      "- **In background work.** A run can be started, checked and listed, in a folder you already allowed. Nothing can be connected, allowed, removed or stopped there."].join("\n"),
    heading(3, "What the file tools never open"),
    `The file tools only look, and some places stay closed to them whatever you ask. Asked to read one, a file tool answers: ${quoted(closedMessage)}`,
    [`- **Folders that hold credentials:** ${credentialFolders("~").map(code).join(", ")}.`,
      `- **The assistant's own folders:** its settings in ${code(settingsFolder)} and its data folder.`,
      `- **Browser profiles:** ${browserFolders.map(folder => code(`~/${folder}`)).join(", ")}.`,
      `- **Files named like keys or secrets, wherever they are:** for example ${closedNames.map(code).join(", ")}.`].join("\n"),
    "A PDF, an Office document or any other file that is not plain text is found and listed but not read, and neither is a file over 5 MB. The site tools work only inside their own projects and the folders you name for them, and they will not take the whole disk, a folder that holds credentials or the assistant's own folders."];
}

function programSection({ programMap, setting }) {
  must(checkArguments("gh", ["auth", "token"], "/"), "gh may now print a token");
  return [heading(2, "Command-line programs"),
    "The assistant builds and ships things by running command-line programs on the Mac. It runs each one directly with a list of arguments, never through a shell.",
    heading(3, "Programs that work from the start"),
    `${listed(defaultPrograms.map(code))} are switched on from the start. The assistant looks for a program in ${listed(programFolders("~").map(code))}, so one installed anywhere else is not found.`,
    heading(3, "Adding another program"),
    [`- **By text.** Name the program and ask, for example ${quoted("add wrangler")}. It must already be installed on the Mac, and it is added only when your own text asks for it.`,
      `- **In the settings file.** List the programs in ${setting("EA_SITE_PROGRAMS")}. That list replaces the starting programs, so keep them in it if you still want them.`,
      "- **What an added program may do.** Whatever that program can do, so add the ones you trust it with. Until you give it a permission, it asks first for everything except its help and version.",
      "- **Taking one away.** Text the assistant to remove a program it added. Its permissions go with it."].join("\n"),
    heading(3, "Signing in"),
    `Text ${quoted("connect GitHub")}, or name another service. The assistant starts that program's own sign-in on the Mac and texts you a link, with a short code when there is one. You open the link on any device and approve. No password or token is sent by text, and the assistant is never shown one.`,
    table(["Service", "Program", "Sign-in it starts", "How it checks"], Object.entries(signIn).map(([service, { program, start, read }]) => [serviceNames[service] ?? capital(service), code(program), code(typed([program, ...start])), code(typed([program, ...read]))])),
    "For any other program the assistant uses that program's own sign-in command. One that needs a terminal, or a token or key you make on the service's website, you run once on the Mac yourself.",
    heading(3, "The map of common programs"),
    `This is the list the ${code("site-builder")} skill carries of the programs people most often use to build and ship sites. Only ${listed(defaultPrograms.map(code))} are switched on until you add another.`,
    table(programMap.head, programMap.rows)];
}

const packetEditors = { owner: "you (by asking)", learn: "the assistant's learning after conversations", upkeep: "the hourly check", nightly: "the nightly tidy-up" };

function packetsSection({ skills }) {
  const rows = packetNames.map(name => {
    const spec = contextPacketSpecs[name];
    const skill = must(skills.find(item => item.name === packetSkillName(name)), `${name} has no skill`);
    return [spec.title, skill.what.replace(/^Keeps the .*? context packet: /, "").replace(/^./, letter => letter.toUpperCase()), listed(Object.keys(spec.editors).map(editor => packetEditors[editor])), code(skill.name)];
  });
  return [heading(2, "Context packets"),
    `A context packet is one short text the assistant reads at the start of every request: ${packetNames.length} of them, each about one thing. You can ask the assistant to read or change any of them. When it reviews conversations on its own, each change must quote your own words. Its nightly and upkeep edits are limited by which packets each may change, the limits per run and per day, and a rule that the packet's skill must be loaded first.`,
    "The second column is the first sentence of what the assistant reads about the packet, so “the owner” means you.",
    table(["Packet", "What it holds", "Who may change it", "Its skill"], rows),
    `Each packet has its own skill, ${code("packet-<name>")}, that holds what belongs in it and what does not.`,
    "A request is built in this order: the system text, the packets, the earlier conversation, and your newest message. The system text holds only fixed instructions and never changes, so the start of every request stays the same and the provider can cache it. The packets come after it, from the least often changed to the most, so a change to one disturbs as little as possible."];
}

function memorySection({ setting }) {
  return [heading(2, "Memory"),
    `The assistant keeps its notes, its state and its context packets on this Mac first, in a local database at ${code("memory/memory.db")} inside the data folder. Nothing in a text waits on the network for them, and the assistant runs with no MCP Scraper at all.`,
    `A readable Markdown copy of the packets and the owner context is kept under ${code("memory/export/")}. It is read-only: open it to see what the assistant knows, but change it by asking the assistant, because the copy is never read back.`,
    "The local worker keeps its state and individual goal records on this Mac. The first state save after upgrading moves existing goals into separate SQLite records. Each goal keeps its own wake time, so ready work can advance while another goal is waiting. Back up the local database to retain this work across reinstalls.",
    `When MCP Scraper and a vault are set, eligible notes are written locally first and copied to the vault in the background. A vault outage never stops a text. On a fresh install, the assistant can restore those notes and import a legacy worker state from the vault. New worker state and goal changes stay on this Mac. If the vault and this Mac both changed a note, this Mac's version wins and the vault's version is kept under ${code("memory/conflicts/")}. Until the first copy reaches the vault, the local database is the only copy.`,
    heading(3, "What stays in MCP Scraper"),
    "Mail, Slack, CRM, connected accounts, web research, semantic memory search, and the transcripts and research you ask it to save through MCP Scraper stay there. The default calendar reader uses MCP Scraper. A configured adapter can supply calendar reads independently, and the calendar snapshot is saved locally. The assistant's own notes, state, context packets, owner context and task list are local. The conversation itself is in local files, as before.",
    heading(3, "Looking back through the conversation"),
    `When older conversation is compacted, the summary says when, through which exchange, that nothing was deleted, and how to read the rest. ${code("conversation_search")} finds exchanges by a few words and ${code("conversation_open")} reads one with the exchanges around it. The file tools cannot read the data folder, so the assistant goes through these two.`,
    heading(3, "Choosing where notes are kept"),
    `${setting("EA_MEMORY", "auto")} keeps them locally and copies eligible notes to the vault when one is set. ${setting("EA_MEMORY", "local")} never copies them. ${setting("EA_MEMORY", "scraper")} keeps them only in the vault.`,
    heading(3, "Other tools"),
    `Neon, Supabase and other tools are reachable, but not as storage. Ask the assistant to connect one as an MCP server, with ${code("mcp_server_add")} and either an address or a command that runs on this Mac, or name its command-line program in ${setting("EA_SITE_PROGRAMS")}. A command that runs on this Mac asks for your approval each time it is connected, and ${setting("EA_STDIO_SERVERS", "0")} turns that off.`];
}

function durableMemorySection() {
  return [heading(2, "Durable memory"),
    `When you ask the assistant to remember something or state an explicit decision, correction or commitment, it tries to capture the fact as soon as your message is saved. With background learning on, other recent exchanges become eligible for review after about ten quiet minutes or five pending exchanges. Archive and nightly review continue to catch older material, and the nightly run keeps a durable copy of lines before removing them from the MEMORY context packet. Each fact from chat needs supporting words from you in the cited exchange.`,
    `In a conversation, ${code("recall_search")} looks across current durable facts, saved chats, and open or retained completed work by default. You can narrow the lookup to one source or ask for older versions of saved facts. To include a connected source, name it and the topic in the same text, such as “Search Gmail for project kickoff.” Search can include Google Calendar events near today, CRM people and organizations, Gmail, or Slack when the service and its search are available.`,
    `Recall returns up to four matches per source and reports partial or unavailable coverage. A partial result can leave out an account, a page of results or items beyond the result limit. Use ${code("conversation_open")} to revisit cited chat exchanges. Connected results identify the service and original record for follow-up.`,
    `Ask about a past detail to use ${code("memory_recall")}. It returns up to eight matches and turn numbers for facts saved from chat. Use ${code("conversation_open")} to see the original exchange. Compaction keeps the transcript itself.`,
    `Meeting prep uses the invite title and attendees to find up to four current facts and four recent owner messages. It can read the owner's words from matching source turns and checks the latest thread and open commitments before proposing next steps.`,
    `Durable facts stay on the Mac in ${code("memory/memory.db")} regardless of the notes backend. They are kept out of the vault. The readable copy is ${code("memory/export/durable-memory.md")}. This copy omits evidence quotes and refreshes on startup and after later updates. See the [upgrade and rollback instructions](getting-started.md#before-updating-to-0170).`];
}

function continuationSection({ setting }) {
  return [heading(2, "Continuing a long request"),
    `With ${setting("EA_AUTONOMY", 1)}, try “Research laptop stands in the background.” Eligible read-only requests can start as a background goal immediately. A slow foreground turn can continue as a goal after a verified read when the remaining work fits that scope. The assistant confirms the handoff only after it saves the goal. Short requests can still be answered in the same reply.`,
    "If you say “Take a proper look at the solar installers in Denver and get back to me,” the decision model can recognize that you want the result later. If the model is off, unavailable, or unsure, the request stays in the current conversation.",
    "Automatically continued goals use selected reads for public research or local to-dos, plus their own saved work file. A continued goal can carry a bounded snapshot of to-dos it already read. Other reads may need to run again. Drafts, provider changes and commands are outside this automatic route. Paused background work or a full goal list can prevent a handoff.",
    "For public lookups on several independent subjects, text “Do wide research on Cloudflare Pages and GitHub Pages. Use their official docs and find the published site size limit for each.” Give the subjects and shared questions. The assistant saves the goal, looks up to three subjects in parallel, and sends one report with exact coverage and citations.",
    `Ask “How is the laptop stand research going?” The tasks source in ${code("recall_search")} finds active and retained completed goals by title, objective, request, or exact goal ID. Execution and delivery are separate. A result can be complete while Messages acceptance is still unknown.`,
    "A finished reply longer than 24,000 characters is sent as Markdown. A goal result beyond the PDF or Word rendering limit is also sent in full as Markdown, within the existing 400,000-character goal work-file limit.",
    "Before upgrading, back up the saved assistant state and goal work files. If you roll back to a version from before automatic continuation, stop the assistant and restore the pre-upgrade state in its configured storage. An older version may reject new goal records."];
}

function modelProvidersSection({ setting }) {
  return [heading(2, "Model providers"),
    `${setting("EA_PROVIDER")} selects OpenRouter, Venice or xfield. OpenRouter is the default. Set ${setting("OPENROUTER_API_KEY")}, ${setting("VENICE_API_KEY")} or ${setting("XFIELD_API_KEY")} for the provider you use.`,
    `${setting("EA_MODEL")} accepts a name on the default provider or a qualified name such as ${code("venice:glm-5-3-flash-uncensored")}. Skill model overrides can select their own configured provider. The assistant lowers its compaction threshold when the model catalog reports a smaller context window.`,
    `OpenRouter provides fallback transcription for recordings without a transcript. Venice provides account balance and the assistant records local usage for all providers. xfield's catalog works with the supplied key and needs credits for live completions. See [setup and switching providers](getting-started.md#model-providers).`];
}

function settingsSection({ settings }) {
  return [heading(2, "Settings"),
    `Settings live in one file on the Mac, ${code(settingsFile)}, one to a line. Change a line, save the file and restart the assistant for it to take effect.`,
    ...settings.flatMap(({ title, settings: items }) => {
      const [name, ...rest] = title.split(". ");
      return [heading(3, `${name.replace(/\.$/, "")} settings`), ...(rest.length ? [rest.join(". ")] : []),
        table(["Setting", "What it does", "In the example file"], items.map(item => [code(item.name), item.explanation, item.value ? code(item.value) : "Empty"]))];
    })];
}

function keptSection({ setting }) {
  return [heading(2, "Where things are kept"),
    `The assistant keeps its working files in one data folder on the Mac, ${code(dataFolder)} unless ${setting("EA_DATA_DIR")} names another. Three things live elsewhere.`,
    table(["What", "Where"], [["Your settings and keys", code(settingsFile)],
      ["A background copy of the assistant's notes and state", `The vault named in ${setting("EA_STATE_VAULT")}, in your MCP Scraper account, when you set one`], ["The log", code(logFile)]]),
    heading(3, "Inside the data folder"),
    "Each of these appears the first time the assistant needs it, so a new install has only some of them.",
    table(["Path", "What it holds"], keptInDataFolder.map(([path, holds]) => [code(path), holds]))];
}

function harnessSection() {
  return [heading(2, "Code and Mac desktop access"),
    `When ${code("EA_CODE_HARNESS")} is enabled, the assistant can use ${code("run_code")} for Python, JavaScript, and TypeScript in a local sandbox. You can text a request in ordinary language, such as ${quoted("Check which browsers are installed on this Mac")}.`,
    "Ask iPhone Agent to use Chrome, Safari, Opera, or Opera GX on this Mac. The first request asks you to enable control for that browser. Reply yes or no in the same chat. After you enable it, the grant lasts across tasks and restarts until you revoke it. Ask what browser access is enabled or ask the agent to revoke the specific grant.",
    "The desktop helper checks the current Mac session and rechecks the exact target before using a control. Other desktop apps and connected accounts have their own permissions. Confirm each payment separately. Remote sandboxes have no access to the Mac desktop.",
    "For a reusable browser workflow, the checkout and npm package ship the Local Browser skill folder under " + code("skill-packages/local-browser") + ". Install the folder as a pinned skill package and then load it in Messages.",
    heading(3, "Familiar Chrome bridge preview"),
    "A compatible signed Familiar companion must be installed on the same Mac as the worker, with its Chrome extension enrolled in the desired profile. Enable the optional integration with " + code("EA_FAMILIAR_CHROME=1") + ". The companion needs the bridge protocol with form support. It is shipped separately from iPhone Agent.",
    [
      "- **Chrome control** stays on until you turn it off. Off blocks browsing by this bridge.",
      "- **Form entry and submission** has **Ask** and **Always allow** modes. Ask sends one approval covering the selected form. Always allow handles both steps without a prompt. Confirm each payment separately.",
    ].join("\n"),
    "See the [Familiar Chrome setup and first-use guide](chrome-extension.md).",
    "",
    "For a hotel search, text a destination and dates. The Mac runs the read-only Familiar Chrome MCP alongside the Messages worker, tries another source if a site fails, and saves brief findings in the goal so it can pick up where it left off. The result goes back to the same Messages chat.",
    "",
    "For direct website control, the bridge starts from an address in the owner's direct Messages request. It opens its own tab, follows observed links on that site and can submit an observed ordinary HTML form. It works quietly and texts when it has verified the result or needs the owner to resolve a blocker."];
}

export async function buildReference() {
  const facts = await referenceFacts();
  const page = [heading(1, "What the assistant can do"),
    "Everything iPhone AI Agent can do, in one place, for the person who installed it.",
    `This page is written from the code by ${code("node tools/make-reference.mjs")}. Run that again after a change; do not edit the page by hand.`,
    ...askSection(facts), ...skillSection(facts), ...toolSection(facts), ...harnessSection(), ...permissionSection(facts), ...programSection(facts), ...packetsSection(facts), ...memorySection(facts), ...durableMemorySection(), ...continuationSection(facts), ...modelProvidersSection(facts), ...settingsSection(facts), ...keptSection(facts)].join("\n\n") + "\n";
  const headings = page.split("\n").filter(line => /^#+ /.test(line)).map(line => slug(line.replace(/^#+ /, "")));
  must(new Set(headings).size === headings.length, "two headings have the same name");
  must(!/\bAlex\b/.test(page), "the page still uses the placeholder name for the owner");
  return page;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await writeFile(referencePath, await buildReference());
  const { skills, families, tools } = await referenceFacts();
  process.stdout.write(`Wrote docs/reference.md: ${skills.length} skills, ${families.length} tool families, ${tools.size} tools.\n`);
}
