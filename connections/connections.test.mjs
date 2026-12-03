import assert from "node:assert/strict";
import { test } from "node:test";
import { buildRepoList, buildWorkList } from "./build-github-command.mjs";
import { buildVercelRead } from "./build-vercel-read.mjs";
import { connectionTools } from "./connection-tools.mjs";
import { describeConnection } from "./describe-connection.mjs";
import { parseGithubRows } from "./parse-github-output.mjs";
import { pickProgramNames } from "./pick-program-names.mjs";
import { readProgramFacts } from "./read-program-facts.mjs";

const facts = (change = {}) => ({ service: "vercel", program: "vercel", switchedOn: true, installed: true, folder: "/home/a/.npm-global/bin", signedIn: true, account: "team-owner", tokenRoute: false, ...change });

test("a connection says its route, what can be seen through it, and the one next step", () => {
  const ready = describeConnection(facts());
  assert.deepEqual([ready.route, ready.next, ready.account], ["program", "Nothing to do.", "team-owner"]);
  assert.match(ready.sees[0], /vercel_read/);
  assert.equal(describeConnection(facts({ tokenRoute: true })).route, "both");
  const notIn = describeConnection(facts({ signedIn: false }));
  assert.deepEqual([notIn.route, notIn.sees, notIn.next], ["none", [], "Start the sign-in with site_connect and send the owner the link."]);
  assert.equal(describeConnection(facts({ signedIn: false, tokenRoute: true })).route, "token");
  assert.match(describeConnection(facts({ installed: false, folder: undefined, signedIn: null })).next, /npm install -g vercel/);
  assert.match(describeConnection(facts({ switchedOn: false, installed: false, folder: undefined, signedIn: null })).next, /site_program_add/);
  assert.match(describeConnection(facts({ service: "github", program: "gh", installed: false, folder: undefined, signedIn: null })).next, /brew install gh/);
  assert.throws(() => describeConnection(facts({ service: "other" })));
});

test("program facts come from finding the program, reading its sign-in and naming the account, and run nothing for a program that is off", async () => {
  const ran = [];
  const run = async (program, args) => {
    ran.push([program, ...args]);
    return args[0] === "whoami" ? { exitCode: 0, stdout: "owner-team\n", stderr: "" } : { exitCode: 1, stdout: "", stderr: "" };
  };
  const found = await readProgramFacts({ service: "vercel", find: async () => "/x/bin/vercel", run, enabled: () => ["vercel"], tokenRoutes: ["vercel"] });
  assert.deepEqual(found, { service: "vercel", program: "vercel", switchedOn: true, installed: true, folder: "/x/bin", signedIn: true, account: "owner-team", tokenRoute: true });
  ran.length = 0;
  const off = await readProgramFacts({ service: "vercel", find: async () => "/x/bin/vercel", run, enabled: () => [], tokenRoutes: [] });
  assert.deepEqual([off.switchedOn, off.installed, off.signedIn, ran], [false, false, null, []]);
  const absent = await readProgramFacts({ service: "github", find: async () => null, run, enabled: () => ["gh"], tokenRoutes: [] });
  assert.deepEqual([absent.installed, absent.signedIn], [false, null]);
  const out = await readProgramFacts({ service: "github", find: async () => "/x/bin/gh", run, enabled: () => ["gh"], tokenRoutes: [] });
  assert.deepEqual([out.installed, out.signedIn, out.account], [true, false, undefined]);
});

test("a Vercel read is built from fixed commands and refuses anything else", () => {
  assert.deepEqual(buildVercelRead({ what: "projects" }), { args: ["project", "ls"] });
  assert.deepEqual(buildVercelRead({ what: "deployments", project: "my-site", scope: "my-team" }), { args: ["--scope", "my-team", "ls", "my-site"] });
  assert.deepEqual(buildVercelRead({ what: "domains" }), { args: ["domains", "ls"] });
  assert.deepEqual(buildVercelRead({ what: "build_logs", deployment: "https://my-site-abc.vercel.app/" }), { args: ["inspect", "https://my-site-abc.vercel.app", "--logs"] });
  for (const bad of [{ what: "env" }, { what: "deployments", project: "My Site" }, { what: "projects", scope: "a b" }, { what: "inspect" },
    { what: "inspect", deployment: "https://evil.example.com" }, { what: "inspect", deployment: "x.vercel.app; rm -rf /" }]) assert.ok(buildVercelRead(bad).error, JSON.stringify(bad));
});

