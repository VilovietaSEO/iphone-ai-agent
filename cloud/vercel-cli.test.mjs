import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { createCloud } from "./create-cloud.mjs";

const helper = fileURLToPath(new URL("./vercel-cli.mjs", import.meta.url));
const token = "synthetic-vercel-token";
const vercelScope = "fixture-team";
const teamId = "team_fixture";
const slug = "fixture-guide";
const projectId = "prj_fixture";
const encodedHtml = Buffer.from("<p>Fixture guide</p>").toString("base64");
const project = { name: slug, id: projectId };
const deployment = { id: "dpl_fixture", url: "fixture-deploy.vercel.app" };
const sensitiveText = "fixture-private-provider-body";
const messages = {
  team: "Vercel team verification failed.\n",
  list: "Vercel project listing failed.\n",
  conflict: "Vercel project creation returned a conflict.\n",
  create: "Vercel project creation could not be confirmed.\n",
  deploy: "Vercel deployment could not be confirmed.\n",
};

// The fixture exits independently of the helper's error handling on any unexpected call.
const preload = `
import assert from "node:assert/strict";
import { appendFileSync, readFileSync } from "node:fs";

const expected = JSON.parse(readFileSync("requests.json", "utf8"));
let index = 0;
globalThis.fetch = async (input, options) => {
  const fixture = expected[index++];
  try {
    const actual = { url: String(input), method: options.method,
      body: options.body === undefined ? null : JSON.parse(options.body) };
    appendFileSync("calls.jsonl", JSON.stringify(actual) + "\\n");
    assert.deepEqual(actual, fixture?.request);
    assert.equal(options.headers.authorization, "Bearer " + process.env.VERCEL_TOKEN);
    assert.equal(options.headers["content-type"], actual.method === "POST" ? "application/json" : undefined);
    assert.equal(options.redirect, "error");
  } catch {
    process.stderr.write("Unexpected fixture request.\\n");
    process.exit(97);
  }
  if (fixture.transportError) throw new Error(fixture.transportError);
  return new Response(fixture.raw ?? JSON.stringify(fixture.response), { status: fixture.status ?? 200 });
};
`;

const teamsRead = (plan = "hobby") => ({
  request: { url: "https://api.vercel.com/v2/teams?limit=100", method: "GET", body: null },
  response: { teams: [{ slug: vercelScope + "-other", id: "team_other", billing: { plan: "pro" } },
    { slug: vercelScope, id: teamId, billing: { plan } }] },
});
const projectsRead = response => ({
  request: { url: `https://api.vercel.com/v9/projects?teamId=${teamId}&limit=100&search=guide`, method: "GET", body: null },
  response,
});
const createWrite = (receipt = { response: project }) => ({
  request: { url: `https://api.vercel.com/v11/projects?teamId=${teamId}`, method: "POST", body: { name: slug } },
  ...receipt,
});
const deploymentWrite = (receipt = { response: deployment }) => ({
  request: { url: `https://api.vercel.com/v13/deployments?teamId=${teamId}`, method: "POST",
    body: { name: slug, project: projectId, target: "production",
      files: [{ file: "index.html", data: encodedHtml, encoding: "base64" }], projectSettings: { framework: null } } },
  ...receipt,
});

