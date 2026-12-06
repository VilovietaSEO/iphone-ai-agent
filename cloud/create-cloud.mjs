import { execFile } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";
import { z } from "zod";

const execute = promisify(execFile);
const forceStopDelayMs = 250;
const childSettlementTimeoutMs = 2_000;
const slug = z.string().regex(/^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/).max(48);
const githubLogin = /^[A-Za-z0-9][A-Za-z0-9-]{0,38}$/;
const scope = /^[a-z0-9][a-z0-9-]{0,63}$/;
const provider = z.enum(["github-pages", "vercel"]);
const text = max => z.string().trim().min(1).max(max);
const https = z.url({ protocol: /^https$/ }).max(600).refine(url => {
  const target = new URL(url);
  return !target.username && !target.password && !target.port && target.hostname.includes(".");
}, "Use a public HTTPS source URL without credentials.");
const site = z.strictObject({
  provider, slug, title: text(100), description: text(220),
  sourceProperty: z.strictObject({ label: text(100), url: https }),
  sections: z.array(z.strictObject({ heading: text(100), body: text(850), source: https })).min(2).max(6),
  noncommercial: z.boolean().describe("Use true only if Alex explicitly described this project as personal or non-commercial."),
});
const gh = "/opt/homebrew/bin/gh";
const node = "/opt/homebrew/bin/node";
const vercelCli = fileURLToPath(new URL("./vercel-cli.mjs", import.meta.url));
const escape = value => value.replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const api = (...paths) => paths.map(path => encodeURIComponent(path)).join("/");
export const cloudCredentialsPath = () => join(homedir(), "Library/Application Support/iPhone-AI-Agent/env_credentials.py");
const credentials = key => ({
  root: cloudCredentialsPath(),
  key: key === "vercel" ? "VERCEL_TOKEN" : "GH_TOKEN",
});

export async function cloudCommand(service, args, cwd, timeout = 25_000, { signal, trackChild } = {}) {
  signal?.throwIfAborted();
  const { root, key } = credentials(service);
  const gitConnection = ["/usr/bin/git", "-c", "credential.helper=", "-c", `credential.https://github.com.helper=!${gh} auth git-credential`,
    "-c", "protocol.allow=never", "-c", "protocol.https.allow=always", "-c", "http.followRedirects=false", "-c", "core.hooksPath=/dev/null"];
  const command = service === "github-git" ? [...gitConnection, ...args]
    : service === "github" ? [gh, ...args] : [node, vercelCli, ...args];
  const result = execute("/usr/bin/python3", [root, "run", "--profile", "AA_CLOUD", "--key", key, "--", ...command], {
    cwd, timeout, signal, maxBuffer: 900_000,
    env: { HOME: homedir(), PATH: "/opt/homebrew/bin:/usr/bin:/bin", GH_PROMPT_DISABLED: "1",
      NO_COLOR: "1", CI: "1", VERCEL_TELEMETRY_DISABLED: "1", GIT_TERMINAL_PROMPT: "0" },
  });
  trackChild?.(result.child);
  return (await result).stdout;
}

