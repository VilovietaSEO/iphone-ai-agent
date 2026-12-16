import { refuseServerCommand } from "../adapters/refuse-server-command.mjs";
import { execFile, spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { access, constants, lstat, mkdir, readFile, readdir, realpath, rename, rmdir, stat, unlink, writeFile } from "node:fs/promises";
import { readdirSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, isAbsolute, join, resolve, sep } from "node:path";
import { setTimeout as pause } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { z } from "zod";
import { credentialNamePattern } from "../adapters/credentials.mjs";
import { browserFolders, credentialFolders, isCredentialFilename, placeOf, within, withRealPaths } from "../adapters/local-files.mjs";
import { autonomyOf } from "../autonomy/autonomy-state.mjs";
import { skillFolder } from "../skill-system/skills.mjs";
import { connectionTools } from "../connections/connection-tools.mjs";
import { canPublishProduction, checkArguments, classify, defaultPrograms, placesNamed, previewGrantFor, programName, providerOf, signIn } from "./site-command-rules.mjs";
import { searchProjectFiles } from "./search-project-files.mjs";
import { githubRepositoryPattern, syncGitHubProject } from "./sync-github-project.mjs";
import { startStaticPreview, startNextPreview, startPreviewDenyProxy } from "../preview/project-preview-server.mjs";
import { previewActions } from "../preview/preview-actions.mjs";
import { checkPreview } from "../preview/check-preview.mjs";
import { findChrome, launchChrome } from "../preview/launch-chrome.mjs";
import { linkedVercelTarget, sameVercelTarget, standingVercelDeploy, vercelTargetSchema } from "./vercel-production-target.mjs";

const projectPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const project = z.string().regex(projectPattern).max(48).describe("The site project's name: lower-case words joined by hyphens.");
const path = z.string().min(1).max(200).describe("The file's path inside the project, such as index.html or app/page.js.");
const service = z.string().min(1).max(40);
const records = ".records";
const general = "general";
const reserved = [general, "workbench"];
const npmInstall = ["ci", "--include=dev", "--include=optional", "--ignore-scripts", "--no-audit", "--no-fund"];
const missingNpmLock = "A package-lock.json or npm-shrinkwrap.json is needed for a reproducible npm install.";

async function hasNpmLock(directory) {
  const lock = await lstat(join(directory, "npm-shrinkwrap.json")).catch(() => null)
    ?? await lstat(join(directory, "package-lock.json")).catch(() => null);
  return lock?.isFile();
}

const programFolder = resolve(fileURLToPath(new URL("..", import.meta.url)));
const purposes = ["artifact", "site"];
const unlisted = new Set([".git", "node_modules"]);
const buildPermission = "project-build";
const productionPermission = "vercel-production";
const titles = { github: "GitHub", vercel: "Vercel", netlify: "Netlify", [buildPermission]: "local project builds",
  "vercel-preview": "Vercel previews", "netlify-preview": "Netlify previews" };
const projectOnlyPermissions = new Set([buildPermission, "vercel-preview", "netlify-preview"]);
const titled = provider => titles[provider] ?? provider;
const notSaid = "Alex's own texts do not say that.";
const noProject = "There is no site project by that name. See site_project_list.";
const notOn = "That program is not switched on. Alex can tell you to add it, or add it to EA_SITE_PROGRAMS in the settings file.";
const lookedIn = places => `It was not found in the folders the site tools look in: ${places.join(", ")}. If it was just installed, it went somewhere else. Check with site_program_list, and install it with brew, which puts it in /opt/homebrew/bin, where it is always found.`;
const notInSkill = "That file is not part of that skill.";
const reservedName = "That name is kept for commands that belong to no project. Choose another.";
const notWorkedIn = "That path is in a place the site tools do not work in.";
const noTerminal = "This program cannot sign in without a terminal. Run its sign-in once on the Mac.";
const givenToPrograms = /_(?:KEY|TOKEN|SECRET|PASSWORD|ID)$/;
const notGiven = "Only a saved name that ends in _KEY, _TOKEN, _SECRET, _PASSWORD or _ID can be given to a program, because other names can change how a program runs. Save it under such a name.";
const pageSize = 8000;
const tail = (text, most) => (text.length > most ? text.slice(-most) : text);

const tokenShapes = /\b(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|nf[a-z]_[A-Za-z0-9_-]{20,}|vc[a-z]_[A-Za-z0-9_-]{20,})|((?:token|bearer|authorization|secret)\b["']?\s*[:=]?\s*["']?)(?!hidden\b)[A-Za-z0-9_.-]{20,}/gi;
const signInAddress = /device|log-?in|sign-?in|auth|activate|verify|user_code|ticket/i;

const nodeVersionBins = home => {
  const root = join(home, ".nvm/versions/node");
  try { return readdirSync(root).sort().reverse().map(version => join(root, version, "bin")); } catch { return []; }
};

export const programFolders = home => ["/opt/homebrew/bin", "/usr/local/bin", join(home, ".local/bin"), join(home, ".npm-global/bin"), join(home, ".bun/bin"),
  join(home, ".volta/bin"), join(home, ".cargo/bin"), join(home, "Library/pnpm"), ...nodeVersionBins(home), "/usr/bin"];

export function signInDetails(output) {
  const text = String(output).replace(/\x1b\[[0-9;?]*[A-Za-z]/g, "");
  const all = [...new Set((text.match(/https:\/\/[^\s"'<>`]+/g) ?? []).map(address => address.replace(/[.,;:!?)\]]+$/, "")))].filter(address => URL.canParse(address));
  const likely = all.filter(address => signInAddress.test(address));
  const addresses = (likely.length ? likely : all).slice(0, 3);
  const carried = addresses.map(address => new URL(address).searchParams.get("user_code")).find(value => /^[A-Za-z0-9-]{4,20}$/.test(value ?? ""));
  const code = carried ?? /(?<![A-Za-z0-9-])[A-Z0-9]{4}-[A-Z0-9]{4}(?![A-Za-z0-9-])/.exec(all.reduce((rest, address) => rest.replaceAll(address, " "), text))?.[0];
  return { addresses, ...(code ? { code } : {}), likely: likely.length > 0 };
}

function pathProblem(given) {
  const segments = given.split("/");
  if (given.length > 200 || segments.some(segment => !/^[A-Za-z0-9._@()[\]-]+$/.test(segment) || segment === "." || segment === "..")) {
    return "Give a path inside the project, such as index.html or css/site.css, made of letters, digits and . _ - @ ( ) [ ].";
  }
  if (segments.some(segment => segment.toLowerCase() === ".git")) return "The .git folder belongs to git and is changed only by git commands.";
  if (segments.some(isCredentialFilename)) return "That path is in a place the site tools do not work in.";
  return null;
}

export function createSites({
  roots, programs = defaultPrograms, execute = promisify(execFile), start = spawn, download = fetch, env = process.env, maxFiles = 400, maxBytes = 100_000_000,
  resolveVercelTarget, readProductionTargets,
  folders, now = Date.now, waits = {}, workbench = join(dirname(roots.site), "workbench"), protectedFolders = [], credentials: savedKeys, tokenRoutes = [], tokenRun, repositoryGit, chrome,
}) {
  const home = env.HOME || homedir();
  const own = [programFolder, join(home, ".config/aa-personal-assistant"), ...Object.values(roots), workbench, ...protectedFolders];
  const credentials = [...credentialFolders(home), ...browserFolders.map(name => join(home, name))];
  const inside = async (targets, places) => {
    const all = await withRealPaths(places);
    return targets.some(target => all.some(place => within(target, place)));
  };
  const searching = () => folders ?? [...new Set([...programFolders(home), ...(env.PATH ?? "").split(":").filter(isAbsolute)])];
  const { read: readMs = 20_000, settle: settleMs = 1_000, keep: keepMs = 600_000, poll: pollMs = 100 } = waits;
  const carriedTokens = ["GH_TOKEN", "VERCEL_TOKEN", "NETLIFY_AUTH_TOKEN"].filter(name => env[name]);
  const childEnv = () => ({
    HOME: home, PATH: [...searching(), "/bin"].join(":"), CI: "1", NO_COLOR: "1", GH_PROMPT_DISABLED: "1", GIT_TERMINAL_PROMPT: "0", VERCEL_TELEMETRY_DISABLED: "1", NPM_CONFIG_PREFIX: join(home, ".npm-global"),
    ...Object.fromEntries(carriedTokens.map(name => [name, env[name]])),
  });
  const buildEnv = () => Object.fromEntries(Object.entries(childEnv()).filter(([name]) => !carriedTokens.includes(name)));
  const secrets = carriedTokens.map(name => env[name]).filter(value => value.length >= 8);
  const hide = text => secrets.reduce((shown, secret) => shown.replaceAll(secret, "hidden"), savedKeys ? savedKeys.scrub(text) : String(text ?? "")).replace(tokenShapes, (found, label) => (label ?? "") + "hidden");
  const pending = new Map();
  const syncing = new Set();
  const publishing = new Set();
  const tokenServices = { GH_TOKEN: "github", VERCEL_TOKEN: "vercel", NETLIFY_AUTH_TOKEN: "netlify" };
  const routes = [...new Set([...tokenRoutes, ...carriedTokens.map(name => tokenServices[name])])];
  const isProgram = async (folder, name) => {
    try { return (await stat(join(folder, name))).isFile() && (await access(join(folder, name), constants.X_OK), true); } catch { return false; }
  };

  async function find(program) {
    for (const folder of searching()) {
      const file = join(folder, program);
      try {
        await access(file, constants.X_OK);
        if ((await stat(file)).isFile()) return file;
      } catch { continue; }
    }
    return null;
  }

  async function folder(name, named = {}) {
    if (typeof name !== "string" || name.length > 48 || !projectPattern.test(name)) return null;
    for (const purpose of purposes) {
      try {
        const dir = join(await realpath(roots[purpose]), name);
        if ((await lstat(dir)).isDirectory()) return { dir, purpose };
      } catch { continue; }
    }
    if (!Object.hasOwn(named, name)) return null;
    try {
      const dir = await realpath(named[name]);
      if (dir !== named[name] || dir === sep || !(await stat(dir)).isDirectory()) return null;
      const places = await withRealPaths([...own, ...credentials]);
      const closed = target => places.some(place => within(target, place));
      return closed(dir) ? null : { dir, closed, purpose: "folder" };
    } catch { return null; }
  }

  const recordOf = (purpose, name) => join(roots[purpose], records, `${name}.json`);

  async function describeProject(name, { purpose, dir }) {
    if (purpose === "folder") return { name, purpose, path: dir };
    const about = await readFile(recordOf(purpose, name), "utf8").then(JSON.parse).catch(() => null);
    const held = await walk(dir);
    const changed = Math.max(0, ...held.map(item => item.changed));
    const lastChange = new Date(changed || Date.parse(about?.created) || 0).toISOString();
    return { name, purpose, ...(about ? { kind: about.kind, about: about.about } : { registered: false }), files: held.length, lastChange };
  }

  async function locate(name, given, named, { followLeaf = true } = {}) {
    const place = await folder(name, named);
    if (!place) return { error: noProject };
    const { dir, closed } = place;
    const settle = file => (closed?.(file) || isCredentialFilename(file.split(sep).at(-1)) ? { error: notWorkedIn } : { dir, file, closed });
    const problem = pathProblem(given);
    if (problem) return { error: problem };
    const segments = given.split("/");
    let at = dir;
    for (let index = 0; index < segments.length; index++) {
      const next = join(at, segments[index]);
      let info;
      try { info = await lstat(next); } catch { return settle(join(at, ...segments.slice(index))); }
      if (!followLeaf && index === segments.length - 1) return settle(next);
      at = info.isSymbolicLink() ? await realpath(next).catch(() => null) : next;
      if (!at || (at !== dir && !at.startsWith(dir + sep)) || at.slice(dir.length).split(sep).some(segment => segment.toLowerCase() === ".git")) {
        return { error: "That path leaves the project folder." };
      }
    }
    return settle(at);
  }

  async function walk(dir, under = "", found = [], closed) {
    for (const entry of await readdir(join(dir, under), { withFileTypes: true })) {
      if (found.length >= 5000) break;
      const inside = under ? `${under}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        if (!unlisted.has(entry.name.toLowerCase()) && !closed?.(join(dir, inside))) await walk(dir, inside, found, closed);
      } else if (entry.isFile() && !closed?.(join(dir, inside))) {
        const info = await stat(join(dir, inside));
        found.push({ path: inside, bytes: info.size, changed: info.mtimeMs });
      }
    }
    return found;
  }

  async function room(place, given, bytes) {
    if (place.closed) return null;
    const others = (await walk(place.dir)).filter(item => item.path !== given);
    if (others.length + 1 > maxFiles) return `A project holds at most ${maxFiles} files. Delete some first.`;
    if (others.reduce((sum, item) => sum + item.bytes, 0) + bytes > maxBytes) return `A project holds at most ${Math.round(maxBytes / 1_000_000)} MB. Delete some files first.`;
    return null;
  }

  async function put(file, data) {
    await mkdir(dirname(file), { recursive: true, mode: 0o700 });
    const draft = `${file}.${randomUUID().slice(0, 8)}.tmp`;
    try {
      await writeFile(draft, data, { mode: 0o600 });
      await rename(draft, file);
    } catch (error) {
      await unlink(draft).catch(() => {});
      throw error;
    }
  }

  async function launch(file, args, cwd, seconds, given = {}, inheritConnections = true) {
    try {
      const child = inheritConnections ? childEnv() : buildEnv();
      const running = execute(file, args, { cwd, env: { ...child, ...given }, timeout: seconds * 1000, maxBuffer: 2_000_000, shell: false, windowsHide: true });
      running?.child?.stdin?.end();
      const { stdout, stderr } = await running;
      return { exitCode: 0, stdout: String(stdout ?? ""), stderr: String(stderr ?? "") };
    } catch (error) {
      const exitCode = typeof error?.code === "number" ? error.code : null;
      return { exitCode, stdout: String(error?.stdout ?? ""), stderr: String(error?.stderr ?? ""),
        ...(exitCode !== null ? {} : { note: error?.code === "ERR_CHILD_PROCESS_STDIO_MAXBUFFER" ? "The command printed more than 2 MB and was stopped."
          : error?.killed || error?.signal ? `The command was stopped after ${seconds} seconds.` : "The command could not be started." }) };
    }
  }

  const safely = run => async args => {
    try { return await run(args); } catch { return { error: "That could not be done in the project folder." }; }
  };

  return {
    placeProblem: async (name, given) => (await safely(() => locate(name, given))()).error ?? null,
    readBinary: (name, given) => safely(async () => {
      const place = await locate(name, given);
      if (place.error) return place;
      const info = await stat(place.file).catch(() => null);
      if (!info?.isFile()) return { error: "There is no file at that path." };
      if (info.size > 5_000_000) return { error: "That file is larger than 5 MB." };
      return { bytes: await readFile(place.file) };
    })(),
    writeBinary: (name, given, bytes) => safely(async () => {
      const place = await locate(name, given);
      if (place.error) return place;
      const data = Buffer.from(bytes);
      if (data.length > 15_000_000) return { error: "That image is larger than 15 MB." };
      const full = await room(place, given, data.length);
      if (full) return { error: full };
      await put(place.file, data);
      return { saved: given, bytes: data.length };
    })(),
    tools({ state, run, ask, mayProceed, mutate = change => change(state), accounts, complete, standingProduction = run === "conversation" || run === "goal" }) {
      const talking = run === "conversation";
      const settings = () => state.autonomy?.settings ?? {};
      const keep = change => mutate(target => {
        const a = autonomyOf(target);
        a.settings = { ...(a.settings ?? {}), ...change };
      });
      const enabled = () => [...new Set([...programs, ...(settings().sitePrograms ?? [])])];
      const named = () => ({ ...(settings().siteFolders ?? {}) });
      const permissions = () => ({ always: [...(settings().sitePermissions?.always ?? [])],
        projects: Object.fromEntries(Object.entries(settings().sitePermissions?.projects ?? {}).map(([name, list]) => [name, [...list]])) });
      const asked = async what => {
        try { return await ask(what) === true; } catch { return false; }
      };
      const serviceOf = given => {
        const key = signIn[given] ? given : signIn[providerOf(given)] ? providerOf(given) : null;
        if (key) return enabled().includes(signIn[key].program) ? { key, ...signIn[key] } : null;
        return enabled().includes(given) ? { key: given, program: given } : null;
      };

      const files = [
        { name: "site_project_create",
          schema: z.strictObject({ name: project,
            purpose: z.enum(purposes).describe("artifact: something made to be looked at or used and shared by link, such as a dashboard, a report, a chart page or a calculator. site: a real website meant to be found and visited, such as a business site or a landing page."),
            kind: z.enum(["static", "nextjs"]).describe("static for plain HTML, CSS and JavaScript; nextjs for a Next.js app."),
            about: z.string().trim().min(1).max(300).describe("One or two sentences on whose it is and what it is for.") }),
          description: "Start a new site project, for an artifact or a site: an empty folder of its own where you write its files. Check site_project_list first, because it may already exist.",
          run: safely(async ({ name, purpose, kind, about }) => {
            const taken = { error: "A site project by that name already exists." };
            if (reserved.includes(name)) return { error: reservedName };
            if (Object.hasOwn(named(), name)) return { error: "A named folder already has that name." };
            if (await folder(name)) return taken;
            const dir = join(roots[purpose], name);
            await mkdir(roots[purpose], { recursive: true, mode: 0o700 });
            try { await mkdir(dir, { mode: 0o700 }); } catch (error) {
              if (error?.code === "EEXIST") return taken;
              throw error;
            }
            try { await put(recordOf(purpose, name), JSON.stringify({ name, purpose, kind, about, created: new Date(now()).toISOString() }, null, 2) + "\n"); } catch (error) {
              await rmdir(dir).catch(() => {});
              throw error;
            }
            return { created: name, purpose, kind };
          }) },
        { name: "site_project_list", schema: z.strictObject({ name: project.optional().describe("Check this exact project name across artifacts, sites, and approved folders.") }),
          description: "Find site, artifact, and approved folder projects on this Mac by exact name or list them all. Check a saved name here before saying its folder is missing. Includes managed artifacts and sites even when their project record is missing.",
          run: safely(async ({ name } = {}) => {
            const approved = named();
            if (name) {
              const place = await folder(name, approved);
              return { projects: place ? [await describeProject(name, place)] : [] };
            }
            const projects = [];
            for (const purpose of purposes) {
              const names = (await readdir(roots[purpose], { withFileTypes: true }).catch(() => []))
                .filter(entry => entry.isDirectory() && project.safeParse(entry.name).success).map(entry => entry.name);
              for (const candidate of names) {
                const place = await folder(candidate, approved);
                if (place?.purpose === purpose) projects.push(await describeProject(candidate, place));
              }
            }
            for (const candidate of Object.keys(approved)) {
              const place = await folder(candidate, approved);
              if (place?.purpose === "folder") projects.push(await describeProject(candidate, place));
            }
            return { projects: projects.sort((a, b) => a.name.localeCompare(b.name)) };
          }) },
        { name: "site_file_write",
          schema: z.strictObject({ project, path, content: z.string().max(60_000).describe("The whole file.") }),
          description: "Write or replace a text file of up to 60,000 characters. For a large existing file, use site_file_grep, site_file_read and site_file_edit. This limit is per write and does not limit deployment of the project folder.",
          run: safely(async ({ project: name, path: given, content }) => {
            const place = await locate(name, given, named());
            if (place.error) return place;
            const bytes = Buffer.byteLength(content);
            const full = await room(place, given, bytes);
            if (full) return { error: full };
            await put(place.file, content);
            return { saved: given, bytes };
          }) },
        { name: "site_file_edit",
          schema: z.strictObject({ project, path, find: z.string().min(1).max(20_000).describe("The exact text to replace, with enough around it to match one place."),
            replace: z.string().max(60_000), all: z.boolean().optional().describe("True to replace every place the text appears.") }),
          description: "Change part of a text file in a site project by replacing one exact piece of text with another.",
          run: safely(async ({ project: name, path: given, find: wanted, replace, all }) => {
            const place = await locate(name, given, named());
            if (place.error) return place;
            let before;
            try { before = await readFile(place.file, "utf8"); } catch { return { error: "There is no file at that path." }; }
            const places = before.split(wanted).length - 1;
            if (!places) return { error: "That text is not in the file. Read the file and copy the text exactly." };
            if (places > 1 && !all) return { error: `That text appears ${places} times. Give more of it so it matches one place, or set all.` };
            const after = before.split(wanted).join(replace);
            const bytes = Buffer.byteLength(after);
            const full = await room(place, given, bytes);
            if (full) return { error: full };
            await put(place.file, after);
            return { saved: given, replaced: places, bytes };
          }) },
        { name: "site_file_read",
          schema: z.strictObject({ project, path, page: z.number().int().min(1).max(10_000).optional().describe("Which page of the file, from 1. A page is 8,000 characters.") }),
          description: "Read a text file in a site project, a page at a time.",
          run: safely(async ({ project: name, path: given, page = 1 }) => {
            const place = await locate(name, given, named());
            if (place.error) return place;
            let content;
            try { content = await readFile(place.file, "utf8"); } catch { return { error: "There is no file at that path." }; }
            if (content.includes("\0")) return { error: "That file is not text." };
            const pages = Math.max(1, Math.ceil(content.length / pageSize));
            if (page > pages) return { error: `That file has ${pages} ${pages === 1 ? "page" : "pages"}.` };
            return { path: given, page, pages, content: content.slice((page - 1) * pageSize, page * pageSize) };
          }) },
        { name: "site_file_list", schema: z.strictObject({ project }),
          description: "List the files in a site project with their sizes.",
          run: safely(async ({ project: name }) => {
            const place = await folder(name, named());
            if (!place) return { error: noProject };
            const held = await walk(place.dir, "", [], file => place.closed?.(file) || isCredentialFilename(file.split(sep).at(-1)));
            return { project: name, files: held.slice(0, 1000).map(item => ({ path: item.path, bytes: item.bytes })), ...(held.length > 1000 ? { more: held.length - 1000 } : {}) };
          }) },
        { name: "site_file_grep",
          schema: z.strictObject({ project, directory: path.optional().describe("Search only this directory inside the project."),
            query: z.string().min(1).max(120).regex(/^[^\r\n\0]+$/).describe("Literal text to find."),
            caseSensitive: z.boolean().optional(), limit: z.number().int().min(1).max(100).optional() }),
          description: "Search project text files for literal text, with relative paths and line numbers. Works in existing approved project folders. Set directory to narrow the search. Reports incomplete scans and skips binary, large and credential files.",
          run: safely(async ({ project: name, directory, query, caseSensitive = true, limit = 30 }) => {
            const place = await folder(name, named());
            if (!place) return { error: noProject };
            const target = directory ? await locate(name, directory, named()) : { file: place.dir };
            if (target.error) return target;
            if (!(await stat(target.file).catch(() => null))?.isDirectory()) return { error: "That path is not a directory." };
            return searchProjectFiles({ projectRoot: place.dir, directory: target.file, closed: place.closed,
              query, caseSensitive, limit, redact: hide });
          }) },
        { name: "site_file_delete", schema: z.strictObject({ project, path }),
          description: "Delete one file from a site project.",
          run: safely(async ({ project: name, path: given }) => {
            const place = await locate(name, given, named(), { followLeaf: false });
            if (place.error) return place;
            try {
              const entry = await lstat(place.file);
              if (!entry.isFile() && !entry.isSymbolicLink()) return { error: "That is a folder or special entry. Delete regular files one at a time." };
              await unlink(place.file);
            } catch { return { error: "There is no file at that path." }; }
            return { deleted: given };
          }) },
        { name: "site_file_fetch",
          schema: z.strictObject({ project, path, url: z.string().min(12).max(2000).describe("The image's address, starting with https://.") }),
          description: "Download one image from the web into a site project, at most 5 MB. Use it for a photo or logo the site needs; write text files yourself.",
          run: safely(async ({ project: name, path: given, url }) => {
            const place = await locate(name, given, named());
            if (place.error) return place;
            let address;
            try { address = new URL(url); } catch { return { error: "That is not a web address." }; }
            if (address.protocol !== "https:" || address.username || address.password || !address.hostname.includes(".") || /^[\d.]+$|^\[/.test(address.hostname)) {
              return { error: "The address must start with https:// and name a public site." };
            }
            let response;
            try { response = await download(address.href, { redirect: "follow", signal: AbortSignal.timeout(30_000) }); } catch { return { error: "The image could not be downloaded." }; }
            if (!response.ok || (response.url && !response.url.startsWith("https://"))) return { error: "The image could not be downloaded." };
            const type = String(response.headers.get("content-type") ?? "").toLowerCase();
            if (!type.startsWith("image/")) return { error: "That address does not serve an image." };
            if (Number(response.headers.get("content-length") ?? 0) > 5_000_000) return { error: "That image is larger than 5 MB." };
            const data = Buffer.from(await response.arrayBuffer());
            if (data.length > 5_000_000) return { error: "That image is larger than 5 MB." };
            const full = await room(place, given, data.length);
            if (full) return { error: full };
            await put(place.file, data);
            return { saved: given, bytes: data.length, type: type.split(";")[0] };
          }) },
        { name: "site_file_copy",
          schema: z.strictObject({ project, path, skill: z.string().regex(projectPattern).max(64).describe("The skill that holds the file, such as dashboard-reporting-design."),
            resource: z.string().min(1).max(200).describe("The file's path inside that skill's folder, such as examples/echarts/vendor/echarts.min.js.") }),
          description: "Copy one file from a skill's own folder into a site project, for example the chart library or a working example from dashboard-reporting-design. Use it for files too large or too exact to write out yourself.",
          run: safely(async ({ project: name, path: given, skill, resource }) => {
            const place = await locate(name, given, named());
            if (place.error) return place;
            const from = await skillFolder(skill);
            if (!from) return { error: "No skill has that name." };
            if (isAbsolute(resource) || resource.includes("\0") || resource.split(/[\\/]/).includes("..")) return { error: notInSkill };
            const source = await realpath(join(from, resource)).catch(() => null);
            if (!source) return { error: "That skill has no file at that path." };
            if (!source.startsWith(from + sep)) return { error: notInSkill };
            const info = await stat(source);
            if (!info.isFile()) return { error: "That is a folder. Copy one file at a time." };
            if (info.size > 5_000_000) return { error: "That file is larger than 5 MB." };
            const data = await readFile(source);
            if (data.length > 5_000_000) return { error: "That file is larger than 5 MB." };
            const full = await room(place, given, data.length);
            if (full) return { error: full };
            await put(place.file, data);
            return { saved: given, bytes: data.length, from: `${skill}/${resource}` };
          }) },
      ];

      const command = { name: "site_command",
        schema: z.strictObject({ project: project.optional().describe("The site project or named folder to run in. Leave it out for a command that belongs to no project."),
          program: z.string().min(1).max(40).describe("The program to run, such as git, gh, vercel or netlify."),
          args: z.array(z.string().max(4000)).max(200).describe("The program's arguments, one per item, such as [\"deploy\", \"--yes\"]."),
          credentials: z.array(z.string().regex(credentialNamePattern)).max(10).optional().describe("Names of saved keys this command needs, such as [\"CLOUDFLARE_API_TOKEN\"]. Each is set in the command's environment under its own name."),
          timeoutSeconds: z.number().int().min(10).max(600).optional().describe("How long the command may run. The default is 120.") }),
        description: "Run one command-line program inside a site project's folder: git and gh for GitHub, vercel, netlify, and any other program this assistant has switched on. A command that belongs to no project, such as installing a program or checking a version, can be run without one. Give the program and its arguments as a list; there is no shell, so no pipes or redirects. Reading commands run at once. In owner-requested work with Approval mode set to Proceed, run commands the request calls for without a second approval. In Ask mode, changes outside this Mac follow the project’s existing permissions, and deletion or force-push requires an exact request. Name saved keys in credentials to give them to the program as environment variables; you never see their values.",
        run: safely(input => runCommand(input)) };

      async function runCommand({ project: name, program, args, credentials: keys = [], timeoutSeconds = 120 }, directCli = false) {
        const loose = name === undefined;
        const place = loose ? null : await folder(name, named());
        if (!loose && !place) return { error: noProject };
        const requestedCli = directCli && loose && talking;
        const registered = enabled().includes(program);
        if (!registered && !requestedCli) return { error: notOn };
        if (requestedCli && (!programName.test(program) || refuseServerCommand(program))) return { error: "Choose a local executable by name." };
        const unsaved = keys.filter(key => !savedKeys?.has(key));
        if (unsaved.length) return { error: `No key is saved under ${unsaved.join(", ")}. See credential_list.` };
        if (keys.some(key => !givenToPrograms.test(key))) return { error: notGiven };
        const file = await find(program);
        if (!file) return { error: lookedIn(searching()) };
        if (loose) await mkdir(workbench, { recursive: true, mode: 0o700 });
        const dir = place?.dir ?? await realpath(workbench);
        const refused = checkArguments(program, args, dir);
        if (refused) return { error: refused };
        for (const piece of place?.closed ? placesNamed(args) : []) {
          const target = resolve(dir, piece);
          if (place.closed(target) || place.closed(await realpath(target).catch(() => target))) return { error: notWorkedIn };
        }
        const kind = classify(program, args);
        const scope = loose ? general : name;
        const wanted = `${loose ? "Run on this Mac, in no project" : `Run in the site project ${name}`}: ${program} ${args.join(" ")}${keys.length ? `, given the saved ${keys.join(", ")}` : ""}`;
        const production = kind !== "destructive" && canPublishProduction(program, args);
        let pinnedTarget;
        if (production && standingProduction && place && keys.length === 0 && standingVercelDeploy(program, args)) {
          const link = await linkedVercelTarget(dir);
          const targets = link && await (readProductionTargets ? readProductionTargets() : settings().siteProductionTargets);
          const saved = targets && Object.hasOwn(targets, name) ? targets[name] : null;
          if (saved?.directory === dir && sameVercelTarget(saved, link)) pinnedTarget = saved;
        }
        // Bind approval to the discovered executable as well as its arguments.
        const executable = registered ? file : await realpath(file);
        if (!registered) {
          const before = await stat(executable);
          if (!await asked(`${wanted} via ${executable}`)) return { error: "Ask for this command in the current conversation before running it." };
          const current = await realpath(file).catch(() => null);
          const after = current && await stat(current).catch(() => null);
          if (current !== executable || !after || before.ino !== after.ino || before.dev !== after.dev || before.ctimeMs !== after.ctimeMs) {
            return { error: "The executable changed. Discover it again before running it." };
          }
        }
        const delegated = !registered || (kind !== "read" && await mayProceed?.() === true);
        if (production && !delegated && !pinnedTarget && !talking) {
          return { code: "production_requires_conversation", error: "This background run cannot perform production commands.", project: scope,
            next: "Continue local checks and authorized preview work. Save the verified project and target for the conversation. This result did not evaluate the owner's approval." };
        }
        if (production && !delegated && !pinnedTarget && !await asked(`This command can publish to production. Alex must explicitly request this exact action in this conversation. Publish to production: ${wanted}`)) {
          return { code: "production_instruction_required", error: "Publishing to production needs Alex's instruction in this conversation.", project: scope };
        }
        if (!delegated && !production && kind === "outward") {
          const provider = providerOf(program);
          const allowed = permissions();
          const previewGrant = !loose && previewGrantFor(program, args);
          const allowedPreview = previewGrant && allowed.projects[scope]?.includes(previewGrant);
          if (!allowedPreview && !allowed.always.includes(provider) && !allowed.projects[scope]?.includes(provider) && !await asked(wanted)) {
            return { needsPermission: { provider, project: scope,
              question: loose ? `May I use ${titled(provider)} for general commands on this Mac, such as installing a program? You can say yes, yes always, or no.`
                : `May I use ${titled(provider)} for the project ${name}? You can say yes for this project, yes always, or no.` } };
          }
        }
        if (kind === "destructive" && !await asked(wanted)) {
          return { error: "That command deletes or force-pushes, so it runs only when Alex asks for exactly that in this conversation. No permission covers it." };
        }
        const supplied = pinnedTarget ? { VERCEL_PROJECT_ID: pinnedTarget.projectId, VERCEL_ORG_ID: pinnedTarget.orgId }
          : Object.fromEntries(keys.map(key => [key, savedKeys.value(key)]));
        const publishId = pinnedTarget?.projectId;
        if (publishId && publishing.has(publishId)) return { error: "Production deployment is already running for this Vercel project." };
        if (publishId) publishing.add(publishId);
        try {
          const done = await launch(executable, publishId ? ["deploy", "--prod", "--yes"] : args, dir, timeoutSeconds, supplied, registered);
          const note = publishId && done.exitCode !== 0 ? "Check the current Vercel deployment before retrying this publish." : done.note;
          return { exitCode: done.exitCode, class: kind, stdout: tail(hide(done.stdout), 12_000), stderr: tail(hide(done.stderr), 4_000), ...(note ? { note } : {}) };
        } finally {
          if (publishId) publishing.delete(publishId);
        }
      }
      const cliTools = [
        { name: "cli_find", readOnly: true,
          schema: z.strictObject({ program: z.string().regex(programName) }),
          description: "Look up an installed terminal program by its exact executable name on this Mac. This only checks the executable path. Use cli_run with --help to learn its supported commands when the owner asks to use it.",
          run: safely(async ({ program }) => {
            if (refuseServerCommand(program)) return { program, available: false, reason: "Use a standalone executable." };
            const executable = await find(program);
            return { program, available: Boolean(executable), ...(executable ? { executable, registered: enabled().includes(program) } : {}) };
          }) },
        { name: "cli_run", schema: command.schema.omit({ project: true }),
          description: "Run an installed CLI on this Mac for the owner's current request. Pass separate arguments, such as --help. The first use of a new executable is scoped to this request. Runs in the assistant workbench without a shell. For commands in a named project, use site_command.",
          run: safely(input => runCommand(input, true)) },
      ];

      const repoSync = { name: "site_repo_sync",
        schema: z.strictObject({ project, repository: z.string().regex(githubRepositoryPattern),
          operation: z.enum(["clone", "fetch", "fast-forward"]) }),
        description: "Clone an exact GitHub repository into an empty project, fetch its updates without changing working files, or fast-forward the current clean branch. Uses the GitHub connection and never pushes. For an existing folder the repository must match its origin.",
        run: safely(async ({ project: name, repository, operation }) => {
          const place = await folder(name, named());
          if (!place) return { error: noProject };
          const executable = await find("git");
          if (!executable || !enabled().includes("git")) return { error: "Git is not available for site projects." };
          if (syncing.has(place.dir)) return { error: "GitHub sync is already running for this project." };
          const git = async args => {
            const done = await launch(executable, ["-c", "core.hooksPath=/dev/null", ...args], place.dir, 120, { GIT_TERMINAL_PROMPT: "0" }, false);
            if (done.exitCode !== 0) throw new Error("Git did not complete.");
            return done.stdout;
          };
          syncing.add(place.dir);
          try {
            return await syncGitHubProject({ directory: place.dir, repository, operation, git,
              download: repositoryGit ? args => repositoryGit(args, place.dir) : args => git([
                "-c", "protocol.allow=never", "-c", "protocol.https.allow=always", "-c", "http.followRedirects=false", ...args,
              ]) });
          } finally {
            syncing.delete(place.dir);
          }
        }) };

      const buildAllowed = name => permissions().projects[name]?.includes(buildPermission);
      const buildNeedsPermission = name => ({ needsPermission: { provider: buildPermission, project: name,
        question: `May I run ${name}'s build and test scripts on this Mac? Those scripts run as the assistant's Mac account.` } });
      const projectTask = { name: "site_project_task",
        schema: z.strictObject({ project, task: z.enum(["install", "build", "test", "lint", "typecheck"]),
          timeoutSeconds: z.number().int().min(10).max(600).optional() }),
        description: "Install locked project packages, including development and optional dependencies, with npm lifecycle scripts disabled, or run an existing build, test, lint or typecheck script. Uses Proceed mode for owner-requested work or a standing local-project-build permission. Keeps service tokens out of the build environment.",
        run: safely(async ({ project: name, task, timeoutSeconds = 120 }) => {
          const place = await folder(name, named());
          if (!place) return { error: noProject };
          if (!buildAllowed(name) && !await mayProceed?.()) return buildNeedsPermission(name);
          const npm = await find("npm");
          if (!npm) return { error: "npm is not installed on this Mac." };
          const manifest = await locate(name, "package.json", named());
          if (manifest.error || !(await lstat(manifest.file).catch(() => null))?.isFile()) {
            return { error: "Choose a project folder with a package.json." };
          }
          const pkg = JSON.parse(await readFile(manifest.file, "utf8"));
          if (task !== "install" && typeof pkg.scripts?.[task] !== "string") return { error: `The project has no ${task} script.` };
          if (task === "install" && !await hasNpmLock(place.dir)) return { error: missingNpmLock };
          if (syncing.has(place.dir)) return { error: "A build or GitHub sync is already running in this project." };
          syncing.add(place.dir);
          try {
            const args = task === "install" ? npmInstall : ["run", task];
            const done = await launch(npm, args, place.dir, timeoutSeconds, {}, false);
            return { ...done, stdout: tail(hide(done.stdout), 12_000), stderr: tail(hide(done.stderr), 4_000) };
          } finally {
            syncing.delete(place.dir);
          }
        }) };

      const localPreview = { name: "site_local_preview",
        schema: z.strictObject({ project, kind: z.enum(["static", "nextjs"]), directory: path.optional().describe("Static output directory inside the project, if different from the project root."),
          route: z.string().max(300).regex(/^\/(?!\/)[^\s\\]*$/).optional(), request: z.string().max(1500).optional(), actions: previewActions.optional() }),
        description: "Open a project in a temporary local browser at phone and desktop sizes. Check screenshots, click, fill sample inputs, use keys and check text or focus. Choose static HTML or Next.js. For Next.js, restore missing Next.js from the project’s npm lockfile, then start the preview. This uses Proceed mode for owner-requested work or project build permission. Browser requests stay on the preview origin and are read-only.",
        run: safely(async ({ project: name, kind, directory, route = "/", request, actions }) => {
          const place = await folder(name, named());
          if (!place) return { error: noProject };
          if (kind === "nextjs" && directory) return { error: "A Next.js preview starts at the project root." };
          if (kind === "nextjs" && !buildAllowed(name) && !await mayProceed?.()) return buildNeedsPermission(name);
          const target = directory ? await locate(name, directory, named()) : { file: place.dir };
          if (target.error) return target;
          if (!(await stat(target.file).catch(() => null))?.isDirectory()) return { error: "That path is not a directory." };
          const executable = await findChrome(chrome);
          if (!executable) return { error: "Chrome is not available for a local preview." };
          const npm = kind === "nextjs" ? await find("npm") : undefined;
          if (kind === "nextjs" && !npm) return { error: "npm is not installed on this Mac." };
          if (syncing.has(place.dir)) return { error: "A build, preview or GitHub sync is already running in this project." };
          if (kind === "static" && route === "/" && !await access(join(target.file, "index.html"), constants.R_OK).then(() => true, () => false)) {
            return { error: "This folder has no index.html. Choose the static output directory or a specific page route." };
          }
          syncing.add(place.dir);
          let server;
          let proxy;
          try {
            if (kind === "nextjs") {
              const manifest = await locate(name, "package.json", named());
              const pkg = !manifest.error && (await lstat(manifest.file).catch(() => null))?.isFile()
                ? JSON.parse(await readFile(manifest.file, "utf8")) : null;
              const declaresNext = typeof (pkg?.dependencies?.next ?? pkg?.devDependencies?.next) === "string";
              const next = join(target.file, "node_modules", ".bin", "next");
              if (declaresNext && !await access(next, constants.X_OK).then(() => true, () => false)) {
                if (!await hasNpmLock(target.file)) return { error: missingNpmLock };
                const installed = await launch(npm, npmInstall, target.file, 120, {}, false);
                if (installed.exitCode !== 0) return {
                  error: "npm could not restore the locked dependencies for this Next.js preview.",
                  detail: tail(hide(installed.note ?? installed.stderr), 1000),
                };
                if (!await access(next, constants.X_OK).then(() => true, () => false)) {
                  return { error: "The locked install finished, but this project still has no executable Next.js command." };
                }
              }
            }
            const requestUrl = new URL(route, "http://127.0.0.1");
            const localRoute = requestUrl.pathname + requestUrl.search;
            server = kind === "static" ? await startStaticPreview(target.file, place.closed)
              : await startNextPreview({ root: target.file, npm, env: buildEnv(), route: localRoute });
            proxy = await startPreviewDenyProxy();
            const { address, ...result } = await checkPreview({ address: server.origin + localRoute, previewOrigin: server.origin,
              request, schemes: ["light"], actions, complete, launch: options => launchChrome({
                executable, ...options, previewNetwork: { origin: server.origin, proxy: proxy.address },
              }) });
            return { project: name, route: localRoute, ...result };
          } catch {
            return { error: "The local preview could not run. Check the project's build and the selected page route." };
          } finally {
            try { await Promise.all([server?.close(), proxy?.close()]); } finally { syncing.delete(place.dir); }
          }
        }) };

      const programTools = [
        { name: "site_program_add", schema: z.strictObject({ name: z.string().regex(programName).describe("The program's name as typed in a terminal, such as wrangler.") }),
          description: "Switch on one more command-line program for the site tools, such as wrangler, aws or npm. Use it only when Alex names the program and asks for it. It must already be installed on this Mac.",
          run: safely(async ({ name }) => {
            if (enabled().includes(name)) return { added: name, programs: enabled() };
            if (!await mayProceed?.() && !await asked(`Let the site tools run the program ${name}`)) return { error: notSaid };
            if (!await find(name)) return { error: lookedIn(searching()) };
            const added = settings().sitePrograms ?? [];
            if (added.length >= 20) return { error: "20 added programs is the most. Remove one first." };
            keep({ sitePrograms: [...added, name] });
            return { added: name, programs: enabled() };
          }) },
        { name: "site_program_remove", schema: z.strictObject({ name: z.string().regex(programName) }),
          description: "Switch off a program Alex had you add for the site tools. Its permissions are forgotten too.",
          run: safely(async ({ name }) => {
            if (programs.includes(name)) return { error: "That program is on from the start. It is changed with EA_SITE_PROGRAMS in the settings file." };
            if (!(settings().sitePrograms ?? []).includes(name)) return { error: "That program was not added." };
            const allowed = permissions();
            const without = list => list.filter(provider => provider !== name);
            keep({ sitePrograms: settings().sitePrograms.filter(item => item !== name),
              sitePermissions: { always: without(allowed.always),
                projects: Object.fromEntries(Object.entries(allowed.projects).map(([held, list]) => [held, without(list)]).filter(([, list]) => list.length)) } });
            return { removed: name, programs: enabled() };
          }) },
      ];

      const folderTools = [
        { name: "site_folder_add",
          schema: z.strictObject({ name: project.describe("A short name for the folder: lower-case words joined by hyphens."),
            path: z.string().min(1).max(1024).describe("The folder's full path on this Mac, starting with / or ~/.") }),
          description: "Let the site tools work in a folder that already exists on this Mac, such as a code repository, under a short name. Use it only when Alex names the folder and asks. After that the name works as a project in every site tool.",
          run: safely(async ({ name, path: given }) => {
            if (reserved.includes(name)) return { error: reservedName };
            const held = named();
            if (Object.hasOwn(held, name) || await folder(name)) return { error: "A site project or a named folder already has that name." };
            const start = placeOf(given, home);
            if (!start) return { error: "Give the folder's full path, starting with / or ~/." };
            const dir = await realpath(start).catch(() => null);
            if (!dir || !(await stat(dir).catch(() => null))?.isDirectory()) return { error: "There is no folder at that path." };
            if (dir === sep) return { error: "The whole disk cannot be named. Name one folder on it." };
            if (await inside([start, dir], own)) return { error: "That folder belongs to the assistant itself, so the site tools do not work in it." };
            if (await inside([start, dir], credentials)) return { error: "That folder holds credentials, so the site tools do not work in it." };
            if (Object.keys(held).length >= 30) return { error: "30 named folders is the most. Remove one first." };
            if (!await mayProceed?.() && !await asked(`Let the site tools work in the folder ${dir} under the name ${name}`)) return { error: notSaid };
            keep({ siteFolders: { ...held, [name]: dir } });
            return { added: name, path: dir };
          }) },
        { name: "site_folder_remove", schema: z.strictObject({ name: project.describe("The name the folder was given.") }),
          description: "Stop the site tools working in a folder Alex had you name. Its permissions are forgotten too. Nothing in the folder is deleted.",
          run: safely(async ({ name }) => {
            const { [name]: gone, ...rest } = named();
            if (gone === undefined) return { error: "No folder was given that name." };
            if (!await mayProceed?.() && !await asked(`Stop the site tools working in the folder named ${name}`)) return { error: notSaid };
            const allowed = permissions();
            const forgets = Boolean(allowed.projects[name]);
            delete allowed.projects[name];
            const targets = { ...settings().siteProductionTargets };
            const forgetsProduction = Object.hasOwn(targets, name);
            delete targets[name];
            keep({ siteFolders: rest, ...(forgets ? { sitePermissions: allowed } : {}), ...(forgetsProduction ? { siteProductionTargets: targets } : {}) });
            return { removed: name, path: gone };
          }) },
      ];

      const connect = { name: "site_connect",
        schema: z.strictObject({ service: service.describe("github, vercel, netlify, or the name of another program that is switched on."),
          args: z.array(z.string().min(1).max(200)).min(1).max(8).optional().describe("For a program other than those three: its own sign-in arguments, such as [\"login\"].") }),
        description: "Start the sign-in for GitHub, Vercel, Netlify or another enabled program on this Mac, and get back the link, and the code if there is one, to text to Alex. He opens the link on any device and approves. Use it when a reading command shows the service is not signed in and he wants it connected. Then check with site_connect_status.",
        run: safely(async ({ service: given, args }) => {
          const known = serviceOf(given);
          if (!known) return { error: notOn };
          const starting = known.start ?? args;
          if (!starting) return { error: "Give that program's own sign-in arguments in args, such as [\"login\"]. Its help says what they are." };
          if (!known.start) {
            const refused = checkArguments(known.program, starting, home);
            if (refused) return { error: refused };
          }
          if (!await mayProceed?.() && !await asked(`Sign this Mac in to ${titled(known.key)}`)) return { error: notSaid };
          if (pending.get(known.key)?.state === "waiting") return { error: "A sign-in for that service is already waiting. Check it with site_connect_status." };
          const file = await find(known.program);
          if (!file) return { error: lookedIn(searching()) };
          const child = start(file, starting, { cwd: home, env: childEnv(), stdio: ["pipe", "pipe", "pipe"], shell: false, detached: true });
          const entry = { state: "waiting", child };
          pending.set(known.key, entry);
          let output = "";
          const take = chunk => {
            if (output.length < 200_000) output += chunk;
          };
          child.stdout?.on("data", take);
          child.stderr?.on("data", take);
          child.stdin?.on("error", () => {});
          child.stdin?.end("\n");
          const ended = code => {
            entry.exit ??= code;
            if (entry.state === "waiting") entry.state = "finished";
            clearTimeout(entry.timer);
          };
          child.once("close", code => ended(code ?? 1));
          child.once("error", () => ended(127));
          const began = now();
          let seenAt = null;
          while (entry.exit === undefined && now() - began < readMs && (seenAt === null || now() - seenAt < settleMs)) {
            await pause(pollMs);
            if (seenAt === null && signInDetails(output).likely) seenAt = now();
          }
          const { addresses, code } = signInDetails(output);
          if (!addresses.length) {
            const exit = entry.exit;
            pending.delete(known.key);
            if (exit === undefined) child.kill();
            return { error: exit === 0 ? "The sign-in ended at once without a link, so this Mac may already be signed in. Check with site_connect_status." : noTerminal };
          }
          if (entry.exit === undefined) {
            entry.timer = setTimeout(() => {
              if (entry.state !== "waiting") return;
              entry.state = "timed out";
              child.kill();
            }, keepMs);
            entry.timer.unref?.();
          }
          return { service: known.key, addresses, ...(code ? { code } : {}), note: "Send him the link, and the code if there is one. The sign-in stays open for ten minutes." };
        }) };

      const status = { name: "site_connect_status", schema: z.strictObject({ service: service.describe("github, vercel, netlify, or the name of another program that is switched on.") }),
        description: "Check whether GitHub, Vercel, Netlify or another enabled program is signed in on this Mac, under which account, and whether a sign-in you started is still waiting for Alex.",
        run: safely(async ({ service: given }) => {
          const known = serviceOf(given);
          if (!known) return { error: notOn };
          const waiting = pending.get(known.key)?.state;
          const started = waiting ? { signIn: waiting } : {};
          if (!known.read) return { service: known.key, ...started, note: "No check is built in for that program. Run its own check with site_command." };
          const file = await find(known.program);
          if (!file) return { error: lookedIn(searching()) };
          const signedIn = (await launch(file, known.read, home, 30)).exitCode === 0;
          const saved = settings().siteAccounts ?? {};
          let account = signedIn ? saved[known.key] : undefined;
          if (known.account) {
            const named = signedIn ? await launch(file, known.account, home, 30) : null;
            const name = named?.exitCode === 0 ? named.stdout.trim().split(/\s+/).at(-1) : undefined;
            if (name && /^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/.test(name)) account = name;
            if (account !== saved[known.key]) {
              const { [known.key]: old, ...others } = saved;
              keep({ siteAccounts: account ? { ...others, [known.key]: account } : others });
            }
          }
          return { service: known.key, signedIn, ...(account ? { account } : {}), ...started };
        }) };

      const installed = { name: "site_program_list", schema: z.strictObject({}),
        description: "List every program the site tools can run, whether each one is installed on this Mac right now and which folder it is in, and the folders that are searched. Use it before saying a program is missing, and after installing one to confirm the install worked. It looks again each time, so it never goes by what it saw earlier.",
        run: safely(async () => {
          const rows = [];
          for (const name of enabled()) {
            const file = await find(name);
            rows.push({ program: name, installed: file !== null, ...(file ? { folder: dirname(file) } : {}) });
          }
          return { programs: rows, searched: searching() };
        }) };

      const readProgram = async (program, args, seconds) => {
        const file = await find(program);
        if (!file) return { missing: true, exitCode: null, stdout: "", stderr: "" };
        const done = await launch(file, args, home, seconds);
        return { exitCode: done.exitCode, stdout: hide(done.stdout), stderr: hide(done.stderr) };
      };
      const connections = connectionTools({ find, run: readProgram, enabled, tokenRoutes: routes,
        userFolders: searching().filter(folder => folder.startsWith(home + "/")), listFolder: readdir, isProgram, readAccounts: accounts, tokenRun });

      const permission = { name: "site_permission",
        schema: z.strictObject({ provider: service.describe("github, vercel, netlify, vercel-production, or an enabled program."),
          scope: z.union([z.literal("always"), z.strictObject({ project })]).describe("The word always, or the one project the answer covers. The project general covers commands run without a project."),
          target: project.optional().describe("For vercel-production, the exact Vercel project name when it differs from the local project name."),
          allow: z.boolean() }),
        description: "Record the owner's approved permission. Use vercel-production to let one linked Vercel project deploy live during requested work. Use project-build for the build and test scripts of one project.",
        run: safely(async ({ provider: given, scope, allow, target }) => {
          const provider = providerOf(given);
          const everywhere = scope === "always";
          const loose = !everywhere && scope.project === general;
          if (provider === productionPermission) {
            if (everywhere || loose) return { error: "Grant this permission to one project at a time." };
            const name = scope.project;
            const held = { ...settings().siteProductionTargets };
            const remote = target ?? (Object.hasOwn(held, name) ? held[name].remoteName : name);
            if (!await asked(`Set site permission: standing Vercel production deployments for local project ${name} and Vercel project ${remote}, ${allow ? "allow" : "do not allow"}`)) return { error: notSaid };
            if (allow) {
              const place = await folder(name, named());
              if (!place) return { error: noProject };
              const link = await linkedVercelTarget(place.dir);
              if (!link) return { error: "Link this folder to the intended Vercel project before saving production permission." };
              const response = resolveVercelTarget ? await resolveVercelTarget(remote).catch(() => null) : null;
              const verified = vercelTargetSchema.safeParse(response).data;
              if (!sameVercelTarget(verified, link)) return { error: "The linked Vercel project and the requested production target could not be matched." };
              held[name] = { ...verified, directory: place.dir, remoteName: remote };
            } else delete held[name];
            if (Object.keys(held).length > 60) return { error: "At most 60 projects can hold production permission." };
            keep({ siteProductionTargets: held });
            return { saved: true, provider, project: name, ...(allow && { target: remote }), allow };
          }
          if (target !== undefined) return { error: "A target is only valid for Vercel production permission." };
          if (!titles[provider] && !enabled().includes(given)) return { error: notOn };
          if (projectOnlyPermissions.has(provider) && (everywhere || loose)) return { error: "Grant this permission to one project at a time." };
          if (!everywhere && !loose && !await folder(scope.project, named())) return { error: noProject };
          const where = everywhere ? "always, for every project" : loose ? "for general commands on this Mac" : `for the project ${scope.project}`;
          if (!await asked(`Set site permission: ${titled(provider)}, ${where}, ${allow ? "allow" : "do not allow"}`)) return { error: notSaid };
          const allowed = permissions();
          const list = everywhere ? allowed.always : allowed.projects[scope.project] ?? [];
          const next = allow ? [...new Set([...list, provider])] : list.filter(item => item !== provider);
          if (next.length > 24) return { error: "24 services is the most one list can hold." };
          if (everywhere) allowed.always = next;
          else if (next.length) allowed.projects[scope.project] = next;
          else delete allowed.projects[scope.project];
          if (Object.keys(allowed.projects).length > 60) return { error: "60 projects is the most that can hold their own permissions. Remove one, or allow the service always." };
          keep({ sitePermissions: allowed });
          return { saved: true, permissions: allowed };
        }) };

      return [...files, command, repoSync, projectTask, localPreview, ...(talking ? [...cliTools, ...programTools, ...folderTools, connect] : []), status, installed, ...connections, ...(talking ? [permission] : [])];
    },
  };
}