test("GitHub commands are built from fixed shapes with a clamped limit, and need a repository when they must", () => {
  assert.deepEqual(buildRepoList({ limit: 500 }).args.slice(0, 4), ["repo", "list", "--limit", "100"]);
  assert.deepEqual(buildRepoList({ owner: "acme", limit: 5 }).args.slice(0, 5), ["repo", "list", "acme", "--limit", "5"]);
  assert.ok(buildRepoList({ owner: "-x" }).error);
  assert.deepEqual(buildWorkList({ kind: "pull_requests", repo: "acme/site", state: "merged", limit: 3 }).args.slice(0, 9), ["pr", "list", "--repo", "acme/site", "--state", "merged", "--limit", "3", "--json"]);
  assert.deepEqual(buildWorkList({ kind: "runs", repo: "acme/site" }).args.slice(0, 5), ["run", "list", "--repo", "acme/site", "--limit"]);
  assert.deepEqual(buildWorkList({ kind: "review_requests" }).args.slice(0, 5), ["search", "prs", "--review-requested", "@me", "--state"]);
  for (const bad of [{ kind: "pull_requests" }, { kind: "issues", repo: "../etc" }, { kind: "issues", repo: "a/b", state: "x" }, { kind: "delete", repo: "a/b" }]) assert.ok(buildWorkList(bad).error, JSON.stringify(bad));
});

test("GitHub's answer is checked at the boundary and an unexpected shape is an error, not rows", () => {
  const row = { name: "site", owner: { login: "acme" }, url: "https://github.com/acme/site", description: null, isPrivate: true, updatedAt: "2026-12-01T00:00:00Z" };
  assert.deepEqual(parseGithubRows("repos", JSON.stringify([row])).rows[0].owner, { login: "acme" });
  assert.ok(parseGithubRows("repos", JSON.stringify([{ name: "site" }])).error);
  assert.ok(parseGithubRows("repos", "not json").error);
  assert.ok(parseGithubRows("runs", JSON.stringify({ a: 1 })).error);
});

test("a program name is offered only when it is a name a program can have and is not already on", () => {
  const picked = pickProgramNames({ names: ["wrangler", "vercel", ".hidden", "bad name", "aws", "aws", "x;y"], enabled: ["vercel", "git"] });
  assert.deepEqual(picked, { names: ["aws", "wrangler"], more: false });
  assert.equal(pickProgramNames({ names: Array.from({ length: 200 }, (_, i) => "tool" + i), enabled: [] }).more, true);
});

function tools(overrides = {}) {
  const ran = [];
  const run = async (program, args, seconds) => {
    ran.push([program, ...args]);
    if (overrides.missing?.includes(program)) return { missing: true, exitCode: null, stdout: "", stderr: "" };
    return overrides.run ? overrides.run(program, args, seconds) : { exitCode: 0, stdout: "", stderr: "" };
  };
  const list = connectionTools({ find: async program => (overrides.missing?.includes(program) ? null : "/h/.npm-global/bin/" + program), run, enabled: () => ["gh", "vercel", "netlify"],
    tokenRoutes: ["vercel"], userFolders: ["/h/.npm-global/bin", "/h/.bun/bin"],
    listFolder: async folder => (folder.endsWith(".bun/bin") ? [] : ["vercel", "wrangler", "aws", "notes.txt"]), isProgram: async (_folder, name) => !name.includes(".") });
  const call = (name, args = {}) => {
    const tool = list.find(item => item.name === name);
    const parsed = tool.schema.safeParse(args);
    return parsed.success ? tool.run(parsed.data) : Promise.resolve({ invalid: true });
  };
  return { call, ran, list };
}

test("the tools are read-only, strict about their arguments, and named for what they show", () => {
  const { list, call } = tools();
  assert.deepEqual(list.map(tool => tool.name), ["connections_overview", "github_repos_list", "github_work_list", "vercel_read", "site_program_discover"]);
  for (const tool of list) assert.equal(tool.schema.safeParse({ extra: 1 }).success, false, tool.name);
  return Promise.all([call("github_work_list", { kind: "nope" }), call("vercel_read", { what: "env" })]).then(results => assert.deepEqual(results, [{ invalid: true }, { invalid: true }]));
});

