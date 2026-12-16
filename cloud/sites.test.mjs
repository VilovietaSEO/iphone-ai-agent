import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { mkdir, mkdtemp, readFile, readdir, realpath, rm, stat, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as pause } from "node:timers/promises";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { settingsSchema } from "../autonomy/autonomy-state.mjs";
import { programName } from "./site-command-rules.mjs";
import { createSites, signInDetails } from "./sites.mjs";
import { useSkillHome } from "../skill-system/skills.mjs";

const printed = {
  gh: "\n! First copy your one-time code: 7B2K-Q9XD\nOpen this URL to continue in your web browser: https://github.com/login/device\n",
  vercel: "> \n  Visit https://vercel.com/oauth/device?user_code=KQXD-WMPT\n\nWaiting for authentication...\n",
  netlify: "Logging into your Netlify account...\nOpening https://app.netlify.com/authorize?response_type=ticket&ticket=0123456789abcdef0123456789abcdef&utm_source=cli&utm_campaign=integrations\n\nTo request authorization from a human, run: netlify login --request \"<msg>\"\n\n⠋ Waiting for authorization...\n",
  netlifySignedIn: "Already logged in via netlify config on your machine\n\nRun netlify status for account details\n\nor run netlify switch to switch accounts\n\nTo see all available commands run: netlify help\n\n",
};
const madeUpToken = "gho_" + "Z9".repeat(18);

function fakeProcess({ stdout = "", stderr = "", exit, after = 5 } = {}) {
  const child = new EventEmitter();
  child.stdout = new EventEmitter();
  child.stderr = new EventEmitter();
  child.typed = [];
  child.stdin = { on() {}, end: text => child.typed.push(text) };
  child.kill = () => {
    if (child.killed) return;
    child.killed = true;
    setImmediate(() => child.emit("close", null));
  };
  setTimeout(() => {
    if (stdout) child.stdout.emit("data", Buffer.from(stdout));
    if (stderr) child.stderr.emit("data", Buffer.from(stderr));
    if (exit !== undefined) child.emit("close", exit);
  }, after);
  return child;
}

async function workspace(t, { installed = ["git", "gh", "vercel", "netlify"], execute, start, env = {}, ...options } = {}) {
  const base = await realpath(await mkdtemp(join(tmpdir(), "aa-sites-")));
  t.after(() => rm(base, { recursive: true, force: true }));
  const bin = join(base, "bin");
  const home = join(base, "home");
  await mkdir(bin);
  await mkdir(home);
  for (const name of installed) await writeFile(join(bin, name), "", { mode: 0o755 });
  const ran = [];
  const started = [];
  const asks = [];
  const said = [];
  const state = {};
  const sites = createSites({
    roots: { artifact: join(base, "artifacts"), site: join(base, "sites") }, folders: [bin], env: { HOME: home, ...env }, waits: { read: 400, settle: 20, keep: 120, poll: 5 },
    workbench: join(base, "data", "workbench"), protectedFolders: [join(base, "data")],
    execute: async (file, args, given) => {
      ran.push({ file, args, options: given });
      return execute ? execute(file, args, given) : { stdout: "", stderr: "" };
    },
    start: (file, args, given) => {
      const child = (start ?? (() => fakeProcess()))(file, args, given);
      started.push({ file, args, options: given, child });
      return child;
    },
    ...options,
  });
  const ask = async what => {
    asks.push(what);
    return said.some(pattern => pattern.test(what));
  };
  const tools = (run = "conversation", context = {}) => sites.tools({ state, run, ask, ...context });
  const call = (name, args = {}, run = "conversation") => {
    const tool = tools(run).find(item => item.name === name);
    const parsed = tool.schema.safeParse(args);
    return parsed.success ? tool.run(parsed.data) : { invalid: true };
  };
  return { base, bin, home, root: join(base, "sites"), artifacts: join(base, "artifacts"), ran, started, asks, said, state, tools, call };
}

const acme = { name: "acme-landing", purpose: "site", kind: "static", about: "A landing page for Acme's spring sale." };

test("an existing large artifact can be recovered by name, edited in place and sent through its project preview route", async t => {
  const { artifacts, call, ran, said } = await workspace(t);
  const name = "existing-guide";
  const directory = join(artifacts, name);
  await mkdir(directory, { recursive: true });
  const html = "<h1>Old heading</h1>\n" + "<p>Original material.</p>\n".repeat(24_000);
  await writeFile(join(directory, "index.html"), html);

  const identified = await call("site_project_list", { name }, "goal");
  assert.equal(identified.projects.length, 1);
  assert.deepEqual(identified.projects[0], { name, purpose: "artifact", registered: false, files: 1, lastChange: identified.projects[0].lastChange });
  assert.deepEqual(await call("site_project_list", { name: "unrelated-site" }, "goal"), { projects: [] });
  assert.equal((await call("site_project_list")).projects[0].name, name);
  const listing = await call("site_file_list", { project: name }, "goal");
  assert.equal(listing.files[0].bytes, Buffer.byteLength(html));
  const edit = await call("site_file_edit", { project: name, path: "index.html", find: "Old heading", replace: "New heading" }, "goal");
  assert.equal(edit.replaced, 1);
  assert.equal(await readFile(join(directory, "index.html"), "utf8"), html.replace("Old heading", "New heading"));

  said.push(/^Set site permission/);
  await call("site_permission", { provider: "vercel-preview", scope: { project: name }, allow: true });
  const preview = await call("site_command", { project: name, program: "vercel", args: ["deploy", "--yes"] }, "goal");
  assert.equal(preview.exitCode, 0);
  assert.equal(ran[0].options.cwd, directory);
});

test("a background production boundary does not decide whether the owner gave approval", async t => {
  const { call, said, asks, ran } = await workspace(t);
  await call("site_project_create", acme);
  const command = { project: acme.name, program: "vercel", args: ["deploy", "--prod"] };
  said.push(/Publish to production: Run in the site project acme-landing: vercel deploy --prod$/);
  const background = await call("site_command", command, "goal");
  assert.equal(background.code, "production_requires_conversation");
  assert.equal(background.project, acme.name);
  assert.match(background.next, /did not evaluate/);
  assert.deepEqual(asks, []);
  assert.deepEqual(ran, []);
  assert.equal((await call("site_command", command)).exitCode, 0);
  said.length = 0;
  assert.equal((await call("site_command", command)).code, "production_instruction_required");
  assert.equal(ran.length, 1);
});

test("owner Proceed mode lets a background task build and publish, and revocation blocks its next command", async t => {
  const { call, tools, asks, ran } = await workspace(t, { installed: ["npm", "vercel"] });
  await call("site_project_create", acme);
  let enabled = true;
  const delegated = tools("goal", { mayProceed: async () => enabled });
  const command = delegated.find(tool => tool.name === "site_command");
  const build = delegated.find(tool => tool.name === "site_project_task");
  await call("site_file_write", { project: acme.name, path: "package.json", content: '{"scripts":{"build":"node build.mjs"}}' });
  assert.equal((await build.run({ project: acme.name, task: "build" })).exitCode, 0);
  const publish = { project: acme.name, program: "vercel", args: ["deploy", "--prod"] };
  assert.equal((await command.run(publish)).exitCode, 0);
  assert.deepEqual(asks, []);
  const remove = { project: acme.name, program: "vercel", args: ["rm", acme.name, "--yes"] };
  assert.match((await command.run(remove)).error, /asks for exactly that/);
  enabled = false;
  assert.equal((await command.run(publish)).code, "production_requires_conversation");
  assert.equal((await build.run({ project: acme.name, task: "build" })).needsPermission.provider, "project-build");
  assert.equal(ran.length, 2);
});

test("standing Vercel production permission follows the verified link and the current persisted grant", async t => {
  const remote = { projectId: "prj_Verified", orgId: "team_Verified" };
  let persisted = {};
  const { root, call, state, ran, said, asks } = await workspace(t, {
    resolveVercelTarget: async name => { assert.equal(name, "acme-live"); return remote; },
    readProductionTargets: async () => persisted,
  });
  await call("site_project_create", acme);
  const config = join(root, acme.name, ".vercel", "project.json");
  await mkdir(join(root, acme.name, ".vercel"));
  await writeFile(config, JSON.stringify(remote));
  const grant = { provider: "vercel-production", scope: { project: acme.name }, target: "acme-live", allow: true };
  const deploy = (args = ["deploy", "--prod"], run = "goal") => call("site_command", { project: acme.name, program: "vercel", args }, run);
  assert.match((await call("site_permission", { ...grant, scope: "always" })).error, /one project/);
  assert.match((await call("site_permission", grant)).error, /own texts/);
  said.push(/^Set site permission: standing Vercel production deployments for local project acme-landing and Vercel project acme-live, (?:allow|do not allow)$/);
  await writeFile(config, JSON.stringify({ ...remote, projectId: "prj_Other" }));
  assert.match((await call("site_permission", grant)).error, /could not be matched/);
  await writeFile(config, JSON.stringify(remote));
  assert.deepEqual(await call("site_permission", grant), { saved: true, provider: "vercel-production", project: acme.name, target: "acme-live", allow: true });
  assert.equal(settingsSchema.safeParse(state.autonomy.settings).success, true);
  assert.equal((await deploy()).code, "production_requires_conversation", "a proposed grant cannot authorize background publication");
  persisted = structuredClone(state.autonomy.settings.siteProductionTargets);
  const callsBeforeDeploy = asks.length;
  assert.equal((await deploy()).exitCode, 0);
  assert.equal((await deploy()).exitCode, 0);
  assert.equal(asks.length, callsBeforeDeploy, "separate background deployments reused the standing permission");
  assert.deepEqual(ran[0].args, ["deploy", "--prod", "--yes"]);
  assert.equal(ran[0].options.env.VERCEL_PROJECT_ID, remote.projectId);
  assert.equal(ran[0].options.env.VERCEL_ORG_ID, remote.orgId);
  assert.equal((await deploy(["deploy", "--prod", "--project", "other"])).exitCode, undefined);
  assert.equal((await deploy(["promote", "another-deployment"])).code, "production_requires_conversation");
  assert.equal((await deploy(["deploy", "--prod"], "sweep")).code, "production_requires_conversation");
  await writeFile(config, JSON.stringify({ ...remote, orgId: "team_Other" }));
  assert.equal((await deploy()).code, "production_requires_conversation");
  await writeFile(config, JSON.stringify(remote));
  const oldTargets = structuredClone(persisted);
  assert.equal((await call("site_permission", { provider: grant.provider, scope: grant.scope, allow: false })).saved, true);
  persisted = structuredClone(state.autonomy.settings.siteProductionTargets);
  state.autonomy.settings.siteProductionTargets = oldTargets;
  assert.equal((await deploy()).code, "production_requires_conversation", "revocation overrides an older goal snapshot");
  assert.equal(ran.length, 2);
});

