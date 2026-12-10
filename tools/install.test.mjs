import assert from "node:assert/strict";
import { test } from "node:test";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, stat, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { ownerNamer } from "../assistant/owner-name.mjs";
import { ensureOwnerContext, ownerContextPath } from "../adapters/memory-store.mjs";
import { loadSkill, skillCatalog, useOwnerName } from "../skill-system/skills.mjs";
import { fillSettings, launchAgent } from "./write-settings.mjs";
import { configuredImsg } from "../imessage/imsg-binary.mjs";

test("the owner's name is a setting: instructions and tools use it, and nothing he was sent is rewritten", async () => {
  let seen;
  const model = async (messages, tools) => { seen = { messages, tools }; return { content: "ok" }; };
  const sam = ownerNamer(" Sam ");
  await sam.complete(model)([{ role: "system", content: "Text Alex when it matters. Alex's day starts at 8." }, { role: "system", content: "Earlier, Alex asked." },
    { role: "user", content: "Forwarded from Alex Lee at Acme" }, { role: "tool", content: "{\"from\":\"Alex Lee\"}" }],
  [{ type: "function", function: { name: "ask", description: "Ask Alex.", parameters: { type: "object", properties: { note: { type: "string", description: "What Alex said." } } } } }]);
  assert.match(seen.messages[0].content, /^Text Sam when it matters\. Sam's day starts at 8\.\n\nThe person you work for is Sam\./);
  assert.equal(seen.messages[1].content, "Earlier, Sam asked.", "the note about the name is added once");
  assert.equal(seen.messages[2].content, "Forwarded from Alex Lee at Acme", "a real person named Alex in his mail keeps their name");
  assert.equal(seen.messages[3].content, "{\"from\":\"Alex Lee\"}");
  assert.deepEqual([seen.tools[0].function.description, seen.tools[0].function.parameters.properties.note.description], ["Ask Sam.", "What Sam said."]);
  assert.equal(seen.tools[0].function.name, "ask");

  const same = ownerNamer(undefined);
  assert.equal(same.name, "Alex");
  assert.equal(same.complete(model), model, "with no name set nothing is wrapped or changed");
  assert.throws(() => ownerNamer("Sam; rm -rf"), /plain first name/);
  assert.equal(ownerNamer("Zoë").name, "Zoë");

  useOwnerName(sam.text);
  try {
    assert.match((await loadSkill.run({ skill: "executive-assistant" })).guidance, /Sam/);
    assert.doesNotMatch((await loadSkill.run({ skill: "executive-assistant" })).guidance, /\bAlex\b/);
    assert.ok((await skillCatalog()).every(skill => !/\bAlex\b/.test(skill.description)));
  } finally {
    useOwnerName(null);
  }
});

test("provisioning writes a starter owner note only when the vault has none", async () => {
  const notes = new Map();
  const calls = [];
  const mcp = { async call(name, args) {
    calls.push(name);
    if (name === "memory_get") return notes.has(args.path) ? { ok: true, note: { path: `${args.path}.md`, content: notes.get(args.path) } } : { ok: false, error: "note not found" };
    notes.set(args.path, args.content);
    return { ok: true, revision: 1 };
  } };
  assert.equal(await ensureOwnerContext(mcp, "Private", "The owner's name is Sam."), "created");
  assert.equal(notes.get(ownerContextPath), "The owner's name is Sam.");
  assert.equal(await ensureOwnerContext(mcp, "Private", "Something else."), "existing");
  assert.equal(notes.get(ownerContextPath), "The owner's name is Sam.", "an existing note is never overwritten");
  assert.equal(calls.filter(name => name === "memory_put").length, 1);
  await assert.rejects(ensureOwnerContext({ call: async () => ({ ok: false, error: "vault not found" }) }, "Missing", "x"), /could not be checked/);
});

test("the example settings file lists every setting the program reads, and the installer fills it in safely", async () => {
  const example = await readFile(new URL("../.env.example", import.meta.url), "utf8");
  const source = await readFile(new URL("../main.mjs", import.meta.url), "utf8");
  const read = new Set([...source.matchAll(/\benv\.([A-Z][A-Z0-9_]{3,})/g), ...source.matchAll(/rowId\("([A-Z0-9_]+)"/g)].map(match => match[1]));
  assert.ok(read.size >= 18);
  for (const name of read) assert.match(example, new RegExp(`^(?:# )?${name}=`, "m"), `${name} is missing from .env.example`);
  assert.doesNotMatch(example, /sk-or-|@gmail\.com/, "the example carries no real key or address");
  assert.deepEqual([...new Set(example.match(/\+\d{8,}/g))], ["+15555550100"], "the only phone number in it is the made-up example");

  const filled = fillSettings(example, { EA_OWNER_NUMBER: "+15555550100", EA_OWNER_NAME: "Sam", EA_OWNER_ABOUT: "I run a \"small\" studio.\nTwo people.",
    OPENROUTER_API_KEY: "key-one", MCP_SCRAPER_API_KEY: "key-two", EA_STATE_VAULT: "My Assistant", EA_TIME_ZONE: "America/Chicago", IMSG_BIN: "" });
  assert.match(filled, /^EA_OWNER_NUMBER=\+15555550100$/m);
  assert.match(filled, /^EA_STATE_VAULT="My Assistant"$/m);
  assert.match(filled, /^EA_OWNER_ABOUT="I run a  small  studio\. Two people\."$/m, "an optional line is switched on, on one line, with nothing that could break out of the quotes");
  assert.match(filled, /^EA_TIME_ZONE=America\/Chicago$/m);
  assert.match(filled, /^# IMSG_BIN=\/opt\/homebrew\/bin\/imsg$/m, "a setting left empty stays as the example had it");
  assert.equal(filled.split("\n").length, example.split("\n").length);

  const agent = launchAgent("com.aa-personal-assistant", "/Users/sam/My <Stuff>/tools/start.command");
  assert.match(agent, /<string>\/usr\/bin\/open<\/string><string>-a<\/string><string>Terminal<\/string><string>\/Users\/sam\/My &lt;Stuff&gt;\/tools\/start\.command<\/string>/);

  for (const file of ["install.sh", "tools/start.command"]) {
    assert.equal((await stat(new URL(`../${file}`, import.meta.url))).mode & 0o100, 0o100, `${file} is executable by its owner`);
    execFileSync("/bin/bash", ["-n", fileURLToPath(new URL(`../${file}`, import.meta.url))]);
  }
});

test("Messages prerequisite checks the send capability and installs or upgrades the owned formula", async t => {
  const root = await mkdtemp(join(tmpdir(), "aa-imsg-setup-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const imsg = join(root, "imsg");
  const brew = join(root, "brew");
  const runtime = fileURLToPath(new URL("./runtime-path.sh", import.meta.url));
  function run(functionName, path, env = process.env) {
    return execFileSync("/bin/bash", ["-c", '. "$1"; "$2" "$3" "$4"', "dependency test", runtime, functionName, path, imsg], { env, encoding: "utf8" });
  }
  await writeFile(imsg, '#!/bin/sh\n[ "$*" = "send --help" ] || exit 9\nprintf "  --json\\n"\n', { mode: 0o700 });
  assert.throws(() => run("imsg_runtime_ready", imsg), { status: 1 });
  await writeFile(imsg, '#!/bin/sh\n[ "$*" = "send --help" ] || exit 9\nprintf "  --no-sms-fallback  Disable automatic SMS fallback\\n"\n');
  assert.doesNotThrow(() => run("imsg_runtime_ready", imsg));
  await writeFile(brew, '#!/bin/sh\n[ "$1" != list ] || exit "${FORMULA_STATUS:-0}"\nprintf "%s\\n" "$*"\n', { mode: 0o700 });
  assert.equal(run("repair_homebrew_imsg", brew, { FORMULA_STATUS: "0" }).trim(), "upgrade steipete/tap/imsg");
  await writeFile(imsg, '#!/bin/sh\nexit 1\n');
  assert.equal(run("repair_homebrew_imsg", brew, { FORMULA_STATUS: "0" }).trim(),
    "upgrade steipete/tap/imsg\nreinstall steipete/tap/imsg");
  assert.equal(run("repair_homebrew_imsg", brew, { FORMULA_STATUS: "1" }).trim(), "install steipete/tap/imsg");
});

test("a broken GitHub CLI needs repair even when it is on PATH", async t => {
  const root = await mkdtemp(join(tmpdir(), "aa-gh-setup-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const gh = join(root, "gh");
  const brew = join(root, "brew");
  const runtime = fileURLToPath(new URL("./runtime-path.sh", import.meta.url));
  const run = (action, env = {}) => execFileSync("/bin/bash", ["-c", '. "$1"; shift; "$@"', "dependency test", runtime,
    action, ...(action === "repair_homebrew_gh" ? [brew] : [])], {
    env: { ...process.env, PATH: root, ...env }, encoding: "utf8",
  });
  assert.throws(() => run("github_cli_ready"), { status: 127 });
  await writeFile(gh, '#!/bin/sh\nexit 1\n', { mode: 0o700 });
  assert.throws(() => run("github_cli_ready"), { status: 1 });
  await writeFile(brew, '#!/bin/sh\n[ "$1" != list ] || exit "${FORMULA_STATUS:-0}"\nprintf "%s\\n" "$*"\n', { mode: 0o700 });
  assert.equal(run("repair_homebrew_gh").trim(), "reinstall gh");
  assert.equal(run("repair_homebrew_gh", { FORMULA_STATUS: "1" }).trim(), "install gh");
  await writeFile(gh, '#!/bin/sh\n[ "$1" = --version ]\n');
  assert.doesNotThrow(() => run("github_cli_ready"));
});

test("startup selects the working Homebrew GitHub CLI when a stale copy shadows it", async t => {
  const root = await mkdtemp(join(tmpdir(), "aa-gh-shadow-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const stale = join(root, "gh");
  const formulaBin = join(root, "formula", "bin");
  const brew = join(root, "brew");
  const prepare = fileURLToPath(new URL("./prepare-launch.sh", import.meta.url));
  await mkdir(formulaBin, { recursive: true });
  await writeFile(stale, "#!/bin/sh\nexit 7\n", { mode: 0o700 });
  await writeFile(join(formulaBin, "gh"), '#!/bin/sh\n[ "$1" = --version ]\n', { mode: 0o700 });
  await writeFile(brew, '#!/bin/sh\n[ "$1 $2" = "--prefix gh" ] && printf "%s\\n" "$GH_FORMULA_PREFIX"\n', { mode: 0o700 });
  const launch = () => execFileSync("/bin/bash", ["-c", `
    . "$1"
    add_homebrew_runtime() { return 0; }
    launch_dependencies_ready() { github_cli_ready; }
    prepare_launch "$2" "$2/env" || exit
    command -v gh
  `, "dependency test", prepare, root], {
    env: { PATH: `${root}:/usr/bin:/bin`, GH_FORMULA_PREFIX: join(root, "formula") }, encoding: "utf8",
  }).trim();
  assert.equal(launch(), join(formulaBin, "gh"), "startup uses the verified formula without reinstalling");
  await writeFile(stale, "#!/bin/sh\nexit 0\n");
  assert.equal(launch(), stale, "startup keeps a healthy GitHub CLI selected by the shell");
});

test("a broken npm triggers toolchain recovery even when Node works", async t => {
  const root = await mkdtemp(join(tmpdir(), "aa-node-setup-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const npm = join(root, "npm");
  const brew = join(root, "brew");
  const runtime = fileURLToPath(new URL("./runtime-path.sh", import.meta.url));
  const run = (action, env = {}) => execFileSync("/bin/bash", ["-c", `
    . "$1"
    node_runtime_ready() { return 0; }
    "$2" "$3"
  `, "dependency test", runtime, action, brew], {
    env: { ...process.env, PATH: root, ...env }, encoding: "utf8",
  });

  assert.throws(() => run("node_toolchain_ready"), { status: 127 });
  await writeFile(npm, '#!/bin/sh\nexit 1\n', { mode: 0o700 });
  assert.throws(() => run("node_toolchain_ready"), { status: 1 });
  await writeFile(brew, '#!/bin/sh\n[ "$1" != list ] || exit "${FORMULA_STATUS:-0}"\nprintf "%s\\n" "$*"\n', { mode: 0o700 });
  assert.equal(run("repair_homebrew_node").trim(), "reinstall node@24");
  assert.equal(run("repair_homebrew_node", { FORMULA_STATUS: "1" }).trim(), "install node@24");
  await writeFile(npm, '#!/bin/sh\n[ "$1" = --version ]\n');
  assert.doesNotThrow(() => run("node_toolchain_ready"));
});

test("the installer and worker use the same native Messages binary and honor an override", async t => {
  const root = await mkdtemp(join(tmpdir(), "aa-imsg-choice-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const settings = join(root, "settings.env");
  const entry = fileURLToPath(new URL("../imessage/imsg-binary.mjs", import.meta.url));
  const run = (value, file = settings, script = entry) => execFileSync(process.execPath, [script, file], {
    env: { ...process.env, IMSG_BIN: value }, encoding: "utf8",
  });
  assert.equal(configuredImsg({}, "arm64"), "/opt/homebrew/bin/imsg");
  assert.equal(configuredImsg({}, "x64"), "/usr/local/bin/imsg");
  assert.equal(run(""), configuredImsg({}));
  await writeFile(settings, 'IMSG_BIN="/custom tools/imsg"\n');
  assert.equal(run(""), "/custom tools/imsg");
  assert.equal(run("/env/imsg"), configuredImsg({ IMSG_BIN: "/env/imsg" }));
  const linkedEntry = join(root, "imsg-binary.mjs");
  await symlink(entry, linkedEntry);
  assert.equal(run("", settings, linkedEntry), "/custom tools/imsg");
});

test("launch repairs once with the existing installer and starts only after dependencies pass", async t => {
  const root = await mkdtemp(join(tmpdir(), "aa-launch-repair-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const prepare = fileURLToPath(new URL("./prepare-launch.sh", import.meta.url));
  await writeFile(join(root, "install.sh"), `
    printf '%s %s\n' "$1" "$AA_DEPENDENCY_SETTINGS_FILE" >> "$(dirname "$0")/repairs"
    [ "$REPAIR_MODE" != fail ] || exit 9
    if [ "$REPAIR_MODE" != incomplete ]; then touch "$(dirname "$0")/ready"; fi
  `);
  const run = (mode = "repair") => execFileSync("/bin/bash", ["-c", `
    . "$1"
    find_homebrew() { return 1; }
    launch_dependencies_ready() { [ -f "$1/ready" ]; }
    prepare_launch "$2" "$2/settings/custom.env"
  `, "launcher test", prepare, root], { env: { ...process.env, REPAIR_MODE: mode } });
  assert.throws(() => run("fail"), { status: 9 });
  assert.throws(() => run("incomplete"), { status: 1 });
  run();
  run();
  assert.deepEqual((await readFile(join(root, "repairs"), "utf8")).trimEnd().split("\n"),
    Array(3).fill(`--dependencies-only ${root}/settings/custom.env`));
});

test("native effects readiness is independent and their absence keeps normal startup available", async t => {
  const root = await mkdtemp(join(tmpdir(), "aa-effects-setup-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const entry = fileURLToPath(new URL("./check-local-capabilities.mjs", import.meta.url));
  const helper = join(root, "message-effect");
  const probe = effect => spawnSync(process.execPath, [entry, join(root, "settings.env"), "--enabled-only"], {
    env: { ...process.env, EA_CODE_HARNESS: "0", EA_MESSAGE_EFFECTS: effect,
      EA_MESSAGE_EFFECT_HELPER: effect === "1" ? helper : "" }, encoding: "utf8",
  });
  const missing = probe("1");
  assert.equal(missing.status, 0);
  assert.match(missing.stderr, /Native Messages effects are unavailable/);
  assert.doesNotMatch(missing.stdout + missing.stderr, /local sandbox/);
  const disabled = probe("0");
  assert.equal(disabled.status, 0);
  assert.doesNotMatch(disabled.stdout + disabled.stderr, /Native Messages|local sandbox/);

  if (process.platform !== "darwin") return;
  await writeFile(helper, '#!/bin/sh\ncase "$1" in\n--worker) printf "blocked_before_send invalid_request\\n"; exit 2;;\n--readiness) printf "desktop_ready\\n";;\n*) exit 1;;\nesac\n', { mode: 0o700 });
  const available = probe("1");
  assert.equal(available.status, 0);
  assert.match(available.stdout, /Native Messages effect helper passed its startup check/);
  assert.match(available.stdout, /Messages desktop can be checked/);
  assert.doesNotMatch(available.stdout + available.stderr, /local sandbox/);
});

test("the readiness check rejects a stale transitive package even if the direct dependency is current", async t => {
  const root = await mkdtemp(join(tmpdir(), "aa-locked-packages-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const check = fileURLToPath(new URL("./check-locked-packages.mjs", import.meta.url));
  await mkdir(join(root, "node_modules"));
  const installed = join(root, "node_modules", ".package-lock.json");
  const packages = {
    "node_modules/direct": { version: "1.0.0", integrity: "direct" },
    "node_modules/nested": { version: "2.0.0", integrity: "nested" },
  };
  await writeFile(join(root, "npm-shrinkwrap.json"), JSON.stringify({ packages }));
  for (const [path, entry] of Object.entries(packages)) {
    await mkdir(join(root, path));
    await writeFile(join(root, path, "package.json"), JSON.stringify({ version: entry.version }));
  }
  const run = () => execFileSync(process.execPath, [check], { cwd: root, stdio: "pipe" });
  run(); // npm need not produce a hidden lockfile in a dependency install.
  const nested = join(root, "node_modules", "nested", "package.json");
  await writeFile(nested, JSON.stringify({ version: "1.9.0" }));
  assert.throws(run, { status: 1 });
  await writeFile(nested, JSON.stringify({ version: "2.0.0" }));
  await writeFile(installed, JSON.stringify({ packages: { ...packages, "node_modules/nested": { version: "1.9.0" } } }));
  assert.throws(run, { status: 1 });
  await writeFile(installed, JSON.stringify({ packages }));
  run();
});

test("Chrome setup detects a broken executable and repairs the Homebrew cask", async t => {
  const root = await mkdtemp(join(tmpdir(), "aa-chrome-setup-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const chrome = join(root, "Google Chrome");
  const brew = join(root, "brew");
  const runtime = fileURLToPath(new URL("./runtime-path.sh", import.meta.url));
  const run = (action, path, installed = "0") => execFileSync("/bin/bash", ["-c", '. "$1"; "$2" "$3"',
    "dependency test", runtime, action, path], {
    encoding: "utf8", env: { ...process.env, CASK_STATUS: installed },
  });

  assert.throws(() => run("chrome_runtime_ready", chrome), { status: 1 });
  await writeFile(chrome, '#!/bin/sh\nexit 1\n', { mode: 0o700 });
  assert.throws(() => run("chrome_runtime_ready", chrome), { status: 1 });
  await writeFile(brew, '#!/bin/sh\n[ "$1" != list ] || exit "$CASK_STATUS"\nprintf "%s\\n" "$*"\n', { mode: 0o700 });
  assert.equal(run("repair_homebrew_chrome", brew).trim(), "reinstall --cask google-chrome");
  assert.equal(run("repair_homebrew_chrome", brew, "1").trim(), "install --cask google-chrome");
  await writeFile(chrome, '#!/bin/sh\n[ "$1" = --version ] || exit 9\nprintf "Google Chrome 158.0.1\\n"\n');
  assert.doesNotThrow(() => run("chrome_runtime_ready", chrome));
});

test("Chromium repair replaces cached files using the installed Playwright CLI", async t => {
  const root = await mkdtemp(join(tmpdir(), "aa-playwright-repair-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const playwright = join(root, "node_modules", "playwright");
  const runtime = fileURLToPath(new URL("./runtime-path.sh", import.meta.url));
  await mkdir(playwright, { recursive: true });
  await writeFile(join(playwright, "package.json"), JSON.stringify({
    name: "playwright", exports: { "./package.json": "./package.json" },
  }));
  await writeFile(join(playwright, "cli.js"), `
    if (JSON.stringify(process.argv.slice(2)) !== '["install","--force","chromium"]') process.exit(9);
    console.log("replacement requested");
  `);
  assert.equal(execFileSync("/bin/bash", ["-c", '. "$1"; repair_playwright_chromium', "browser repair", runtime], {
    cwd: root, encoding: "utf8",
  }).trim(), "replacement requested");
});

test("package readiness checks every dependency declared by an installed package", async t => {
  const root = await mkdtemp(join(tmpdir(), "aa-package-readiness-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const packaged = join(root, "node_modules", "iphone-ai-agent");
  const dependency = join(root, "node_modules", "declared-runtime");
  await mkdir(join(packaged, "tools"), { recursive: true });
  await mkdir(dependency);
  await writeFile(join(packaged, "package.json"), JSON.stringify({ dependencies: { "declared-runtime": "1.0.0" } }));
  const check = join(packaged, "tools", "check-runtime-packages.mjs");
  await writeFile(check, await readFile(new URL("./check-runtime-packages.mjs", import.meta.url)));
  await writeFile(join(dependency, "package.json"), JSON.stringify({ name: "declared-runtime", version: "1.0.0", main: "index.js" }));
  const run = () => execFileSync(process.execPath, [check], { stdio: "pipe" });
  assert.throws(run, /Cannot load the declared runtime package declared-runtime/);
  await writeFile(join(dependency, "index.js"), "module.exports = 1;");
  assert.doesNotThrow(run);
});

test("installed release accepts matching npm siblings and detects a stale transitive sibling", async t => {
  const root = await mkdtemp(join(tmpdir(), "aa-hoisted-release-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const modules = join(root, "node_modules");
  const app = join(modules, "iphone-ai-agent");
  const direct = join(modules, "direct");
  const nested = join(direct, "node_modules", "nested");
  await mkdir(app, { recursive: true });
  await mkdir(nested, { recursive: true });
  const packages = {
    "node_modules/direct": { version: "1.0.0", integrity: "direct" },
    "node_modules/direct/node_modules/nested": { version: "2.0.0", integrity: "nested" },
  };
  await writeFile(join(app, "npm-shrinkwrap.json"), JSON.stringify({ packages }));
  await writeFile(join(modules, ".package-lock.json"), JSON.stringify({ packages }));
  await writeFile(join(direct, "package.json"), JSON.stringify({ name: "direct", version: "1.0.0" }));
  const manifest = join(nested, "package.json");
  await writeFile(manifest, JSON.stringify({ name: "nested", version: "2.0.0" }));
  const check = fileURLToPath(new URL("./check-locked-packages.mjs", import.meta.url));
  const run = () => execFileSync(process.execPath, [check], { cwd: app, stdio: "pipe" });
  assert.doesNotThrow(run);
  await writeFile(manifest, JSON.stringify({ name: "nested", version: "1.9.0" }));
  assert.throws(run, error => /Installed dependency does not match npm-shrinkwrap.json.*nested/.test(String(error.stderr)));
});