async function fixtureDirectory(t) {
  const dir = await mkdtemp(join(tmpdir(), "aa-vercel-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  return dir;
}

async function runHelper(t, { operation, requests, scope = vercelScope, withToken = true }) {
  const cwd = await fixtureDirectory(t);
  await Promise.all([
    writeFile(join(cwd, "preload.mjs"), preload),
    writeFile(join(cwd, "requests.json"), JSON.stringify(requests)),
    writeFile(join(cwd, "calls.jsonl"), ""),
    writeFile(join(cwd, "site.b64"), encodedHtml),
  ]);
  const args = operation === "publish-static" ? [slug, join(cwd, "site.b64")] : operation === "projects" ? ["guide"] : operation === "production-target" ? [slug] : [];
  const result = spawnSync(process.execPath, ["--import", join(cwd, "preload.mjs"), helper, operation, scope, ...args], {
    cwd, env: withToken ? { VERCEL_TOKEN: token } : {}, encoding: "utf8", timeout: 5_000,
  });
  const calls = (await readFile(join(cwd, "calls.jsonl"), "utf8")).trim().split("\n").filter(Boolean).map(line => JSON.parse(line));
  assert.ifError(result.error);
  assert.equal(result.signal, null);
  assert.notEqual(result.status, 97, result.stderr);
  assert.deepEqual(calls, requests.map(step => step.request));
  return { status: result.status, stdout: result.stdout, stderr: result.stderr };
}

const success = stdout => ({ status: 0, stdout, stderr: "" });
const failure = (status, stderr = "") => ({ status, stdout: "", stderr });

test("the Vercel production target lookup requires the exact project name and account", async t => {
  const getProject = response => ({ request: { url: `https://api.vercel.com/v9/projects/${slug}?teamId=${teamId}`, method: "GET", body: null }, response });
  assert.deepEqual(await runHelper(t, { operation: "production-target", requests: [teamsRead(), getProject({ ...project, accountId: teamId })] }),
    success(JSON.stringify({ projectId, orgId: teamId }) + "\n"));
  assert.deepEqual(await runHelper(t, { operation: "production-target", requests: [teamsRead(), getProject({ ...project, accountId: "team_other" })] }),
    failure(3, "Vercel production target verification failed.\n"));
  assert.deepEqual(await runHelper(t, { operation: "production-target", requests: [teamsRead(), getProject({ ...project, name: "other-guide", accountId: teamId })] }),
    failure(3, "Vercel production target verification failed.\n"));
});

test("the Vercel helper verifies the exact Hobby team and preserves project projections", async t => {
  assert.deepEqual(await runHelper(t, { operation: "verified-team", requests: [teamsRead()] }),
    success(JSON.stringify({ slug: vercelScope, plan: "hobby" }) + "\n"));
  const production = { name: "other-guide", id: "prj_other", updatedAt: 123,
    targets: { production: { url: "other-guide.vercel.app" } } };
  const summary = { name: production.name, id: production.id, updatedAt: 123,
    latestProductionUrl: "https://other-guide.vercel.app" };
  assert.deepEqual(await runHelper(t, { operation: "projects", requests: [
    teamsRead(), projectsRead({ projects: [{ ...project, targets: { production: null } }, production] }),
  ] }), success(JSON.stringify({ projects: [project, summary], more: false }) + "\n"));
});

test("the Vercel helper follows the pagination cursor and says when there is more", async t => {
  const pageTwo = { request: { url: `https://api.vercel.com/v9/projects?teamId=${teamId}&limit=100&search=guide&until=555`, method: "GET", body: null }, response: { projects: [project] } };
  assert.deepEqual(await runHelper(t, { operation: "projects", requests: [teamsRead(), projectsRead({ projects: [project], pagination: { next: 555 } }), pageTwo] }),
    success(JSON.stringify({ projects: [project, project], more: false }) + "\n"));
});

test("the Vercel helper creates and deploys once and emits the verified URL", async t => {
  assert.deepEqual(await runHelper(t, { operation: "publish-static",
    requests: [teamsRead(), createWrite(), deploymentWrite()] }), success(`https://${deployment.url}/\n`));
});

test("the Vercel helper rejects unavailable or ineligible publication without writing", async t => {
  assert.deepEqual(await runHelper(t, { operation: "publish-static", withToken: false, requests: [] }), failure(2));
  assert.deepEqual(await runHelper(t, { operation: "publish-static", scope: "invalid scope", requests: [] }), failure(2));
  assert.deepEqual(await runHelper(t, { operation: "publish-static", requests: [teamsRead("pro")] }), failure(2));
  for (const response of [null, [], {}, { teams: [null] }, { teams: [{ slug: "other-team", id: teamId }] },
    { teams: [{ slug: vercelScope, id: 123 }] }, { teams: [{ slug: vercelScope, id: teamId }] }]) {
    assert.deepEqual(await runHelper(t, { operation: "publish-static", requests: [{ ...teamsRead(), response }] }),
      failure(3, messages.team));
  }
});

test("the Vercel helper refuses the whole project list when any member is malformed", async t => {
  for (const response of [null, [], {}, { projects: {} }, { projects: [project, null] },
    { projects: [project, { name: "other-guide", id: 123 }] },
    { projects: [project, { ...project, updatedAt: "123" }] },
    { projects: [project, { ...project, targets: null }] },
    { projects: [project, { ...project, targets: { production: { url: 123 } } }] }]) {
    assert.deepEqual(await runHelper(t, { operation: "projects", requests: [teamsRead(), projectsRead(response)] }),
      failure(3, messages.list));
  }
});

test("the Vercel helper stops after an explicit create conflict", async t => {
  assert.deepEqual(await runHelper(t, { operation: "publish-static",
    requests: [teamsRead(), createWrite({ status: 409, raw: sensitiveText })] }), failure(3, messages.conflict));
});

test("the Vercel helper reports uncertainty at the failed mutation without dispatching again", async t => {
  const badResponses = [{ response: null }, { response: [] }, { raw: sensitiveText },
    { transportError: sensitiveText + token }, { status: 503, raw: sensitiveText }];
  for (const receipt of [...badResponses, { response: { ...project, name: "other-guide" } },
    { response: { ...project, id: " " } }]) {
    assert.deepEqual(await runHelper(t, { operation: "publish-static",
      requests: [teamsRead(), createWrite(receipt)] }), failure(4, messages.create));
  }
  for (const receipt of [...badResponses, { response: { ...deployment, id: 123 } },
    { response: { ...deployment, url: "fixture.vercel.app.example.com" } }]) {
    assert.deepEqual(await runHelper(t, { operation: "publish-static",
      requests: [teamsRead(), createWrite(), deploymentWrite(receipt)] }), failure(4, messages.deploy));
  }
});

const draft = {
  provider: "vercel", slug, title: "Fixture guide", description: "A short source guide.",
  sourceProperty: { label: "The source property", url: "https://example.com/guide" },
  sections: [
    { heading: "First topic", body: "Read the first topic.", source: "https://example.com/guide#first" },
    { heading: "Second topic", body: "Read the second topic.", source: "https://example.com/guide#second" },
  ],
  noncommercial: true,
};
const checkBeforeRetry = "I couldn’t verify that publication completed. Check the site status before retrying.";

test("the parent refuses malformed members in every supported project-list wrapper before publishing", async t => {
  const root = await fixtureDirectory(t);
  const calls = [];
  let payload;
  let readbacks = 0;
  const cloud = createCloud({
    root, vercelScope,
    command: async (service, args) => {
      calls.push([service, ...args]);
      if (args[0] === "verified-team") return JSON.stringify({ slug: vercelScope, plan: "hobby" });
      if (args[0] === "projects") return JSON.stringify(payload);
      assert.fail("Malformed preflight must prevent publish-static.");
    },
    request: async () => { readbacks++; throw new Error("Unexpected public readback."); },
    sleep: async () => {},
  });
  const search = cloud.tools.find(tool => tool.name === "vercel_search");
  const stage = cloud.tools.find(tool => tool.name === "stage_static_site");
  const wrappers = [projects => ({ projects }), projects => ({ data: { projects } }), projects => projects];
  await stage.run(draft);
  calls.length = 0;
  for (const wrap of wrappers) {
    payload = wrap([{ name: "other-guide", id: "prj_other" }, { name: "malformed-project" }]);
    await assert.rejects(search.run({ query: slug }), /unrecognized project list/);
    assert.equal(await cloud.publish("vercel", slug), checkBeforeRetry);
    assert.deepEqual(calls.splice(0), [
      ["vercel", "projects", vercelScope, slug],
      ["vercel", "verified-team", vercelScope],
      ["vercel", "projects", vercelScope, slug],
    ]);
    payload = wrap([project]);
    assert.deepEqual(await search.run({ query: slug }), { scope: vercelScope, matched: 1, showing: 1, more: false,
      projects: [{ name: project.name, id: project.id, latestProductionUrl: undefined, updatedAt: undefined }] });
    calls.length = 0;
  }
  assert.equal(readbacks, 0);
  await assert.rejects(readFile(join(root, `vercel-${slug}`, "site.b64")), { code: "ENOENT" });
});

test("the parent keeps its check-before-retry response for an unconfirmed subprocess", async t => {
  const root = await fixtureDirectory(t);
  const calls = [];
  let readbacks = 0;
  const cloud = createCloud({
    root, vercelScope,
    command: async (_service, args) => {
      calls.push(args[0]);
      if (args[0] === "verified-team") return JSON.stringify({ slug: vercelScope, plan: "hobby" });
      if (args[0] === "projects") return JSON.stringify({ projects: [] });
      throw Object.assign(new Error(messages.create), { code: 4 });
    },
    request: async () => { readbacks++; throw new Error("Unexpected public readback."); },
    sleep: async () => {},
  });
  const staged = await cloud.tools.find(tool => tool.name === "stage_static_site").run(draft);
  assert.equal(staged.vercelPlan, "hobby");
  assert.match(staged.publishRequires, /Hobby plan/);
  calls.length = 0;
  assert.equal(await cloud.publish("vercel", slug), checkBeforeRetry);
  assert.deepEqual(calls, ["verified-team", "projects", "publish-static"]);
  assert.equal(readbacks, 0);
  await assert.rejects(readFile(join(root, `vercel-${slug}`, "publish-receipt.json")), { code: "ENOENT" });
});