test("a project is created with its record kept beside the project folders, and its files are written, edited, read, listed and deleted inside its own folder", async t => {
  const { root, call } = await workspace(t, { now: () => Date.parse("2026-12-01T15:00:00Z") });
  assert.deepEqual(await call("site_project_list"), { projects: [] });
  assert.deepEqual(await call("site_project_create", acme), { created: "acme-landing", purpose: "site", kind: "static" });
  assert.match((await call("site_project_create", acme)).error, /already exists/);
  for (const name of ["Acme", "acme landing", "acme--landing", "-acme", "a".repeat(49), "../acme"]) {
    assert.deepEqual(await call("site_project_create", { ...acme, name }), { invalid: true }, name);
  }
  assert.equal((await stat(join(root, "acme-landing"))).mode & 0o777, 0o700);
  assert.deepEqual(await readdir(join(root, "acme-landing")), [], "a new project's folder holds no record file, so nothing but the site is committed or deployed");
  assert.deepEqual(await readdir(root), [".records", "acme-landing"]);
  assert.equal((await stat(join(root, ".records"))).mode & 0o777, 0o700);
  assert.deepEqual(JSON.parse(await readFile(join(root, ".records", "acme-landing.json"), "utf8")),
    { name: "acme-landing", purpose: "site", kind: "static", about: acme.about, created: "2026-12-01T15:00:00.000Z" });

  const page = "<!doctype html>\n<title>Acme</title>\n<h1>Spring sale</h1>\n<p>Open now.</p>\n<p>Open now.</p>\n";
  assert.deepEqual(await call("site_file_write", { project: "acme-landing", path: "index.html", content: page }), { saved: "index.html", bytes: page.length });
  assert.deepEqual(await call("site_file_write", { project: "acme-landing", path: "app/(shop)/[id]/page.js", content: "export default () => null;\n" }),
    { saved: "app/(shop)/[id]/page.js", bytes: 27 });
  assert.equal(await readFile(join(root, "acme-landing", "index.html"), "utf8"), page);
  assert.deepEqual((await readdir(join(root, "acme-landing"))).filter(name => name.endsWith(".tmp")), [], "the temporary file is renamed into place");

  assert.match((await call("site_file_edit", { project: "acme-landing", path: "index.html", find: "Summer", replace: "Autumn" })).error, /not in the file/);
  assert.match((await call("site_file_edit", { project: "acme-landing", path: "index.html", find: "Open now.", replace: "Open today." })).error, /appears 2 times/);
  assert.equal(await readFile(join(root, "acme-landing", "index.html"), "utf8"), page, "a refused edit changes nothing");
  assert.equal((await call("site_file_edit", { project: "acme-landing", path: "index.html", find: "Spring sale", replace: "Spring $& sale" })).replaced, 1);
  assert.equal((await call("site_file_edit", { project: "acme-landing", path: "index.html", find: "Open now.", replace: "Open today.", all: true })).replaced, 2);
  assert.match((await call("site_file_edit", { project: "acme-landing", path: "missing.html", find: "a", replace: "b" })).error, /no file/);
  const read = await call("site_file_read", { project: "acme-landing", path: "index.html" });
  assert.deepEqual([read.page, read.pages], [1, 1]);
  assert.match(read.content, /<h1>Spring \$& sale<\/h1>\n<p>Open today\.<\/p>\n<p>Open today\.<\/p>/);

  await call("site_file_write", { project: "acme-landing", path: "notes.txt", content: "a".repeat(8000) + "b".repeat(8000) + "c".repeat(1000) });
  const second = await call("site_file_read", { project: "acme-landing", path: "notes.txt", page: 2 });
  assert.deepEqual([second.pages, second.content], [3, "b".repeat(8000)]);
  assert.equal((await call("site_file_read", { project: "acme-landing", path: "notes.txt", page: 3 })).content, "c".repeat(1000));
  assert.match((await call("site_file_read", { project: "acme-landing", path: "notes.txt", page: 4 })).error, /3 pages/);
  assert.deepEqual(await call("site_file_write", { project: "acme-landing", path: "big.txt", content: "a".repeat(60_001) }), { invalid: true });

  assert.deepEqual((await call("site_file_list", { project: "acme-landing" })).files.map(file => [file.path, file.bytes]),
    [["app/(shop)/[id]/page.js", 27], ["index.html", 98], ["notes.txt", 17_000]]);
  const [listed] = (await call("site_project_list")).projects;
  assert.deepEqual([listed.name, listed.purpose, listed.kind, listed.about, listed.files], ["acme-landing", "site", "static", acme.about, 3]);
  assert.ok(Date.parse(listed.lastChange) > 0);
  assert.deepEqual(await call("site_file_delete", { project: "acme-landing", path: "notes.txt" }), { deleted: "notes.txt" });
  assert.match((await call("site_file_delete", { project: "acme-landing", path: "notes.txt" })).error, /no file/);
  assert.match((await call("site_file_delete", { project: "acme-landing", path: "app" })).error, /folder/);
  assert.match((await call("site_file_list", { project: "other-site" })).error, /no site project/);
});

test("project grep finds literal lines in an approved existing folder without a GitHub permission", async t => {
  const { base, call, said, asks, ran } = await workspace(t);
  const repo = join(base, "existing-repo");
  await mkdir(join(repo, "src"), { recursive: true });
  await writeFile(join(repo, "src", "page.js"), "header\nFind [literal]\nfind [literal]\n");
  await writeFile(join(repo, ".env"), "Find [literal]");
  await writeFile(join(repo, "binary.bin"), Buffer.from("Find [literal]\0"));
  await mkdir(join(repo, ".ssh"));
  await writeFile(join(repo, ".ssh", "scratch"), "Find [literal]");
  await writeFile(join(base, "outside.txt"), "Find [literal]");
  await symlink(join(base, "outside.txt"), join(repo, "link.txt"));
  const project = "existing-repo";
  const search = { project, query: "Find [literal]" };
  assert.match((await call("site_file_grep", search)).error, /no site project/);
  said.push(/Let the site tools work in the folder/);
  assert.equal((await call("site_folder_add", { name: project, path: repo })).added, project);
  const approvals = asks.length;
  assert.deepEqual(await call("site_file_grep", search, "goal"), {
    matches: [{ path: "src/page.js", line: 2, text: "Find [literal]" }], truncated: false, skippedLarge: 0, unreadable: 0,
  });
  const limited = await call("site_file_grep", { ...search, directory: "src", caseSensitive: false, limit: 1 });
  assert.deepEqual(limited.matches.map(match => match.line), [2]);
  assert.equal(limited.truncated, true);
  assert.match((await call("site_file_grep", { ...search, directory: ".ssh" })).error, /excluded/);
  assert.match((await call("site_file_grep", { ...search, directory: ".." })).error, /inside the project/);
  assert.equal(asks.length, approvals);
  assert.deepEqual(ran, []);
});

test("a path through two dots, an absolute path, a path into the .git folder, a path to the project's record and a link out of the project are refused", async t => {
  const { base, root, call } = await workspace(t);
  await call("site_project_create", acme);
  await mkdir(join(root, "acme-landing", ".git", "hooks"), { recursive: true });
  await mkdir(join(base, "elsewhere"));
  await writeFile(join(base, "elsewhere", "private.txt"), "not the assistant's");
  await symlink(join(base, "elsewhere"), join(root, "acme-landing", "shared"));
  await symlink(join(base, "elsewhere", "new.txt"), join(root, "acme-landing", "dangling.txt"));
  await symlink(join(root, "acme-landing", ".git"), join(root, "acme-landing", "history"));
  const record = await readFile(join(root, ".records", "acme-landing.json"), "utf8");
  const refusedPaths = ["../outside.html", "pages/../../outside.html", "/etc/hosts", join(base, "elsewhere", "x.html"), ".git/hooks/pre-commit", ".GIT/config", "pages/.git/config",
    "../.records/acme-landing.json", join(root, ".records", "acme-landing.json"), "shared/private.txt", "shared/new.txt", "dangling.txt", "history/hooks/pre-commit", "./index.html", "pages//index.html", "pages/", "a b.html", "a\\b.html", "x".repeat(201)];
  for (const path of refusedPaths) {
    for (const [name, more] of [["site_file_write", { content: "x" }], ["site_file_edit", { find: "a", replace: "b" }], ["site_file_delete", {}], ["site_file_fetch", { url: "https://images.example/a.png" }]]) {
      if (name === "site_file_delete" && path === "dangling.txt") continue;
      const result = await call(name, { project: "acme-landing", path, ...more });
      assert.ok(result.invalid || typeof result.error === "string", `${name} ${path.slice(0, 40)}`);
    }
  }
  assert.deepEqual(await call("site_file_delete", { project: acme.name, path: "dangling.txt" }), { deleted: "dangling.txt" });
  for (const path of ["../outside.html", ".git/config", "shared/private.txt", "history/config", "../.records/acme-landing.json"]) {
    const result = await call("site_file_read", { project: "acme-landing", path });
    assert.ok(typeof result.error === "string" && !result.content, `reading ${path}`);
  }
  assert.match((await call("site_file_write", { project: "acme-landing", path: ".git/hooks/pre-commit", content: "x" })).error, /\.git folder belongs to git/);
  for (const name of ["site_file_read", "site_file_list"]) assert.deepEqual(await call(name, { project: ".records", path: "acme-landing.json" }), { invalid: true }, "the records folder is not a project");
  assert.match((await call("site_file_write", { project: "acme-landing", path: "shared/new.txt", content: "x" })).error, /leaves the project folder/);
  assert.equal(await readFile(join(root, ".records", "acme-landing.json"), "utf8"), record);
  assert.deepEqual(await readdir(join(root, ".records")), ["acme-landing.json"]);
  assert.deepEqual(await readdir(join(base, "elsewhere")), ["private.txt"]);
  assert.deepEqual(await readdir(join(root, "acme-landing", ".git", "hooks")), []);
  assert.deepEqual(await readdir(base), ["bin", "elsewhere", "home", "sites"]);
  assert.equal((await call("site_file_write", { project: "acme-landing", path: ".github/workflows/pages.yml", content: "on: push\n" })).saved, ".github/workflows/pages.yml");
  assert.equal((await call("site_file_write", { project: "acme-landing", path: ".gitignore", content: "node_modules\n" })).saved, ".gitignore");
  assert.equal((await call("site_file_write", { project: "acme-landing", path: "site.json", content: "{}\n" })).saved, "site.json", "a file of the site's own by that name is an ordinary file");
  assert.equal(await readFile(join(root, ".records", "acme-landing.json"), "utf8"), record);
});

test("an artifact and a site each land in their own folder, share one set of names, and are worked on by name alone", async t => {
  const { base, root, artifacts, ran, said, call } = await workspace(t);
  const report = { name: "q4-report", purpose: "artifact", kind: "static", about: "The fourth-quarter sales dashboard, shared by link." };
  assert.deepEqual(await call("site_project_create", report), { created: "q4-report", purpose: "artifact", kind: "static" });
  assert.deepEqual(await call("site_project_create", acme), { created: "acme-landing", purpose: "site", kind: "static" });
  assert.deepEqual([await readdir(artifacts), await readdir(root)], [[".records", "q4-report"], [".records", "acme-landing"]]);
  assert.equal((await stat(join(artifacts, "q4-report"))).mode & 0o777, 0o700);
  assert.equal(JSON.parse(await readFile(join(artifacts, ".records", "q4-report.json"), "utf8")).purpose, "artifact");
  assert.deepEqual(await readdir(join(artifacts, "q4-report")), [], "an artifact's folder holds no record file either");
  for (const taken of [{ ...report, purpose: "site" }, { ...acme, purpose: "artifact" }, report]) {
    assert.deepEqual(await call("site_project_create", taken), { error: "A site project by that name already exists." }, `${taken.name} as ${taken.purpose}`);
  }
  assert.deepEqual([await readdir(artifacts), await readdir(root)], [[".records", "q4-report"], [".records", "acme-landing"]], "a refused name makes no folder under the other purpose");
  for (const purpose of ["page", "", undefined]) assert.deepEqual(await call("site_project_create", { ...acme, name: "other-site", purpose }), { invalid: true });

  for (const [project, folder] of [["q4-report", artifacts], ["acme-landing", root]]) {
    assert.equal((await call("site_file_write", { project, path: "index.html", content: `<h1>${project}</h1>\n` })).saved, "index.html");
    assert.equal(await readFile(join(folder, project, "index.html"), "utf8"), `<h1>${project}</h1>\n`);
    assert.equal((await call("site_file_edit", { project, path: "index.html", find: "h1>", replace: "h2>", all: true })).replaced, 2);
    assert.equal((await call("site_file_read", { project, path: "index.html" })).content, `<h2>${project}</h2>\n`);
    assert.deepEqual((await call("site_file_list", { project })).files.map(file => file.path), ["index.html"]);
    assert.equal((await call("site_command", { project, program: "git", args: ["status"] })).class, "read");
    assert.equal(ran.at(-1).options.cwd, join(folder, project), "a command runs in the folder the project is in");
    assert.equal((await call("site_command", { project, program: "vercel", args: ["deploy"] })).needsPermission.project, project);
  }
  said.push(/^Set site permission: Vercel, for the project q4-report, allow$/);
  assert.equal((await call("site_permission", { provider: "vercel", scope: { project: "q4-report" }, allow: true })).saved, true);
  assert.equal((await call("site_command", { project: "q4-report", program: "vercel", args: ["deploy"] })).exitCode, 0, "permission works the same for an artifact");
  assert.deepEqual(await call("site_file_delete", { project: "q4-report", path: "index.html" }), { deleted: "index.html" });
  assert.deepEqual((await call("site_project_list")).projects.map(item => [item.name, item.purpose, item.files]), [["acme-landing", "site", 1], ["q4-report", "artifact", 0]]);
  assert.deepEqual(await readdir(base), ["artifacts", "bin", "home", "sites"]);
});