test("the overview shows every service with its route and next step, and says whose accounts these are", async () => {
  const { call } = tools({ missing: ["netlify"], run: async (program, args) => (program === "gh" && args[0] === "auth" ? { exitCode: 1, stdout: "", stderr: "" } : { exitCode: 0, stdout: "acct\n", stderr: "" }) });
  const result = await call("connections_overview");
  assert.deepEqual(result.connections.map(row => [row.service, row.route, row.installed, row.signedIn]),
    [["github", "none", true, false], ["vercel", "both", true, true], ["netlify", "none", false, null]]);
  assert.match(result.connections[0].next, /site_connect/);
  assert.match(result.connections[2].next, /netlify-cli/);
  assert.match(result.note, /not visible here/);
});

test("repositories come back with their organisations and say when there may be more", async () => {
  const repo = owner => ({ name: "site", owner: { login: owner }, url: "https://github.com/x/site", description: "d", isPrivate: false, updatedAt: "2026-12-01T00:00:00Z" });
  const { call, ran } = tools({ run: async (program, args) => (args[0] === "api" ? { exitCode: 0, stdout: '["acme","beta"]', stderr: "" } : { exitCode: 0, stdout: JSON.stringify([repo("me"), repo("me")]), stderr: "" }) });
  const result = await call("github_repos_list", { limit: 2 });
  assert.deepEqual([result.count, result.more, result.organisations, result.repos[0].owner], [2, true, ["acme", "beta"], "me"]);
  assert.match(result.note, /more/);
  assert.deepEqual(ran.map(item => item[1]), ["repo", "api"]);
  const own = await call("github_repos_list", { owner: "acme", limit: 30 });
  assert.equal(own.organisations, undefined);
  assert.equal((await tools({ missing: ["gh"] }).call("github_repos_list")).error.includes("connections_overview"), true);
  assert.match((await tools({ run: async () => ({ exitCode: 1, stdout: "", stderr: "" }) }).call("github_repos_list")).error, /site_connect/);
});

test("pull requests, issues and runs are read with a checked shape", async () => {
  const pull = { number: 7, title: "Fix", author: { login: "me" }, updatedAt: "2026-12-01T00:00:00Z", url: "https://github.com/a/b/pull/7", isDraft: false };
  const { call } = tools({ run: async () => ({ exitCode: 0, stdout: JSON.stringify([pull]), stderr: "" }) });
  assert.deepEqual(await call("github_work_list", { kind: "pull_requests", repo: "a/b" }), { kind: "pull_requests", count: 1, more: false, items: [pull] });
  assert.match((await call("github_work_list", { kind: "runs", repo: "a/b" })).error, /expected shape/);
  assert.match((await call("github_work_list", { kind: "issues" })).error, /owner\/name/);
});

test("a Vercel read returns the output, only its end when it is long, and a plain error when the program is missing", async () => {
  const { call, ran } = tools({ run: async () => ({ exitCode: 0, stdout: "x".repeat(15_000), stderr: "" }) });
  const result = await call("vercel_read", { what: "deployments", project: "my-site" });
  assert.deepEqual([result.output.length, result.exitCode, /last 12000/.test(result.note)], [12_000, 0, true]);
  assert.deepEqual(ran[0], ["vercel", "ls", "my-site"]);
  assert.match((await tools({ missing: ["vercel"] }).call("vercel_read", { what: "projects" })).error, /connections_overview/);
  const failed = await tools({ run: async () => ({ exitCode: 1, stdout: "", stderr: "Error: not signed in" }) }).call("vercel_read", { what: "projects" });
  assert.match(failed.note, /site_connect/);
});

test("programs already on the Mac are listed apart from the ones switched on, with Homebrew's list when it is there", async () => {
  const { call } = tools({ run: async (program, args) => (program === "brew" ? { exitCode: 0, stdout: "gh\nwget\nawscli\n", stderr: "" } : { exitCode: 0, stdout: "", stderr: "" }) });
  const result = await call("site_program_discover");
  assert.deepEqual(result.folders, [{ folder: "/h/.npm-global/bin", programs: ["aws", "wrangler"] }]);
  assert.deepEqual(result.homebrew, ["awscli", "wget"]);
  const noBrew = await tools({ missing: ["brew"] }).call("site_program_discover");
  assert.equal(noBrew.homebrew, undefined);
});
