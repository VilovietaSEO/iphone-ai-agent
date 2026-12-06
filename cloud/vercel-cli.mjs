import { readFile } from "node:fs/promises";
import { githubRepositoryPattern } from "./sync-github-project.mjs";

const token = process.env.VERCEL_TOKEN;
if (!token) process.exit(2);
const [operation, scope, subject = "", path] = process.argv.slice(2);
if (!/^[a-z0-9][a-z0-9-]{0,63}$/.test(scope ?? "")) process.exit(2);
if (!["verified-team", "projects", "publish-static", "production-target"].includes(operation)) process.exit(2);
if (operation === "production-target" && !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(subject)) process.exit(2);
if (operation === "publish-static" && (!/^[a-z][a-z0-9-]{0,47}$/.test(subject) || !path)) process.exit(2);

const isObject = value => value !== null && typeof value === "object" && !Array.isArray(value);
const isNonemptyString = value => typeof value === "string" && value.trim().length > 0;

async function api(path, fields = {}, body) {
  const url = new URL(path, "https://api.vercel.com");
  for (const [key, value] of Object.entries(fields)) url.searchParams.set(key, value);
  return fetch(url, {
    method: body ? "POST" : "GET", redirect: "error", signal: AbortSignal.timeout(14_000),
    headers: { authorization: "Bearer " + token, ...(body ? { "content-type": "application/json" } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
}

async function decode(response) {
  if (!response.ok) throw new Error();
  const result = await response.json();
  if (!isObject(result)) throw new Error();
  return result;
}

function projectSummary(project) {
  if (!isObject(project) || !isNonemptyString(project.name) || !isNonemptyString(project.id)) throw new Error();
  const { name, id, updatedAt, targets } = project;
  if (Object.hasOwn(project, "updatedAt") && !Number.isFinite(updatedAt)) throw new Error();
  if (Object.hasOwn(project, "targets") && !isObject(targets)) throw new Error();
  const production = targets?.production;
  if (production != null && !isObject(production)) throw new Error();
  const url = production?.url;
  if (production && Object.hasOwn(production, "url") && !isNonemptyString(url)) throw new Error();
  const link = project.link;
  const repo = link?.type === "github" && isNonemptyString(link.org) && isNonemptyString(link.repo) ? `${link.org}/${link.repo}` : "";
  const domains = Array.isArray(project.alias) ? [...new Set(project.alias.map(entry => entry?.domain)
    .filter(domain => typeof domain === "string" && /^[a-z0-9][a-z0-9.-]{1,251}$/i.test(domain)).map(domain => domain.toLowerCase()))].slice(0, 40) : [];
  return { name, id, updatedAt, latestProductionUrl: url === undefined ? undefined : "https://" + url,
    ...(githubRepositoryPattern.test(repo) ? { repository: repo } : {}),
    ...(githubRepositoryPattern.test(repo) && typeof link.productionBranch === "string" && link.productionBranch.length <= 200 ? { productionBranch: link.productionBranch } : {}),
    ...(domains.length ? { domains } : {}) };
}

function fail(code, message) {
  console.error(message);
  process.exit(code);
}

let failure = [3, "Vercel team verification failed."];
try {
  const { teams } = await decode(await api("/v2/teams", { limit: 100 }));
  if (!Array.isArray(teams) || !teams.every(entry =>
    isObject(entry) && isNonemptyString(entry.slug) && isNonemptyString(entry.id))) throw new Error();
  const matchingTeams = teams.filter(entry => entry.slug === scope);
  if (matchingTeams.length !== 1) throw new Error();
  const [team] = matchingTeams;
  const teamId = team.id;
  const plan = team.billing?.plan;
  if (Object.hasOwn(team, "billing") && !isObject(team.billing)) throw new Error();
  if (team.billing && Object.hasOwn(team.billing, "plan") && !isNonemptyString(plan)) throw new Error();
  if (["verified-team", "publish-static"].includes(operation) && !isNonemptyString(plan)) throw new Error();

  if (operation === "verified-team") {
    console.log(JSON.stringify({ slug: team.slug, plan }));
  } else if (operation === "production-target") {
    failure = [3, "Vercel production target verification failed."];
    const project = await decode(await api(`/v9/projects/${encodeURIComponent(subject)}`, { teamId }));
    if (project.name !== subject || project.accountId !== teamId || !isNonemptyString(project.id)) throw new Error();
    console.log(JSON.stringify({ projectId: project.id, orgId: teamId }));
  } else if (operation === "projects") {
    failure = [3, "Vercel project listing failed."];
    const found = [];
    let until;
    for (let page = 0; page < 3; page++) {
      const { projects, pagination } = await decode(await api("/v9/projects", { teamId, limit: 100, ...(subject ? { search: subject } : {}), ...(until ? { until } : {}) }));
      if (!Array.isArray(projects)) throw new Error();
      found.push(...projects.map(projectSummary));
      until = isObject(pagination) && Number.isFinite(pagination.next) ? pagination.next : undefined;
      if (until === undefined) break;
    }
    console.log(JSON.stringify({ projects: found, more: until !== undefined }));
  } else {
    if (plan !== "hobby") process.exit(2);
    failure = [3, "Vercel publish input could not be read."];
    const data = await readFile(path, "utf8");
    if (data.length > 20_000 || !/^[A-Za-z0-9+/]+={0,2}$/.test(data)) process.exit(2);
    // The create call is the collision guard. A conflict stops before any deploy.
    failure = [4, "Vercel project creation could not be confirmed."];
    const created = await api("/v11/projects", { teamId }, { name: subject });
    if (created.status === 409) fail(3, "Vercel project creation returned a conflict.");
    const project = await decode(created);
    if (project.name !== subject || !isNonemptyString(project.id)) throw new Error();

    failure = [4, "Vercel deployment could not be confirmed."];
    const result = await decode(await api("/v13/deployments", { teamId }, {
      name: subject, project: project.id, target: "production",
      files: [{ file: "index.html", data, encoding: "base64" }],
      projectSettings: { framework: null },
    }));
    if (!isNonemptyString(result.id) || typeof result.url !== "string" || !/^[a-z0-9-]+\.vercel\.app$/i.test(result.url)) {
      throw new Error();
    }
    console.log("https://" + result.url + "/");
  }
} catch {
  fail(...failure);
}