test("a file is copied from a skill's own folder into a project with identical bytes, and nothing from outside that folder or over 5 MB is", async t => {
  const { base, root, call } = await workspace(t, { maxFiles: 4, maxBytes: 6_000_000 });
  const skills = join(base, "own-skills");
  const bytes = Buffer.from([0, 255, 137, 80, 78, 71, 13, 10, 26, 10, 0, 1, 2, 3]);
  await mkdir(join(skills, "house-charts", "examples"), { recursive: true });
  await mkdir(join(skills, "other-skill"));
  await mkdir(join(base, "elsewhere"));
  await writeFile(join(skills, "house-charts", "SKILL.md"), "---\nname: house-charts\ndescription: \"Charts in the house style.\"\n---\n\nUse the examples.\n");
  await writeFile(join(skills, "house-charts", "examples", "chart.bin"), bytes);
  await writeFile(join(skills, "house-charts", "examples", "huge.js"), Buffer.alloc(5_000_001, 97));
  await writeFile(join(skills, "house-charts", "examples", "most.js"), Buffer.alloc(5_000_000, 97));
  await writeFile(join(skills, "other-skill", "private.txt"), "another skill's file");
  await writeFile(join(base, "elsewhere", "private.txt"), "not a skill's file");
  await symlink(join(base, "elsewhere", "private.txt"), join(skills, "house-charts", "examples", "linked.txt"));
  await symlink(join(base, "elsewhere"), join(skills, "house-charts", "shared"));
  useSkillHome(skills);
  t.after(() => useSkillHome(null));
  await call("site_project_create", acme);
  const copy = (resource, path = "vendor/chart.bin", skill = "house-charts") => call("site_file_copy", { project: "acme-landing", path, skill, resource });

  assert.deepEqual(await copy("examples/chart.bin"), { saved: "vendor/chart.bin", bytes: bytes.length, from: "house-charts/examples/chart.bin" });
  assert.deepEqual(await readFile(join(root, "acme-landing", "vendor", "chart.bin")), bytes);
  const library = "examples/echarts/vendor/echarts.min.js";
  const builtIn = await readFile(new URL(`../skills/dashboard-reporting-design/${library}`, import.meta.url));
  assert.equal((await copy(library, "vendor/echarts.min.js", "dashboard-reporting-design")).bytes, builtIn.length);
  assert.ok(builtIn.equals(await readFile(join(root, "acme-landing", "vendor", "echarts.min.js"))), "a built-in skill's file arrives byte for byte");

  const notPart = { error: "That file is not part of that skill." };
  for (const resource of ["../other-skill/private.txt", "examples/../../other-skill/private.txt", "..", join(skills, "house-charts", "SKILL.md"), "/etc/hosts",
    "examples/linked.txt", "shared/private.txt", "."]) {
    assert.deepEqual(await copy(resource, "taken.txt"), notPart, resource);
  }
  assert.deepEqual(await copy("examples/huge.js", "huge.js"), { error: "That file is larger than 5 MB." });
  assert.match((await copy("examples/missing.js", "missing.js")).error, /no file at that path/);
  assert.match((await copy("examples", "examples.js")).error, /one file at a time/);
  assert.match((await copy("SKILL.md", "notes.md", "no-such-skill")).error, /No skill has that name/);
  assert.deepEqual(await copy("SKILL.md", "notes.md", "../house-charts"), { invalid: true });
  for (const path of ["../outside.js", ".git/hooks/pre-commit", "/etc/hosts"]) assert.equal(typeof (await copy("examples/chart.bin", path)).error, "string", path);
  assert.match((await copy("examples/most.js", "most.js")).error, /at most 6 MB/, "a copy counts toward the project's byte total");
  assert.equal((await copy("SKILL.md", "a.md")).saved, "a.md");
  assert.equal((await copy("SKILL.md", "b.md")).saved, "b.md");
  assert.match((await copy("SKILL.md", "c.md")).error, /at most 4 files/, "and toward its file count");
  assert.deepEqual((await call("site_file_list", { project: "acme-landing" })).files.map(file => file.path), ["a.md", "b.md", "vendor/chart.bin", "vendor/echarts.min.js"]);
  assert.deepEqual(await readdir(join(base, "elsewhere")), ["private.txt"]);
});

test("a project stops taking files at its file count and at its byte total", async t => {
  const { call } = await workspace(t, { maxFiles: 3, maxBytes: 1000 });
  await call("site_project_create", acme);
  for (const path of ["a.html", "b.html", "c.html"]) assert.equal((await call("site_file_write", { project: "acme-landing", path, content: "x".repeat(100) })).bytes, 100);
  assert.match((await call("site_file_write", { project: "acme-landing", path: "d.html", content: "x" })).error, /at most 3 files/);
  assert.equal((await call("site_file_write", { project: "acme-landing", path: "a.html", content: "y".repeat(800) })).bytes, 800, "replacing a file is not one more file");
  assert.match((await call("site_file_write", { project: "acme-landing", path: "b.html", content: "y".repeat(101) })).error, /at most/);
  assert.match((await call("site_file_edit", { project: "acme-landing", path: "b.html", find: "x", replace: "xx", all: true })).error, /at most/);
  assert.equal((await call("site_file_read", { project: "acme-landing", path: "b.html" })).content, "x".repeat(100));
  assert.deepEqual((await call("site_file_list", { project: "acme-landing" })).files.map(file => file.bytes), [800, 100, 100]);
});

test("an image is fetched into the project only from an https address that serves an image of at most 5 MB", async t => {
  const asked = [];
  const served = {
    "https://images.example/logo.png": () => new Response(new Uint8Array([137, 80, 78, 71, 0, 1]), { headers: { "content-type": "image/png" } }),
    "https://images.example/page": () => new Response("<html>", { headers: { "content-type": "text/html" } }),
    "https://images.example/huge.jpg": () => new Response(new Uint8Array(5_000_001), { headers: { "content-type": "image/jpeg" } }),
    "https://images.example/gone.png": () => new Response("no", { status: 404, headers: { "content-type": "image/png" } }),
  };
  const { root, call } = await workspace(t, { download: async (url, given) => {
    asked.push([url, given.redirect]);
    return served[url]();
  } });
  await call("site_project_create", acme);
  assert.deepEqual(await call("site_file_fetch", { project: "acme-landing", path: "images/logo.png", url: "https://images.example/logo.png" }), { saved: "images/logo.png", bytes: 6, type: "image/png" });
  assert.deepEqual([...await readFile(join(root, "acme-landing", "images", "logo.png"))], [137, 80, 78, 71, 0, 1]);
  assert.match((await call("site_file_read", { project: "acme-landing", path: "images/logo.png" })).error, /not text/);
  assert.match((await call("site_file_fetch", { project: "acme-landing", path: "a.png", url: "https://images.example/page" })).error, /does not serve an image/);
  assert.match((await call("site_file_fetch", { project: "acme-landing", path: "a.png", url: "https://images.example/huge.jpg" })).error, /larger than 5 MB/);
  assert.match((await call("site_file_fetch", { project: "acme-landing", path: "a.png", url: "https://images.example/gone.png" })).error, /could not be downloaded/);
  for (const url of ["http://images.example/logo.png", "https://localhost/logo.png", "https://192.168.1.4/logo.png", "https://user:pass@images.example/logo.png", "file:///etc/hosts.png"]) {
    assert.match((await call("site_file_fetch", { project: "acme-landing", path: "a.png", url })).error, /https:\/\/|web address/, url);
  }
  assert.equal(asked.length, 4, "an address that is refused is never requested");
  assert.deepEqual((await call("site_file_list", { project: "acme-landing" })).files.map(file => file.path), ["images/logo.png"]);
});

test("a reading command and a local command run with no question, in the project folder, with no shell and only the environment they need", async t => {
  const { bin, home, root, ran, asks, call } = await workspace(t, {
    env: { GH_TOKEN: "made-up-github-value", OPENROUTER_API_KEY: "made-up-model-value", PATH: "/somewhere/else", EDITOR: "vim" },
    execute: async () => ({ stdout: "On branch main\n", stderr: "" }),
  });
  await call("site_project_create", acme);
  assert.deepEqual(await call("site_command", { project: "acme-landing", program: "git", args: ["status"] }), { exitCode: 0, class: "read", stdout: "On branch main\n", stderr: "" });
  assert.equal((await call("site_command", { project: "acme-landing", program: "git", args: ["commit", "-m", "First version; echo $HOME | cat"], timeoutSeconds: 30 }, "goal")).class, "local");
  assert.equal((await call("site_command", { project: "acme-landing", program: "vercel", args: ["whoami"] }, "goal")).class, "read");
  assert.equal((await call("site_command", { project: "acme-landing", program: "netlify", args: ["deploy", "--help"] }, "goal")).class, "read");
  assert.deepEqual(asks, [], "nothing was asked of Alex");
  assert.deepEqual(ran.map(item => [item.file, item.args]), [[join(bin, "git"), ["status"]], [join(bin, "git"), ["commit", "-m", "First version; echo $HOME | cat"]],
    [join(bin, "vercel"), ["whoami"]], [join(bin, "netlify"), ["deploy", "--help"]]], "the program and each argument stay separate items all the way to the process call");
  const [first, second] = ran.map(item => item.options);
  assert.deepEqual([first.cwd, first.shell, first.timeout, first.maxBuffer, second.timeout], [join(root, "acme-landing"), false, 120_000, 2_000_000, 30_000]);
  assert.deepEqual(first.env, { HOME: home, PATH: `${bin}:/bin`, CI: "1", NO_COLOR: "1", GH_PROMPT_DISABLED: "1", GIT_TERMINAL_PROMPT: "0", VERCEL_TELEMETRY_DISABLED: "1", NPM_CONFIG_PREFIX: join(home, ".npm-global"), GH_TOKEN: "made-up-github-value" });
  for (const args of [{ project: "acme-landing", program: "git", args: ["status"], timeoutSeconds: 5 }, { project: "acme-landing", program: "git", args: "status" },
    { project: "acme-landing", program: "git", args: ["status"], shell: true }]) assert.deepEqual(await call("site_command", args), { invalid: true });
});