export function renderStaticSite(data, canonical) {
  const sections = data.sections.map(({ heading, body, source }) => `<section><h2>${escape(heading)}</h2><p>${escape(body)}</p><a href="${escape(source)}">Source</a></section>`).join("\n");
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="description" content="${escape(data.description)}"><meta name="robots" content="index, follow">
<title>${escape(data.title)}</title><link rel="canonical" href="${escape(canonical)}">
<style>body{margin:0;background:#f7f5ef;color:#22201e;font:17px/1.65 system-ui,sans-serif}main{margin:auto;max-width:740px;padding:clamp(22px,7vw,80px)}h1{font-size:clamp(2.35rem,8vw,4rem);line-height:1.03;letter-spacing:-.04em;margin:0 0 .5em}h2{line-height:1.2;margin-top:1.7em}section{border-top:1px solid #d8d3c8;margin-top:2em}a{color:#943d2c;overflow-wrap:anywhere}p{white-space:pre-line;overflow-wrap:anywhere}</style>
</head><body><main><h1>${escape(data.title)}</h1><p>${escape(data.description)}</p>
<p><a href="${escape(data.sourceProperty.url)}">${escape(data.sourceProperty.label)}</a></p>
${sections}</main></body></html>`;
}

const isObject = value => value !== null && typeof value === "object" && !Array.isArray(value);
const isNonemptyString = value => typeof value === "string" && value.trim().length > 0;

function decodeProjects(raw) {
  const payload = JSON.parse(raw);
  const wrapper = isObject(payload) && !Object.hasOwn(payload, "projects") ? payload.data : payload;
  const projects = Array.isArray(payload) ? payload : isObject(wrapper) ? wrapper.projects : undefined;
  if (!Array.isArray(projects) || !projects.every(project =>
    isObject(project) && isNonemptyString(project.name) && isNonemptyString(project.id) &&
    (!Object.hasOwn(project, "updatedAt") || Number.isFinite(project.updatedAt)) &&
    (!Object.hasOwn(project, "latestProductionUrl") || isNonemptyString(project.latestProductionUrl))
  )) throw new Error("Vercel returned an unrecognized project list.");
  return { projects, more: isObject(payload) && payload.more === true };
}

export function createCloud({ root, githubOwner = "example-owner", vercelScope, command, request = fetch, sleep = delay, signal }) {
  if (!githubLogin.test(githubOwner) || !scope.test(vercelScope)) throw new Error("Cloud identity is invalid.");
  const children = new Set();
  function trackChild(child) {
    let escalation;
    const escalate = () => {
      escalation = setTimeout(() => {
        if (child.pid !== undefined && child.exitCode === null && child.signalCode === null) child.kill("SIGKILL");
      }, forceStopDelayMs);
    };
    signal?.addEventListener("abort", escalate, { once: true });
    const closed = new Promise(resolve => child.once("close", resolve));
    children.add(closed);
    void closed.then(() => {
      clearTimeout(escalation);
      signal?.removeEventListener("abort", escalate);
      children.delete(closed);
    });
  }
  async function run(service, args, cwd = root, timeout) {
    signal?.throwIfAborted();
    const output = await (command
      ? command(service, args, cwd, timeout)
      : cloudCommand(service, args, cwd, timeout, { signal, trackChild }));
    signal?.throwIfAborted();
    return output;
  }
  const jobs = new Set();
  const prepare = () => mkdir(root, { recursive: true, mode: 0o700 });
  const directory = (kind, name) => join(root, kind + "-" + name);
  const sitePath = data => data.provider === "github-pages"
    ? `https://${githubOwner.toLowerCase()}.github.io/${data.slug}/`
    : `https://${data.slug}.vercel.app/`;

  async function listProjects(query = "") {
    await prepare();
    return decodeProjects(await run("vercel", ["projects", vercelScope, query]));
  }
  const findProjects = async query => (await listProjects(query)).projects;

  async function verify(url, html) {
    const expected = html.replace(/\r\n/g, "\n");
    for (let attempt = 0; attempt < 12; attempt++) {
      signal?.throwIfAborted();
      try {
        const timeout = AbortSignal.timeout(7_000);
        const response = await request(url, { redirect: "manual", signal: signal ? AbortSignal.any([signal, timeout]) : timeout });
        if (response.status === 200 && !/noindex|nofollow/i.test(response.headers.get("x-robots-tag") ?? "") &&
          (await response.text()).replace(/\r\n/g, "\n") === expected) return true;
      } catch { /* allow publication to propagate */ }
      signal?.throwIfAborted();
      if (attempt < 11) await (signal ? sleep(10_000, undefined, { signal }) : sleep(10_000));
    }
    return false;
  }

  async function githubPublish(data, folder) {
    const qualified = githubOwner + "/" + data.slug;
    const endpoint = "repos/" + api(githubOwner, data.slug);
    const identity = (await run("github", ["api", "user", "--jq", ".login"])).trim();
    if (identity.toLowerCase() !== githubOwner.toLowerCase()) throw new Error("GitHub authenticated as a different account.");
    try {
      await run("github", ["api", endpoint, "--jq", ".full_name"]);
      throw new Error("That GitHub repository already exists. Choose a fresh name.");
    } catch (error) {
      if (!/HTTP 404/i.test(error.stderr ?? "")) throw error;
    }
    await run("github", ["repo", "create", qualified, "--public", "--description", "Static site published by iPhone AI Agent"]);
    await run("github", ["api", "--method", "PUT", endpoint + "/contents/index.html",
      "-f", "message=Publish static page", "-F", "content=@" + join(folder, "site.b64"), "--jq", ".commit.sha"]);
    const branch = (await run("github", ["api", endpoint, "--jq", ".default_branch"])).trim();
    if (!/^[\w.-]+$/.test(branch)) throw new Error("The publishing branch could not be verified.");
    await run("github", ["api", "--method", "POST", endpoint + "/pages",
      "-f", "source[branch]=" + branch, "-f", "source[path]=/", "--jq", ".html_url"]);
  }

  async function vercelPublish(data, folder, html) {
    const team = JSON.parse(await run("vercel", ["verified-team", vercelScope]));
    if (team.plan !== "hobby") throw new Error("The connected Vercel team is not on the free Hobby plan. Publishing needs an approved commercial scope and spending boundary.");
    if (!data.noncommercial) throw new Error("Vercel Hobby is limited to personal or non-commercial use.");
    if ((await findProjects(data.slug)).some(project => project.name === data.slug)) {
      throw new Error("That Vercel project already exists. Find its local project with site_project_list and use the linked Vercel command workflow to update it.");
    }
    const file = join(folder, "site.b64");
    await writeFile(file, Buffer.from(html).toString("base64"), { mode: 0o600 });
    const url = (await run("vercel", ["publish-static", vercelScope, data.slug, file], folder, 50_000)).trim();
    if (!/^https:\/\/[a-z0-9-]+\.vercel\.app\/?$/i.test(url)) throw new Error("Vercel did not confirm the deployment URL.");
    await writeFile(join(folder, "deployment-url"), url, { mode: 0o600 });
  }

  return {
    read: (service, args, timeout) => run(service, args, root, timeout),
    async resolveVercelTarget(name) {
      await prepare();
      return JSON.parse(await run("vercel", ["production-target", vercelScope, name]));
    },
    repositoryGit: (args, directory) => run("github-git", args, directory, 120_000),
    async settleChildren() {
      let timer;
      try {
        await Promise.race([
          Promise.all([...children]),
          new Promise((_, reject) => {
            timer = setTimeout(() => reject(new Error("Cloud subprocess cleanup timed out.")), childSettlementTimeoutMs);
          }),
        ]);
      } finally {
        clearTimeout(timer);
      }
    },
    tools: [
      { name: "github_search", description: "Search GitHub repositories by keywords or qualifiers, or look up an exact repository. It does not list Alex's own repositories (use github_repos_list) and says nothing about whether a program is installed or signed in (use connections_overview).",
        schema: z.strictObject({ query: z.string().trim().max(120), repository: z.string().regex(/^[\w.-]+\/[\w.-]+$/).max(130).optional() }),
        run: async ({ query, repository }) => {
          await prepare();
          const fields = "name,owner,url,description,isPrivate,updatedAt";
          if (!query && !repository) return { error: "Provide a search query or exact repository." };
          return repository ? JSON.parse(await run("github", ["repo", "view", repository, "--json", fields]))
            : JSON.parse(await run("github", ["search", "repos", "--limit", "8", "--json", fields, "--", query]));
        } },
      { name: "vercel_search", description: "Find a project in the connected Vercel team by name or deployed HTTPS URL. Reports its linked GitHub repository and production branch when Vercel provides them. The search reads through the saved connection.",
        schema: z.strictObject({ query: z.string().trim().max(100).default(""), url: https.optional() }),
        run: async ({ query = "", url }) => {
          const host = url ? new URL(url).hostname.toLowerCase() : null;
          const { projects, more } = await listProjects(host ? "" : query);
          const matches = projects.filter(project => {
            if (!project.name.toLowerCase().includes(query.toLowerCase())) return false;
            if (!host) return true;
            const deployed = URL.canParse(project.latestProductionUrl) ? new URL(project.latestProductionUrl).hostname.toLowerCase() : null;
            return deployed === host || Array.isArray(project.domains) && project.domains.includes(host);
          });
          return { scope: vercelScope, matched: matches.length, showing: Math.min(matches.length, 50), more: more || matches.length > 50,
            projects: matches.slice(0, 50).map(({ name, id, latestProductionUrl, updatedAt, repository, productionBranch }) =>
              ({ name, id, latestProductionUrl, updatedAt, ...(repository ? { repository } : {}), ...(productionBranch ? { productionBranch } : {}) })) };
        } },
      { name: "stage_static_site", description: "Create a small private static draft at a new slug for GitHub Pages or Vercel. Use the site-builder workflow for an existing deployment or a project with full-size local files.",
        schema: site,
        run: async data => {
          await prepare();
          const folder = directory(data.provider, data.slug);
          if (jobs.has(data.provider + ":" + data.slug)) throw new Error("That site is currently publishing.");
          await mkdir(folder, { recursive: true, mode: 0o700 });
          const html = renderStaticSite(data, sitePath(data));
          await writeFile(join(folder, "draft.json"), JSON.stringify(data), { mode: 0o600 });
          await writeFile(join(folder, "index.html"), html, { mode: 0o600 });
          const plan = data.provider === "vercel" ? await run("vercel", ["verified-team", vercelScope]).then(text => JSON.parse(text).plan, () => undefined) : undefined;
          return { status: "staged", slug: data.slug, intendedURL: sitePath(data), route: "a one-page draft published with the saved token, not the Vercel program",
            ...(data.provider === "vercel" ? { vercelPlan: plan ?? "not confirmed", publishRequires: "A team on the free Hobby plan and a site that is personal or non-commercial. Anything else stops at publish." } : {}),
            publishCommand: `Publish ${data.provider === "vercel" ? "Vercel" : "GitHub Pages"} ${data.slug}` };
        } },
    ],
    async publish(kind, name) {
      const identity = provider.parse(kind) + ":" + slug.parse(name);
      if (jobs.has(identity)) return "That site is already publishing.";
      jobs.add(identity);
      try {
        const folder = directory(kind, name);
        const draft = await readFile(join(folder, "draft.json"), "utf8").catch(() => null);
        if (!draft) return "I don’t have a staged draft for that exact site.";
        const data = site.parse(JSON.parse(draft));
        if (data.provider !== kind || data.slug !== name) return "The draft’s publishing target doesn’t match.";
        const url = sitePath(data);
        const html = renderStaticSite(data, url);
        if (kind === "github-pages") {
          await writeFile(join(folder, "site.b64"), Buffer.from(html).toString("base64"), { mode: 0o600 });
          await githubPublish(data, folder);
        } else await vercelPublish(data, folder, html);
        const verified = await verify(url, html);
        signal?.throwIfAborted();
        await writeFile(join(folder, "publish-receipt.json"), JSON.stringify({ url, verified, at: new Date().toISOString() }), { mode: 0o600 });
        return verified ? `Published and verified.\n\n${url}` : `The provider accepted the publish. I couldn’t verify the public page yet.\n\n${url}`;
      } catch (error) {
        if (error.code === undefined && error.cause === undefined &&
            /already exists|different account|Hobby|publishing branch|deployment URL/.test(error.message)) return error.message;
        return "I couldn’t verify that publication completed. Check the site status before retrying.";
      } finally { jobs.delete(identity); }
    },
  };
}