test("the real search path is Homebrew, the local and package-manager folders and the system folder, in that order", async t => {
  const options = [];
  const sites = createSites({ roots: { artifact: join(tmpdir(), "aa-artifacts-unused"), site: join(tmpdir(), "aa-sites-unused") }, env: { HOME: "/Users/someone" }, execute: async (file, args, given) => (options.push(given), { stdout: "", stderr: "" }) });
  const state = {};
  const status = sites.tools({ state, run: "goal", ask: async () => false }).find(tool => tool.name === "site_connect_status");
  const result = await status.run({ service: "github" });
  if (result.error) return t.skip("gh is not installed on this machine");
  assert.equal(options[0].env.PATH, "/opt/homebrew/bin:/usr/local/bin:/Users/someone/.local/bin:/Users/someone/.npm-global/bin:/Users/someone/.bun/bin:/Users/someone/.volta/bin:/Users/someone/.cargo/bin:/Users/someone/Library/pnpm:/usr/bin:/bin");
  assert.equal(options[0].cwd, "/Users/someone");
});

test("an outward command with no grant returns the permission question and runs nothing, then runs after a project grant there and after an always grant everywhere", async t => {
  const { ran, asks, said, state, call } = await workspace(t, { execute: async () => ({ stdout: "https://acme-landing-abc123.vercel.app\n", stderr: "" }) });
  await call("site_project_create", acme);
  await call("site_project_create", { ...acme, name: "other-site" });
  const deploy = project => call("site_command", { project, program: "vercel", args: ["deploy", "--yes"] });
  assert.deepEqual(await deploy("acme-landing"), { needsPermission: { provider: "vercel", project: "acme-landing",
    question: "May I use Vercel for the project acme-landing? You can say yes for this project, yes always, or no." } });
  assert.equal((await call("site_command", { project: "acme-landing", program: "git", args: ["push", "-u", "origin", "main"] }, "goal")).code, "production_requires_conversation");
  assert.deepEqual(ran, [], "nothing ran");
  assert.deepEqual(asks, ["Run in the site project acme-landing: vercel deploy --yes"]);

  assert.deepEqual(await call("site_permission", { provider: "vercel", scope: { project: "acme-landing" }, allow: true }), { error: "Alex's own texts do not say that." });
  assert.equal(state.autonomy?.settings?.sitePermissions, undefined);
  said.push(/^Set site permission: Vercel, for the project acme-landing, allow$/);
  assert.deepEqual(await call("site_permission", { provider: "vercel", scope: { project: "acme-landing" }, allow: true }),
    { saved: true, permissions: { always: [], projects: { "acme-landing": ["vercel"] } } });
  assert.deepEqual(await deploy("acme-landing"), { exitCode: 0, class: "outward", stdout: "https://acme-landing-abc123.vercel.app\n", stderr: "" });
  assert.equal((await call("site_command", { project: "acme-landing", program: "vercel", args: [] }, "goal")).class, "outward", "the grant holds in background work too");
  assert.equal((await deploy("other-site")).needsPermission.project, "other-site", "a project grant covers that project only");
  assert.equal((await call("site_command", { project: "acme-landing", program: "gh", args: ["repo", "create", "acme/landing", "--public"] })).needsPermission.provider, "github",
    "a grant for one service is not a grant for another");
  assert.equal(ran.length, 2);

  said.push(/^Set site permission: GitHub, always, for every project, allow$/);
  assert.deepEqual((await call("site_permission", { provider: "gh", scope: "always", allow: true })).permissions, { always: ["github"], projects: { "acme-landing": ["vercel"] } });
  assert.equal((await call("site_command", { project: "other-site", program: "git", args: ["push", "-u", "origin", "main"] }, "goal")).code, "production_requires_conversation");
  said.push(/Publish to production: Run in the site project other-site: git push -u origin main$/);
  assert.equal((await call("site_command", { project: "other-site", program: "git", args: ["push", "-u", "origin", "main"] })).exitCode, 0);
  assert.equal((await call("site_command", { project: "acme-landing", program: "gh", args: ["repo", "create", "acme/landing", "--public"] })).exitCode, 0);
  assert.equal(ran.length, 4);

  said.push(/^Set site permission: (GitHub|Vercel), .*, do not allow$/);
  await call("site_permission", { provider: "github", scope: "always", allow: false });
  assert.deepEqual((await call("site_permission", { provider: "vercel", scope: { project: "acme-landing" }, allow: false })).permissions, { always: [], projects: {} });
  assert.ok((await deploy("acme-landing")).needsPermission);
  assert.match((await call("site_permission", { provider: "vercel", scope: { project: "missing-site" }, allow: true })).error, /no site project/);
  assert.match((await call("site_permission", { provider: "wrangler", scope: "always", allow: true })).error, /not switched on/);
  assert.equal(ran.length, 4);
});

test("an outward command with no grant runs when Alex asked for exactly that just now", async t => {
  const { ran, said, state, call } = await workspace(t);
  await call("site_project_create", acme);
  said.push(/Publish to production: Run in the site project acme-landing: vercel deploy --prod$/);
  assert.equal((await call("site_command", { project: "acme-landing", program: "vercel", args: ["deploy", "--prod"] })).exitCode, 0);
  assert.ok((await call("site_command", { project: "acme-landing", program: "vercel", args: ["deploy"] })).needsPermission, "his words covered one command, not the service");
  assert.equal(ran.length, 1);
  assert.equal(state.autonomy?.settings?.sitePermissions, undefined, "asking once records no grant");
});

test("a project preview grant covers the preview without covering other commands or production", async t => {
  const { call, said, ran } = await workspace(t);
  await call("site_project_create", acme);
  said.push(/^Set site permission/);
  assert.equal((await call("site_permission", { provider: "vercel-preview", scope: { project: acme.name }, allow: true })).saved, true);
  const deploy = args => call("site_command", { project: acme.name, program: "vercel", args });
  assert.equal((await deploy(["deploy"])).exitCode, 0);
  assert.ok((await deploy(["env", "add", "PUBLIC_NAME"])).needsPermission);
  assert.match((await deploy(["deploy", "--prod"])).error, /production needs Alex's instruction/);
  assert.match((await deploy(["deploy", "--target", "custom"])).error, /production needs/);
  const github = args => call("site_command", { project: acme.name, program: "gh", args });
  assert.match((await github(["pr", "-R", "Owner/repo", "merge", "12"])).error, /production needs/);
  assert.match((await github(["api", "--method", "PUT", "repos/Owner/repo/pulls/12/merge"])).error, /production needs/);
  assert.match((await call("site_command", { project: acme.name, program: "git",
    args: ["push", "--dry-run", "--no-dry-run", "origin", "main"] })).error, /production needs/);
  assert.equal(ran.length, 1);
  assert.equal((await github(["api", "--method", "GET", "repos/Owner/repo"])).exitCode, 0);
});

test("a scope-specific build grant works in background and keeps provider tokens out of npm", async t => {
  const { call, said, ran } = await workspace(t, { installed: ["npm"], env: { GH_TOKEN: madeUpToken } });
  await call("site_project_create", acme);
  await call("site_file_write", { project: acme.name, path: "package.json", content: '{"scripts":{"build":"node build.mjs"}}' });
  await call("site_file_write", { project: acme.name, path: "package-lock.json", content: "{}" });
  assert.equal((await call("site_project_task", { project: acme.name, task: "build" }, "goal")).needsPermission.provider, "project-build");
  said.push(/^Set site permission/);
  assert.match((await call("site_permission", { provider: "project-build", scope: "always", allow: true })).error, /one project/);
  assert.equal((await call("site_permission", { provider: "project-build", scope: { project: acme.name }, allow: true })).saved, true);
  assert.equal((await call("site_project_task", { project: acme.name, task: "install" }, "goal")).exitCode, 0);
  await call("site_file_write", { project: acme.name, path: "npm-shrinkwrap.json", content: "{}" });
  assert.equal((await call("site_project_task", { project: acme.name, task: "install" }, "goal")).exitCode, 0);
  assert.equal((await call("site_project_task", { project: acme.name, task: "build" }, "goal")).exitCode, 0);
  const install = ["ci", "--include=dev", "--include=optional", "--ignore-scripts", "--no-audit", "--no-fund"];
  assert.deepEqual(ran.map(item => item.args), [install, install, ["run", "build"]]);
  assert.ok(ran.every(item => !item.options.env.GH_TOKEN));
});

test("an approved Next.js preview restores missing locked dependencies before starting", async t => {
  let failInstall = true;
  const { bin, root, call, said, ran } = await workspace(t, {
    installed: ["npm"], chrome: process.execPath, env: { GH_TOKEN: madeUpToken },
    execute: async (_file, _args, { cwd }) => {
      if (failInstall) throw Object.assign(new Error("npm failed"), { code: 1, stderr: "registry unavailable" });
      await mkdir(join(cwd, "node_modules", ".bin"), { recursive: true });
      await writeFile(join(cwd, "node_modules", ".bin", "next"), "", { mode: 0o700 });
      return {};
    },
  });
  const args = { project: acme.name, kind: "nextjs" };
  const run = () => call("site_local_preview", args, "goal");
  const directory = join(root, acme.name);
  await call("site_project_create", { ...acme, kind: "nextjs" });
  await writeFile(join(directory, "package.json"), JSON.stringify({ dependencies: { next: "16.0.0" }, scripts: { dev: "next dev" } }));
  const launches = join(directory, "launches");
  await writeFile(join(bin, "npm"), '#!/bin/sh\n[ "$1 $2" = "run dev" ] && echo preview >> launches\nexit 1\n', { mode: 0o700 });
  assert.equal((await run()).needsPermission.provider, "project-build");
  assert.equal(ran.length, 0);
  said.push(/^Set site permission/);
  assert.equal((await call("site_permission", { provider: "project-build", scope: { project: acme.name }, allow: true })).saved, true);
  assert.match((await run()).error, /lock\.json/);
  assert.equal(ran.length, 0);

  await writeFile(join(directory, "npm-shrinkwrap.json"), "{}");
  assert.deepEqual(await run(), {
    error: "npm could not restore the locked dependencies for this Next.js preview.", detail: "registry unavailable",
  });
  await assert.rejects(stat(launches), { code: "ENOENT" });
  failInstall = false;
  assert.match((await run()).error, /preview could not run/);
  assert.match((await run()).error, /preview could not run/);
  assert.equal(await readFile(launches, "utf8"), "preview\npreview\n");
  assert.deepEqual(ran.map(item => item.args), Array.from({ length: 2 }, () => ["ci", "--include=dev", "--include=optional", "--ignore-scripts", "--no-audit", "--no-fund"]));
  assert.ok(ran.every(item => !item.options.env.GH_TOKEN));
});

test("the GitHub sync tool works in background without a push or deploy grant", async t => {
  const downloaded = [];
  const { call, ran } = await workspace(t, { repositoryGit: async (args, cwd) => downloaded.push({ args, cwd }),
    execute: (_file, args) => ({ stdout: args.includes("HEAD") ? "abc123\n" : "" }) });
  await call("site_project_create", acme);
  assert.deepEqual(await call("site_repo_sync", { project: acme.name, repository: "acme/landing", operation: "clone" }, "goal"),
    { repository: "acme/landing", operation: "clone", commit: "abc123" });
  assert.deepEqual(downloaded[0].args, ["clone", "--no-recurse-submodules", "--", "https://github.com/acme/landing.git", "."]);
  assert.ok(!ran.some(item => item.args.includes("push")));
  assert.match((await call("site_repo_sync", { project: acme.name, repository: "acme/elsewhere", operation: "fetch" })).error, /does not match/);
  assert.equal(downloaded.length, 1);
});

test("GitHub fast-forward uses the configured origin branch and prunes stale refs", async t => {
  const downloaded = [];
  const output = {
    "--show-prefix": "", "remote.origin.url": "https://github.com/acme/landing.git",
    "HEAD": "local-work", "branch.local-work.remote": "origin", "branch.local-work.merge": "refs/heads/release",
  };
  const { call, ran } = await workspace(t, {
    repositoryGit: async args => downloaded.push(args),
    execute: (_file, args) => ({ stdout: output[args.at(-1)] ?? "" }),
  });
  await call("site_project_create", acme);
  const result = await call("site_repo_sync", { project: acme.name, repository: "acme/landing", operation: "fast-forward" });
  assert.equal(result.operation, "fast-forward");
  assert.ok(downloaded[0].includes("--prune"));
  assert.ok(ran.some(({ args }) => args.includes("merge") && args.at(-1) === "refs/remotes/origin/release"));
});

test("a command that deletes or force-pushes never runs on a grant, only when Alex asked for exactly that", async t => {
  const { ran, asks, said, call } = await workspace(t);
  await call("site_project_create", acme);
  said.push(/^Set site permission/);
  await call("site_permission", { provider: "vercel", scope: "always", allow: true });
  await call("site_permission", { provider: "github", scope: { project: "acme-landing" }, allow: true });
  await call("site_permission", { provider: "netlify", scope: "always", allow: true });
  const destructive = [["vercel", ["rm", "acme-landing", "--yes"]], ["vercel", ["project", "rm", "acme-landing"]], ["gh", ["repo", "delete", "acme/landing", "--yes"]],
    ["git", ["push", "--force"]], ["git", ["push", "origin", ":main"]], ["netlify", ["sites:delete", "0d3a9d7f"]], ["gh", ["api", "repos/acme/landing", "-X", "DELETE"]]];
  for (const [program, args] of destructive) {
    for (const run of ["conversation", "goal"]) {
      const result = await call("site_command", { project: "acme-landing", program, args }, run);
      assert.match(result.error, /only when Alex asks for exactly that/, `${program} ${args.join(" ")}`);
      assert.equal(result.needsPermission, undefined, "there is no grant to ask for");
    }
  }
  assert.deepEqual(ran, []);
  assert.ok(asks.includes("Run in the site project acme-landing: vercel rm acme-landing --yes"));
  said.push(/^Run in the site project acme-landing: vercel rm acme-landing --yes$/);
  assert.deepEqual(await call("site_command", { project: "acme-landing", program: "vercel", args: ["rm", "acme-landing", "--yes"] }), { exitCode: 0, class: "destructive", stdout: "", stderr: "" });
  assert.deepEqual(ran.map(item => item.args), [["rm", "acme-landing", "--yes"]]);
});

test("a refused argument, a program that is not switched on and a program that is not installed all run nothing", async t => {
  const { ran, asks, said, call } = await workspace(t, { installed: ["git", "gh", "wrangler"] });
  await call("site_project_create", acme);
  said.push(/./);
  const run = (program, args, project = "acme-landing") => call("site_command", { project, program, args });
  assert.match((await run("git", ["-c", "core.sshCommand=open", "push"])).error, /names another program to run/);
  assert.match((await run("git", ["config", "core.hooksPath", "hooks"])).error, /user\.name or user\.email/);
  assert.match((await run("git", ["add", "../other-site/index.html"])).error, /outside the project folder/);
  assert.match((await run("git", ["add", "/etc/hosts"])).error, /outside the project folder/);
  assert.match((await run("gh", ["auth", "token"])).error, /token is never printed/);
  assert.match((await run("gh", ["auth", "login", "--web"])).error, /site_connect/);
  assert.match((await run("git", Array.from({ length: 41 }, () => "a"))).error, /at most 40/);
  assert.equal((await run("wrangler", ["whoami"])).error, "That program is not switched on. Alex can tell you to add it, or add it to EA_SITE_PROGRAMS in the settings file.");
  assert.equal((await run("/bin/sh", ["-c", "true"])).error, "That program is not switched on. Alex can tell you to add it, or add it to EA_SITE_PROGRAMS in the settings file.");
  assert.match((await run("vercel", ["whoami"])).error, /not found in the folders the site tools look in: .*site_program_list.*brew/);
  assert.match((await run("git", ["status"], "missing-site")).error, /no site project/);
  assert.deepEqual(ran, []);
  assert.deepEqual(asks, [], "a refused command is never put to Alex's words");
});

test("tokens in a command's output are hidden, long output keeps its end, and a failed or stopped command comes back as a result", async t => {
  const carried = "made-up-carried-" + "7".repeat(24);
  const outputs = {
    status: async () => { throw Object.assign(new Error("Command failed"), { code: 1, stdout: `Logged in\n  - Token: ${madeUpToken}\n`, stderr: `error: bad credentials for github_pat_${"A1".repeat(20)}\n` }); },
    whoami: async () => ({ stdout: `VERCEL_TOKEN=${"k".repeat(24)} and ${carried} and vcp_${"b2".repeat(15)}\n{"access_token":"${"c".repeat(40)}"}\nAuthorization: Bearer ${"d".repeat(30)}\nnfp_${"e3".repeat(20)}\n`, stderr: "" }),
    log: async () => ({ stdout: "a".repeat(20_000) + "END", stderr: "b".repeat(9000) + "END" }),
    diff: async () => { throw Object.assign(new Error("timed out"), { killed: true, signal: "SIGTERM", code: null, stdout: "partial", stderr: "" }); },
    show: async () => { throw Object.assign(new Error("too much"), { code: "ERR_CHILD_PROCESS_STDIO_MAXBUFFER", stdout: "x", stderr: "" }); },
    describe: async () => { throw Object.assign(new Error("spawn EACCES"), { code: "EACCES" }); },
  };
  const { call } = await workspace(t, { env: { VERCEL_TOKEN: carried }, execute: (file, args) => outputs[args.at(-1)]() });
  await call("site_project_create", acme);
  assert.deepEqual(await call("site_command", { project: "acme-landing", program: "gh", args: ["auth", "status"] }),
    { exitCode: 1, class: "read", stdout: "Logged in\n  - Token: hidden\n", stderr: "error: bad credentials for hidden\n" });
  const shown = await call("site_command", { project: "acme-landing", program: "vercel", args: ["whoami"] });
  assert.equal(shown.stdout, "VERCEL_TOKEN=hidden and hidden and hidden\n{\"access_token\":\"hidden\"}\nAuthorization: Bearer hidden\nhidden\n");
  const long = await call("site_command", { project: "acme-landing", program: "git", args: ["log"] });
  assert.deepEqual([long.stdout.length, long.stdout.endsWith("aaaEND"), long.stderr.length, long.stderr.endsWith("bbbEND")], [12_000, true, 4_000, true]);
  assert.deepEqual(await call("site_command", { project: "acme-landing", program: "git", args: ["diff"], timeoutSeconds: 15 }),
    { exitCode: null, class: "read", stdout: "partial", stderr: "", note: "The command was stopped after 15 seconds." });
  assert.match((await call("site_command", { project: "acme-landing", program: "git", args: ["show"] })).note, /more than 2 MB/);
  assert.match((await call("site_command", { project: "acme-landing", program: "git", args: ["describe"] })).note, /could not be started/);
});

test("in a background run the permission, program, folder and sign-in tools are not offered, the rest are, and none carries a write flag", async t => {
  const { tools } = await workspace(t);
  const everywhere = ["site_project_create", "site_project_list", "site_file_write", "site_file_edit", "site_file_read", "site_file_list", "site_file_grep", "site_file_delete", "site_file_fetch", "site_file_copy", "site_command", "site_repo_sync", "site_project_task", "site_local_preview", "site_connect_status", "site_program_list", "connections_overview", "github_repos_list", "github_work_list", "vercel_read", "site_program_discover"];
  assert.deepEqual(tools("conversation").map(tool => tool.name), [...everywhere.slice(0, 14), "cli_find", "cli_run", "site_program_add", "site_program_remove", "site_folder_add", "site_folder_remove", "site_connect", "site_connect_status", "site_program_list", "connections_overview", "github_repos_list", "github_work_list", "vercel_read", "site_program_discover", "site_permission"]);
  for (const run of ["goal", "sweep", "nightly", "scheduled"]) assert.deepEqual(tools(run).map(tool => tool.name), everywhere, run);
  for (const tool of tools("conversation")) {
    assert.deepEqual([tool.write, tool.outward], [undefined, undefined], `${tool.name} decides for itself and carries no flag`);
    assert.ok(tool.description.length > 20 && typeof tool.run === "function" && tool.schema.safeParse({ extra: 1 }).success === false, tool.name);
  }
  const text = name => tools("conversation").find(tool => tool.name === name).description;
  assert.match(text("site_command"), /Approval mode set to Proceed/);
  assert.equal(text("site_folder_add"), "Let the site tools work in a folder that already exists on this Mac, such as a code repository, under a short name. Use it only when Alex names the folder and asks. After that the name works as a project in every site tool.");
  assert.equal(text("site_file_copy"), "Copy one file from a skill's own folder into a site project, for example the chart library or a working example from dashboard-reporting-design. Use it for files too large or too exact to write out yourself.");
  assert.equal(text("site_program_add"), "Switch on one more command-line program for the site tools, such as wrangler, aws or npm. Use it only when Alex names the program and asks for it. It must already be installed on this Mac.");
  assert.equal(text("site_connect"), "Start the sign-in for GitHub, Vercel, Netlify or another enabled program on this Mac, and get back the link, and the code if there is one, to text to Alex. He opens the link on any device and approves. Use it when a reading command shows the service is not signed in and he wants it connected. Then check with site_connect_status.");
  assert.match(text("site_permission"), /vercel-production to let one linked Vercel project deploy live/);
});

test("a program Alex added runs only after a grant, whatever its arguments, and removing it forgets its permissions", async t => {
  const { ran, asks, said, state, call } = await workspace(t, { installed: ["git", "gh", "vercel", "netlify", "wrangler"] });
  await call("site_project_create", acme);
  assert.deepEqual(await call("site_program_add", { name: "wrangler" }), { error: "Alex's own texts do not say that." });
  assert.deepEqual(asks, ["Let the site tools run the program wrangler"]);
  said.push(/^Let the site tools run the program /);
  assert.match((await call("site_program_add", { name: "aws" })).error, /not found in the folders the site tools look in/);
  for (const name of ["bin/sh", "../wrangler", "Wrangler", "-rf", ""]) assert.deepEqual(await call("site_program_add", { name }), { invalid: true }, name);
  assert.deepEqual(await call("site_program_add", { name: "wrangler" }), { added: "wrangler", programs: ["git", "gh", "vercel", "netlify", "wrangler"] });
  assert.deepEqual(state.autonomy.settings.sitePrograms, ["wrangler"]);

  for (const args of [["whoami"], ["status"], ["ls"], ["pages", "project", "list"], ["pages", "deploy", "."], ["--dry-run"], []]) {
    for (const run of ["conversation", "goal"]) {
      assert.deepEqual(await call("site_command", { project: "acme-landing", program: "wrangler", args }, run), { needsPermission: { provider: "wrangler", project: "acme-landing",
        question: "May I use wrangler for the project acme-landing? You can say yes for this project, yes always, or no." } }, args.join(" "));
    }
  }
  assert.deepEqual(ran, []);
  assert.equal((await call("site_command", { project: "acme-landing", program: "wrangler", args: ["--help"] }, "goal")).class, "read", "its help can be read without asking");
  said.push(/^Set site permission: (wrangler|Vercel), /);
  await call("site_permission", { provider: "wrangler", scope: { project: "acme-landing" }, allow: true });
  await call("site_permission", { provider: "wrangler", scope: "always", allow: true });
  await call("site_permission", { provider: "vercel", scope: { project: "acme-landing" }, allow: true });
  assert.equal((await call("site_command", { project: "acme-landing", program: "wrangler", args: ["pages", "deploy", "."] }, "goal")).class, "outward");
  assert.equal(ran.length, 2);
  assert.equal(settingsSchema.safeParse(state.autonomy.settings).success, true, "what the site tools save fits the assistant's settings");

  assert.match((await call("site_program_remove", { name: "git" })).error, /on from the start/);
  assert.match((await call("site_program_remove", { name: "aws" })).error, /was not added/);
  assert.deepEqual(await call("site_program_remove", { name: "wrangler" }), { removed: "wrangler", programs: ["git", "gh", "vercel", "netlify"] });
  assert.deepEqual(state.autonomy.settings, { sitePrograms: [], sitePermissions: { always: [], projects: { "acme-landing": ["vercel"] } } });
  assert.match((await call("site_command", { project: "acme-landing", program: "wrangler", args: ["whoami"] })).error, /not switched on/);
  assert.equal(settingsSchema.safeParse(state.autonomy.settings).success, true);
});

test("the settings keep at most 20 added programs, and a name is a program name there exactly when the rules say so", () => {
  for (const name of ["wrangler", "aws", "g++", "python3.12", "7z", "a".repeat(40), "Wrangler", "bin/sh", "-rf", ".hidden", "", "a".repeat(41)]) {
    assert.equal(settingsSchema.safeParse({ sitePrograms: [name] }).success, programName.test(name), name);
    assert.equal(settingsSchema.safeParse({ sitePermissions: { always: [name] } }).success, programName.test(name), name);
  }
  assert.equal(settingsSchema.safeParse({ sitePrograms: Array.from({ length: 21 }, (_, index) => `p${index}`) }).success, false);
  assert.equal(settingsSchema.safeParse({ sitePermissions: { always: Array.from({ length: 25 }, (_, index) => `p${index}`) } }).success, false);
  assert.equal(settingsSchema.safeParse({ sitePermissions: { projects: Object.fromEntries(Array.from({ length: 61 }, (_, index) => [`site-${index}`, ["vercel"]])) } }).success, false);
  assert.equal(settingsSchema.safeParse({ sitePermissions: { projects: { "Not A Project": ["vercel"] } } }).success, false);
  assert.equal(settingsSchema.safeParse({ siteAccounts: { github: "someone", vercel: "someone-else" } }).success, true);
  assert.equal(settingsSchema.safeParse({ siteAccounts: { netlify: "someone" } }).success, false);
  assert.equal(settingsSchema.safeParse({ siteAccounts: { github: "a".repeat(81) } }).success, false);
});

test("what each sign-in program really prints without a terminal gives its link, and its code when it has one", () => {
  assert.deepEqual(signInDetails(printed.gh), { addresses: ["https://github.com/login/device"], code: "7B2K-Q9XD", likely: true });
  assert.deepEqual(signInDetails(printed.vercel), { addresses: ["https://vercel.com/oauth/device?user_code=KQXD-WMPT"], code: "KQXD-WMPT", likely: true });
  assert.deepEqual(signInDetails(printed.netlify),
    { addresses: ["https://app.netlify.com/authorize?response_type=ticket&ticket=0123456789abcdef0123456789abcdef&utm_source=cli&utm_campaign=integrations"], likely: true });
  assert.deepEqual(signInDetails(printed.netlifySignedIn), { addresses: [], likely: false });
  assert.deepEqual(signInDetails("\u001b[1mOpen\u001b[0m (https://login.example/activate). Your code is \u001b[33mAB12-CD34\u001b[0m, not this-word or ABCD-EFGH-IJKL.\nDocs: https://docs.example/cli"),
    { addresses: ["https://login.example/activate"], code: "AB12-CD34", likely: true });
  assert.deepEqual(signInDetails("See https://docs.example/cli/about-telemetry"), { addresses: ["https://docs.example/cli/about-telemetry"], likely: false });
});

test("site_connect starts the sign-in with no shell and one newline typed, and returns the address and the code and nothing else from the output", async t => {
  const { bin, home, started, asks, said, ran, call } = await workspace(t, {
    start: (file, args) => fakeProcess(args[0] === "auth" ? { stderr: printed.gh + `debug: token ${madeUpToken}\n` } : { stderr: printed.vercel }),
  });
  assert.deepEqual(await call("site_connect", { service: "github" }), { error: "Alex's own texts do not say that." });
  assert.deepEqual([asks, started], [["Sign this Mac in to GitHub"], []]);
  said.push(/^Sign this Mac in to (GitHub|Vercel)$/);
  assert.deepEqual(await call("site_connect", { service: "github" }), { service: "github", addresses: ["https://github.com/login/device"], code: "7B2K-Q9XD",
    note: "Send him the link, and the code if there is one. The sign-in stays open for ten minutes." });
  const [{ file, args, options, child }] = started;
  assert.deepEqual([file, args], [join(bin, "gh"), ["auth", "login", "--hostname", "github.com", "--git-protocol", "https", "--web"]]);
  assert.deepEqual([options.cwd, options.shell, options.stdio, options.env.HOME, options.env.GH_PROMPT_DISABLED], [home, false, ["pipe", "pipe", "pipe"], home, "1"]);
  assert.deepEqual(child.typed, ["\n"]);
  assert.equal(child.killed, undefined, "the sign-in is left running for him to approve");

  assert.match((await call("site_connect", { service: "github" })).error, /already waiting/);
  assert.match((await call("site_connect", { service: "gh" })).error, /already waiting/, "gh is the same service as github");
  assert.equal(started.length, 1);
  assert.deepEqual(await call("site_connect", { service: "vercel" }), { service: "vercel", addresses: ["https://vercel.com/oauth/device?user_code=KQXD-WMPT"], code: "KQXD-WMPT",
    note: "Send him the link, and the code if there is one. The sign-in stays open for ten minutes." });
  assert.equal(started.length, 2, "a different service signs in at the same time");

  assert.deepEqual(await call("site_connect_status", { service: "github" }, "goal"), { service: "github", signedIn: true, signIn: "waiting" });
  await pause(200);
  assert.equal(child.killed, true, "an abandoned sign-in is stopped");
  assert.equal((await call("site_connect_status", { service: "github" })).signIn, "timed out");
  assert.equal((await call("site_connect", { service: "github" })).code, "7B2K-Q9XD", "after it timed out another can be started");
  assert.equal(ran.every(item => item.args.join(" ") !== "auth login"), true);
});

test("a sign-in that finishes is reported as finished, and one that prints no link is explained", async t => {
  const scripts = {
    gh: () => fakeProcess({ stderr: printed.gh, exit: 0, after: 5 }),
    netlify: () => fakeProcess({ stdout: printed.netlifySignedIn, exit: 0 }),
    vercel: () => fakeProcess({ stderr: "Error: this needs a terminal\n", exit: 1 }),
    wrangler: () => fakeProcess({ stdout: "Waiting for a key press...\n" }),
  };
  const { bin, started, said, call } = await workspace(t, { installed: ["git", "gh", "vercel", "netlify", "wrangler"], start: file => scripts[file.slice(bin.length + 1)]() });
  said.push(/./);
  assert.equal((await call("site_connect", { service: "github" })).code, "7B2K-Q9XD");
  assert.equal((await call("site_connect_status", { service: "github" })).signIn, "finished");
  assert.match((await call("site_connect", { service: "netlify" })).error, /may already be signed in/);
  assert.equal((await call("site_connect", { service: "vercel" })).error, "This program cannot sign in without a terminal. Run its sign-in once on the Mac.");
  assert.equal((await call("site_connect_status", { service: "vercel" })).signIn, undefined);

  assert.match((await call("site_connect", { service: "wrangler", args: ["login"] })).error, /not switched on/);
  await call("site_program_add", { name: "wrangler" });
  assert.match((await call("site_connect", { service: "wrangler" })).error, /sign-in arguments/);
  assert.match((await call("site_connect", { service: "wrangler", args: ["login", "--config=../other"] })).error, /outside the project folder/);
  const before = started.length;
  assert.equal((await call("site_connect", { service: "wrangler", args: ["login"] })).error, "This program cannot sign in without a terminal. Run its sign-in once on the Mac.");
  assert.deepEqual([started.length, started.at(-1).args, started.at(-1).child.killed], [before + 1, ["login"], true], "a sign-in that shows no link is stopped, not left waiting");
  assert.match((await call("site_connect_status", { service: "wrangler" })).note, /No check is built in/);
  assert.equal((await call("site_connect", { service: "git" })).service, "github", "git signs in through gh");
});

test("site_connect_status saves the GitHub account name and never returns the token line the reading command prints", async t => {
  let signedIn = true;
  const { home, ran, state, call } = await workspace(t, { execute: async (file, args) => {
    if (!signedIn) throw Object.assign(new Error("Command failed"), { code: 1, stdout: "", stderr: "You are not logged into any GitHub hosts." });
    if (args[0] === "auth") return { stdout: `github.com\n  Logged in to github.com account octo-owner (keyring)\n  - Token: ${madeUpToken}\n`, stderr: "" };
    if (args[0] === "api" && args[1] === "user") return { stdout: "octo-owner\n", stderr: "" };
    if (args[0] === "whoami") return { stdout: "acme-team-owner\n", stderr: "> Vercel CLI\n" };
    return { stdout: `{"email":"owner@example.com","token":"${madeUpToken}"}`, stderr: "" };
  } });
  const github = await call("site_connect_status", { service: "github" }, "goal");
  assert.deepEqual(github, { service: "github", signedIn: true, account: "octo-owner" });
  assert.deepEqual(ran.map(item => item.args), [["auth", "status"], ["api", "user", "--jq", ".login"]]);
  assert.deepEqual([ran[0].options.cwd, ran[0].options.shell, ran[0].options.timeout], [home, false, 30_000]);
  assert.deepEqual(await call("site_connect_status", { service: "vercel" }), { service: "vercel", signedIn: true, account: "acme-team-owner" });
  const netlify = await call("site_connect_status", { service: "netlify" });
  assert.deepEqual(netlify, { service: "netlify", signedIn: true });
  assert.deepEqual(ran.at(-1).args, ["api", "getCurrentUser"]);
  assert.deepEqual(state.autonomy.settings.siteAccounts, { github: "octo-owner", vercel: "acme-team-owner" });
  assert.equal(settingsSchema.safeParse(state.autonomy.settings).success, true);
  assert.doesNotMatch(JSON.stringify([github, netlify, state]), /gho_|Token|owner@example/);

  signedIn = false;
  assert.deepEqual(await call("site_connect_status", { service: "github" }), { service: "github", signedIn: false });
  assert.deepEqual(state.autonomy.settings.siteAccounts, { vercel: "acme-team-owner" }, "a service that is signed out keeps no account name");
  assert.match((await call("site_connect_status", { service: "wrangler" })).error, /not switched on/);
});

test("changes to the settings go through the function the run gives, so a background run can keep them", async t => {
  const { base, bin } = await workspace(t);
  const sites = createSites({ roots: { artifact: join(base, "artifacts"), site: join(base, "sites") }, folders: [bin], env: { HOME: join(base, "home") }, execute: async (file, args) => ({ stdout: args[0] === "api" ? "octo-owner\n" : "", stderr: "" }) });
  const state = {};
  const journal = [];
  const status = sites.tools({ state, run: "goal", ask: async () => false, mutate: change => journal.push(change) }).find(tool => tool.name === "site_connect_status");
  assert.equal((await status.run({ service: "github" })).account, "octo-owner");
  assert.deepEqual(state, {});
  const later = {};
  for (const change of journal) change(later);
  assert.deepEqual(later.autonomy.settings, { siteAccounts: { github: "octo-owner" } });
});

const notSaid = { error: "Alex's own texts do not say that." };
const programFolder = fileURLToPath(new URL("..", import.meta.url));

async function repository(base) {
  const repo = join(base, "code", "my-repo");
  await mkdir(join(repo, ".git"), { recursive: true });
  await mkdir(join(repo, "src"));
  await writeFile(join(repo, "README.md"), "# Mine\n\nA repository of my own.\n");
  await writeFile(join(repo, "src", "a.js"), "export const a = 1;\n");
  await writeFile(join(repo, "src", "b.js"), "export const b = 2;\n");
  await writeFile(join(repo, ".git", "config"), "[core]\n");
  return repo;
}

test("a command that belongs to no project runs in the workbench folder inside the data folder, which is made on first use for the owner alone", async t => {
  const { base, bin, ran, asks, call } = await workspace(t);
  const bench = join(base, "data", "workbench");
  await assert.rejects(stat(bench), "the workbench does not exist before it is used");
  assert.deepEqual(await call("site_command", { program: "git", args: ["--version"] }, "goal"), { exitCode: 0, class: "read", stdout: "", stderr: "" });
  assert.deepEqual([ran[0].file, ran[0].args, ran[0].options.cwd, ran[0].options.shell], [join(bin, "git"), ["--version"], bench, false]);
  assert.equal((await stat(bench)).mode & 0o777, 0o700);
  assert.equal((await call("site_command", { program: "git", args: ["init"] })).class, "local");
  assert.equal(ran.at(-1).options.cwd, bench);
  assert.match((await call("site_command", { program: "git", args: ["add", "/etc/hosts"] })).error, /outside the project folder/);
  assert.match((await call("site_command", { program: "git", args: ["add", "../../sites/acme-landing/index.html"] })).error, /outside the project folder/);
  assert.match((await call("site_command", { program: "git", args: ["-c", "core.sshCommand=open", "fetch"] })).error, /names another program to run/);
  assert.match((await call("site_command", { program: "brew", args: ["--version"] })).error, /not switched on/);
  assert.deepEqual(await call("site_command", { program: "git", args: "status" }), { invalid: true });
  assert.equal(ran.length, 2);
  assert.deepEqual(asks, [], "a reading or local command with no project asks nothing");
  for (const name of ["general", "workbench"]) {
    assert.deepEqual(await call("site_project_create", { ...acme, name }), { error: "That name is kept for commands that belong to no project. Choose another." });
    assert.deepEqual(await call("site_folder_add", { name, path: base }), { error: "That name is kept for commands that belong to no project. Choose another." });
  }
  assert.deepEqual(await readdir(base), ["bin", "data", "home"], "a refused name makes no folder");
});

test("a program added to the enabled list is found on the search path and run in the workbench, and its consequential commands ask first", async t => {
  const { base, bin, ran, call } = await workspace(t, { installed: ["git", "gh", "vercel", "netlify", "neonctl"], programs: ["git", "gh", "vercel", "netlify", "neonctl"] });
  assert.deepEqual(await call("site_command", { program: "neonctl", args: ["--version"] }), { exitCode: 0, class: "read", stdout: "", stderr: "" });
  assert.deepEqual([ran[0].file, ran[0].args, ran[0].options.cwd, ran[0].options.shell], [join(bin, "neonctl"), ["--version"], join(base, "data", "workbench"), false]);
  assert.deepEqual((await call("site_command", { program: "neonctl", args: ["projects", "list"] })).needsPermission.provider, "neonctl");
  assert.equal(ran.length, 1, "the consequential command did not run");
});

test("an outward command with no project asks with the general question, and runs after a general grant or an always grant but not after another project's grant", async t => {
  const { base, ran, asks, said, state, call } = await workspace(t, { installed: ["git", "gh", "vercel", "netlify", "brew"] });
  said.push(/^Let the site tools run the program brew$/);
  await call("site_program_add", { name: "brew" });
  await call("site_project_create", acme);
  const install = (run = "conversation") => call("site_command", { program: "brew", args: ["install", "ffmpeg"] }, run);
  const question = "May I use brew for general commands on this Mac, such as installing a program? You can say yes, yes always, or no.";
  assert.deepEqual(await install(), { needsPermission: { provider: "brew", project: "general", question } });
  assert.deepEqual(await install("goal"), { needsPermission: { provider: "brew", project: "general", question } });
  assert.equal((await call("site_command", { program: "vercel", args: ["deploy"] })).needsPermission.question,
    "May I use Vercel for general commands on this Mac, such as installing a program? You can say yes, yes always, or no.");
  assert.deepEqual(ran, [], "nothing ran");
  assert.deepEqual(asks.slice(1), ["Run on this Mac, in no project: brew install ffmpeg", "Run on this Mac, in no project: brew install ffmpeg", "Run on this Mac, in no project: vercel deploy"]);

  said.push(/^Set site permission: brew, for the project acme-landing, allow$/);
  await call("site_permission", { provider: "brew", scope: { project: "acme-landing" }, allow: true });
  assert.ok((await install()).needsPermission, "a project's grant does not cover general commands");
  assert.deepEqual(await call("site_permission", { provider: "brew", scope: { project: "general" }, allow: true }), notSaid);
  assert.equal(asks.at(-1), "Set site permission: brew, for general commands on this Mac, allow");
  said.push(/^Set site permission: brew, for general commands on this Mac, allow$/);
  assert.deepEqual(await call("site_permission", { provider: "brew", scope: { project: "general" }, allow: true }),
    { saved: true, permissions: { always: [], projects: { "acme-landing": ["brew"], general: ["brew"] } } });
  assert.equal(settingsSchema.safeParse(state.autonomy.settings).success, true);
  assert.deepEqual(await install("goal"), { exitCode: 0, class: "outward", stdout: "", stderr: "" });
  assert.deepEqual([ran[0].args, ran[0].options.cwd, ran[0].options.shell], [["install", "ffmpeg"], join(base, "data", "workbench"), false]);
  await call("site_project_create", { ...acme, name: "other-site" });
  assert.equal((await call("site_command", { project: "other-site", program: "brew", args: ["install", "ffmpeg"] })).needsPermission.project, "other-site",
    "a general grant does not cover a project");

  assert.ok((await call("site_command", { program: "vercel", args: ["deploy"] })).needsPermission, "a general grant for one program is not a grant for another");
  said.push(/^Set site permission: Vercel, always, for every project, allow$/);
  await call("site_permission", { provider: "vercel", scope: "always", allow: true });
  assert.equal((await call("site_command", { program: "vercel", args: ["deploy"] }, "goal")).exitCode, 0, "an always grant covers general commands too");
  assert.match((await call("site_command", { program: "vercel", args: ["rm", "acme-landing", "--yes"] })).error, /only when Alex asks for exactly that/);
  said.push(/^Run on this Mac, in no project: gh repo create acme\/tools --private$/);
  assert.equal((await call("site_command", { program: "gh", args: ["repo", "create", "acme/tools", "--private"] })).exitCode, 0, "his own words just now cover one command");
  assert.equal(ran.length, 3);

  said.push(/^Set site permission: brew, for general commands on this Mac, do not allow$/);
  assert.deepEqual((await call("site_permission", { provider: "brew", scope: { project: "general" }, allow: false })).permissions, { always: ["vercel"], projects: { "acme-landing": ["brew"] } });
  assert.ok((await install()).needsPermission);
});

test("a folder is named only when Alex's own texts ask for it, and never the whole disk, the assistant's own folders or a place that holds credentials", async t => {
  const { base, home, root, asks, said, state, tools, call } = await workspace(t);
  const repo = await repository(base);
  for (const place of [".ssh", ".gnupg/private-keys-v1.d", ".aws/sso", "Library/Keychains", ".config/aa-personal-assistant", "Projects"]) await mkdir(join(home, place), { recursive: true });
  await mkdir(join(base, "data", "skills"), { recursive: true });
  await symlink(join(home, ".ssh"), join(base, "code", "keys"));
  await call("site_project_create", acme);
  const add = (path, name = "my-repo") => call("site_folder_add", { name, path });

  assert.deepEqual(await add(repo), notSaid);
  assert.deepEqual(asks, [`Let the site tools work in the folder ${repo} under the name my-repo`]);
  assert.equal(state.autonomy?.settings?.siteFolders, undefined);
  said.push(/^Let the site tools work in the folder /);
  const own = /belongs to the assistant itself/;
  const credentials = /holds credentials/;
  const refused = [[join(base, "code", "missing"), /no folder at that path/], [join(repo, "README.md"), /no folder at that path/], ["code/my-repo", /full path/], ["/", /whole disk/],
    [programFolder, own], [join(programFolder, "cloud"), own], [join(base, "data"), own], [join(base, "data", "skills"), own], [root, own], [join(root, "acme-landing"), own],
    ["~/.config/aa-personal-assistant", own], ["~/.ssh", credentials], ["~/.gnupg/private-keys-v1.d", credentials], ["~/.aws", credentials], ["~/.aws/sso", credentials],
    ["~/Library/Keychains", credentials], [join(base, "code", "keys"), credentials]];
  for (const [path, why] of refused) assert.match((await add(path)).error, why, path);
  assert.equal(asks.length, 1, "a folder that is refused is never put to Alex's words");
  assert.match((await add(repo, "acme-landing")).error, /already has that name/);
  for (const name of ["My Repo", "../repo", "my--repo", ""]) assert.deepEqual(await add(repo, name), { invalid: true }, name);
  assert.equal(state.autonomy?.settings?.siteFolders, undefined);

  assert.deepEqual(await add(repo), { added: "my-repo", path: repo });
  assert.deepEqual(await add("~/Projects", "projects"), { added: "projects", path: join(home, "Projects") });
  assert.match((await add(join(base, "code"), "my-repo")).error, /already has that name/);
  assert.deepEqual(await call("site_project_create", { ...acme, name: "my-repo" }), { error: "A named folder already has that name." });
  assert.deepEqual(state.autonomy.settings.siteFolders, { "my-repo": repo, projects: join(home, "Projects") });
  assert.equal(settingsSchema.safeParse(state.autonomy.settings).success, true, "the named folders fit the assistant's settings");
  assert.deepEqual((await call("site_project_list")).projects.map(item => [item.name, item.purpose, item.path]),
    [["acme-landing", "site", undefined], ["my-repo", "folder", repo], ["projects", "folder", join(home, "Projects")]]);
  for (const run of ["goal", "sweep", "nightly", "scheduled"]) assert.equal(tools(run).some(tool => tool.name.startsWith("site_folder_")), false, `a ${run} run cannot name or forget a folder`);

  state.autonomy.settings.siteFolders = Object.fromEntries(Array.from({ length: 30 }, (_, index) => [`folder-${index}`, repo]));
  assert.match((await add(repo, "one-more")).error, /30 named folders is the most/);
  assert.equal(settingsSchema.safeParse({ siteFolders: Object.fromEntries(Array.from({ length: 31 }, (_, index) => [`folder-${index}`, repo])) }).success, false);
  assert.equal(settingsSchema.safeParse({ siteFolders: { "Not A Name": repo } }).success, false);
  assert.equal(settingsSchema.safeParse({ siteFolders: { relative: "code/my-repo" } }).success, false);
});

test("a named folder works as a project for the file tools and for commands, without the file-count and size caps, and its .git folder stays closed", async t => {
  const { base, ran, said, call } = await workspace(t, { maxFiles: 2, maxBytes: 100 });
  const repo = await repository(base);
  await mkdir(join(base, "elsewhere"));
  await symlink(join(base, "elsewhere"), join(repo, "shared"));
  said.push(/^Let the site tools work in the folder /);
  await call("site_folder_add", { name: "my-repo", path: repo });
  const inRepo = (name, more, run) => call(name, { project: "my-repo", ...more }, run);

  assert.deepEqual((await inRepo("site_file_list")).files.map(file => file.path), ["README.md", "src/a.js", "src/b.js"], "it already holds more files than a project may, and the .git folder is not listed");
  assert.deepEqual(await inRepo("site_file_write", { path: "src/c.js", content: "c".repeat(500) }), { saved: "src/c.js", bytes: 500 });
  assert.equal(await readFile(join(repo, "src", "c.js"), "utf8"), "c".repeat(500));
  assert.equal((await inRepo("site_file_edit", { path: "README.md", find: "of my own", replace: "of my very own" })).replaced, 1);
  assert.equal((await inRepo("site_file_read", { path: "README.md" })).content, "# Mine\n\nA repository of my very own.\n");
  assert.deepEqual(await inRepo("site_file_delete", { path: "src/b.js" }), { deleted: "src/b.js" });
  const library = "examples/echarts/vendor/echarts.min.js";
  const builtIn = await readFile(new URL(`../skills/dashboard-reporting-design/${library}`, import.meta.url));
  assert.equal((await inRepo("site_file_copy", { path: "vendor/echarts.min.js", skill: "dashboard-reporting-design", resource: library })).bytes, builtIn.length);
  assert.ok(builtIn.equals(await readFile(join(repo, "vendor", "echarts.min.js"))));
  assert.deepEqual(await inRepo("site_file_write", { path: "big.txt", content: "a".repeat(60_001) }), { invalid: true }, "the limit on one file still holds");

  assert.match((await inRepo("site_file_write", { path: ".git/hooks/pre-commit", content: "x" })).error, /\.git folder belongs to git/);
  assert.equal(typeof (await inRepo("site_file_read", { path: ".git/config" })).error, "string");
  assert.equal(typeof (await inRepo("site_file_write", { path: "../outside.txt", content: "x" })).error, "string");
  assert.match((await inRepo("site_file_write", { path: "shared/new.txt", content: "x" })).error, /leaves the project folder/);
  assert.deepEqual([await readdir(join(base, "elsewhere")), await readdir(join(base, "code")), await readdir(join(repo, ".git"))], [[], ["my-repo"], ["config"]]);

  assert.equal((await inRepo("site_command", { program: "git", args: ["status"] }, "goal")).class, "read");
  assert.deepEqual([ran.at(-1).options.cwd, ran.at(-1).options.shell], [repo, false]);
  assert.match((await inRepo("site_command", { program: "git", args: ["add", join(base, "elsewhere", "x")] })).error, /outside the project folder/);
  assert.match((await inRepo("site_command", { program: "git", args: ["push", "origin", "main"] })).error, /production needs/);
  said.push(/^Set site permission: GitHub, for the project my-repo, allow$/);
  assert.deepEqual((await call("site_permission", { provider: "github", scope: { project: "my-repo" }, allow: true })).permissions, { always: [], projects: { "my-repo": ["github"] } });
  assert.equal((await inRepo("site_command", { program: "git", args: ["push", "origin", "main"] }, "goal")).code, "production_requires_conversation");
  said.push(/Publish to production: Run in the site project my-repo: git push origin main$/);
  assert.equal((await inRepo("site_command", { program: "git", args: ["push", "origin", "main"] })).exitCode, 0);
  assert.equal(ran.length, 2);

  await call("site_project_create", acme);
  for (const path of ["a.html", "b.html"]) assert.equal((await call("site_file_write", { project: "acme-landing", path, content: "x" })).saved, path);
  assert.match((await call("site_file_write", { project: "acme-landing", path: "c.html", content: "x" })).error, /at most 2 files/, "a project the assistant made keeps its caps");
});

test("inside a named folder that holds a credential store or the assistant's own folders, those places stay closed to the file tools", async t => {
  const { base, home, said, call } = await workspace(t);
  await mkdir(join(home, ".ssh"));
  await mkdir(join(home, "notes"));
  await writeFile(join(home, ".ssh", "config"), "Host example\n");
  await writeFile(join(home, "notes", "today.md"), "Call the bank.\n");
  await mkdir(join(base, "data"));
  await writeFile(join(base, "data", "servers.json"), "{}\n");
  said.push(/^Let the site tools work in the folder /);
  assert.deepEqual(await call("site_folder_add", { name: "home", path: "~" }), { added: "home", path: home });
  assert.deepEqual(await call("site_folder_add", { name: "everything", path: base }), { added: "everything", path: base });
  assert.deepEqual((await call("site_file_list", { project: "home" })).files.map(file => file.path), ["notes/today.md"]);
  assert.equal((await call("site_file_read", { project: "home", path: "notes/today.md" })).content, "Call the bank.\n");
  const closed = { error: "That path is in a place the site tools do not work in." };
  assert.deepEqual(await call("site_file_read", { project: "home", path: ".ssh/config" }), closed);
  assert.deepEqual(await call("site_file_write", { project: "home", path: ".ssh/authorized_keys", content: "x" }), closed);
  assert.deepEqual(await call("site_file_write", { project: "home", path: ".aws/credentials", content: "x" }), closed);
  assert.deepEqual(await call("site_file_delete", { project: "home", path: ".ssh/config" }), closed);
  assert.deepEqual(await call("site_file_read", { project: "everything", path: "data/servers.json" }), closed);
  assert.deepEqual(await call("site_file_write", { project: "everything", path: "data/skills/x/SKILL.md", content: "x" }), closed);
  assert.deepEqual(await call("site_file_read", { project: "everything", path: "home/.ssh/config" }), closed);
  assert.equal((await call("site_file_list", { project: "everything" })).files.some(file => /^data\/|\.ssh\//.test(file.path)), false);
  assert.deepEqual([await readdir(join(home, ".ssh")), await readdir(join(base, "data"))], [["config"], ["servers.json"]]);
});

test("removing a named folder forgets its name and its permissions and deletes nothing on the Mac", async t => {
  const { base, asks, said, state, call } = await workspace(t);
  const repo = await repository(base);
  await call("site_project_create", acme);
  said.push(/^Let the site tools work in the folder /, /^Set site permission: /);
  await call("site_folder_add", { name: "my-repo", path: repo });
  await call("site_permission", { provider: "github", scope: { project: "my-repo" }, allow: true });
  await call("site_permission", { provider: "vercel", scope: { project: "acme-landing" }, allow: true });
  await call("site_permission", { provider: "netlify", scope: "always", allow: true });
  const before = [await readdir(repo), await readdir(join(repo, "src")), await readFile(join(repo, "README.md"), "utf8")];

  assert.deepEqual(await call("site_folder_remove", { name: "my-repo" }), notSaid);
  assert.equal(asks.at(-1), "Stop the site tools working in the folder named my-repo");
  assert.deepEqual(state.autonomy.settings.siteFolders, { "my-repo": repo });
  said.push(/^Stop the site tools working in the folder named my-repo$/);
  assert.deepEqual(await call("site_folder_remove", { name: "acme-landing" }), { error: "No folder was given that name." });
  assert.deepEqual(await call("site_folder_remove", { name: "my-repo" }), { removed: "my-repo", path: repo });
  assert.deepEqual(state.autonomy.settings, { siteFolders: {}, sitePermissions: { always: ["netlify"], projects: { "acme-landing": ["vercel"] } } });
  assert.equal(settingsSchema.safeParse(state.autonomy.settings).success, true);
  assert.deepEqual([await readdir(repo), await readdir(join(repo, "src")), await readFile(join(repo, "README.md"), "utf8")], before, "the folder and everything in it are still there");

  assert.match((await call("site_file_read", { project: "my-repo", path: "README.md" })).error, /no site project/);
  assert.match((await call("site_file_write", { project: "my-repo", path: "new.txt", content: "x" })).error, /no site project/);
  assert.match((await call("site_command", { project: "my-repo", program: "git", args: ["status"] })).error, /no site project/);
  assert.match((await call("site_permission", { provider: "github", scope: { project: "my-repo" }, allow: true })).error, /no site project/);
  assert.deepEqual((await call("site_project_list")).projects.map(item => item.name), ["acme-landing"]);
  assert.deepEqual(await call("site_folder_remove", { name: "my-repo" }), { error: "No folder was given that name." });
});

test("a program installed after the assistant started is found on the next call, and the list says where each program is", async t => {
  const { bin, base, call } = await workspace(t, { installed: ["git", "gh"] });
  const later = join(base, "later-bin");
  await mkdir(later);
  const listed = await call("site_program_list");
  assert.deepEqual(listed.programs, [
    { program: "git", installed: true, folder: bin }, { program: "gh", installed: true, folder: bin },
    { program: "vercel", installed: false }, { program: "netlify", installed: false },
  ]);
  assert.deepEqual(listed.searched, [bin]);
  await writeFile(join(bin, "vercel"), "", { mode: 0o755 });
  assert.deepEqual((await call("site_program_list")).programs.find(row => row.program === "vercel"), { program: "vercel", installed: true, folder: bin });
});

test("the folders searched include where npm, bun, volta and nvm put programs", async t => {
  const home = await realpath(await mkdtemp(join(tmpdir(), "aa-home-")));
  t.after(() => rm(home, { recursive: true, force: true }));
  await mkdir(join(home, ".nvm/versions/node/v22.1.0/bin"), { recursive: true });
  const { programFolders } = await import("./sites.mjs");
  const folders = programFolders(home);
  for (const place of [".npm-global/bin", ".bun/bin", ".volta/bin", ".local/bin", ".nvm/versions/node/v22.1.0/bin"]) assert.ok(folders.includes(join(home, place)), place);
  assert.ok(folders.includes("/opt/homebrew/bin") && folders.includes("/usr/local/bin"));
});

test("the connections overview reads the owner's connected accounts through the function the run gives it", async t => {
  const { sites, state } = await (async () => {
    const base = await realpath(await mkdtemp(join(tmpdir(), "aa-sites-")));
    t.after(() => rm(base, { recursive: true, force: true }));
    const bin = join(base, "bin");
    await mkdir(bin);
    return { state: {}, sites: createSites({ roots: { artifact: join(base, "artifacts"), site: join(base, "sites") }, folders: [bin], env: { HOME: base }, execute: async () => ({ stdout: "", stderr: "" }) }) };
  })();
  const inventory = { connections: [{ connectionId: "c1", status: "connected", provider: "vercel", providerAccountEmail: "me@example.com", actionsEnabled: true, readTools: ["list_projects"] }], omittedConnections: 0 };
  const overview = sites.tools({ state, run: "conversation", ask: async () => false, accounts: async () => inventory }).find(tool => tool.name === "connections_overview");
  const vercel = (await overview.run({})).connections.find(row => row.service === "vercel");
  assert.deepEqual([vercel.routes, vercel.connectedAccounts[0].reads], [["account"], ["list_projects"]]);
});

test("a standalone CLI is discovered and run only on an exact request without inheriting service tokens", async t => {
  const { bin, ran, asks, said, state, call } = await workspace(t, { installed: ["fixture-cli"],
    env: { GH_TOKEN: madeUpToken }, execute: async () => ({ stdout: "fixture-cli help" }) });
  const executable = join(bin, "fixture-cli");
  assert.deepEqual(await call("cli_find", { program: "fixture-cli" }), {
    program: "fixture-cli", available: true, executable, registered: false,
  });
  const input = { program: "fixture-cli", args: ["--help"] };
  assert.match((await call("cli_run", input)).error, /current conversation/);
  assert.equal(ran.length, 0);
  said.push(/fixture-cli --help via /);
  assert.equal((await call("cli_run", input)).stdout, "fixture-cli help");
  assert.equal(ran[0].file, executable);
  assert.deepEqual(ran[0].args, ["--help"]);
  assert.equal(ran[0].options.shell, false);
  assert.equal(ran[0].options.env.GH_TOKEN, undefined);
  assert.ok(asks[0].includes(executable));
  assert.equal(state.autonomy, undefined);
});
