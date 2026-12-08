import { execFile } from "node:child_process";
import { lookup } from "node:dns/promises";
import { constants } from "node:fs";
import { lstat, open, opendir, realpath } from "node:fs/promises";
import { request } from "node:https";
import { BlockList, isIP } from "node:net";
import { basename, dirname, isAbsolute, join, resolve, sep } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { promisify } from "node:util";
import { z } from "zod";
import { HarnessOperationBlocked } from "./broker.mjs";

const exec = promisify(execFile);
const blocked = () => new HarnessOperationBlocked();
const maxDataBytes = 24_000;
const activeReplacements = new Set();
const pathSchema = z.string().min(1).max(300).refine(value => !/[\\\x00-\x1f\x7f]/u.test(value) &&
  value.split("/").every(part => part.length && !part.startsWith(".") && !part.startsWith("-")));
const textSchema = z.string().max(maxDataBytes).refine(value => Buffer.byteLength(value) <= maxDataBytes);
const label = z.string().regex(/^[a-z][a-z0-9_-]{0,39}$/u);
const identifier = z.string().regex(/^[A-Za-z_][A-Za-z0-9_]{0,63}$/u);
const reposlug = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9-]{0,38}\/[A-Za-z0-9_][A-Za-z0-9_.-]{0,99}$/u);
const branch = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$/u);
const oid = z.string().regex(/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/u);
const stageExtension = /\.(?:md|json|txt|csv|tsv|html|js|mjs|cjs|ts|py|ya?ml|toml|sql|css)$/iu;
const sensitiveEntry = /^(?:id_(?:rsa|ecdsa|ed25519)|.*(?:credential|secret|token).*|.*\.(?:key|pem|p12|pfx))$/iu;
const defaultEnv = { PATH: "/usr/bin:/bin", LC_ALL: "C", GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: "/dev/null",
  GIT_ATTR_NOSYSTEM: "1", GIT_TERMINAL_PROMPT: "0", GIT_PAGER: "cat", GIT_OPTIONAL_LOCKS: "0" };

function identity(stat) {
  return { dev: stat.dev, ino: stat.ino };
}

function sameFile(stat, known) {
  return stat.dev === known.dev && stat.ino === known.ino;
}

function checkedEntry(entry) {
  if (sensitiveEntry.test(entry)) throw blocked();
  return entry;
}

async function locate(root, input, { missing = false, directory = false, replacement = false } = {}) {
  const absolute = resolve(root);
  if (await realpath(absolute) !== absolute) throw blocked();
  let current = absolute;
  let stat = await lstat(current);
  if (!stat.isDirectory()) throw blocked();
  const rootStat = identity(stat);
  const entries = input === undefined ? [] : input.split("/");
  for (const [index, entry] of entries.entries()) {
    current = join(current, checkedEntry(entry));
    const last = index === entries.length - 1;
    stat = await lstat(current).catch(error => {
      if (last && missing && error.code === "ENOENT") return null;
      throw error;
    });
    if (stat && (stat.isSymbolicLink() || (last && !directory ? !stat.isFile() : !stat.isDirectory()))) throw blocked();
  }
  if (stat && !directory && !stat.isDirectory() && stat.nlink !== 1) throw blocked();
  if (!(current === absolute || current.startsWith(absolute + sep))) throw blocked();
  const parent = entries.length ? dirname(current) : current;
  if (await realpath(parent) !== parent) throw blocked();
  return { path: current, root: absolute, rootStat, parent, parentStat: identity(await lstat(parent)),
    entry: stat ? identity(stat) : null, ...(replacement ? { entryVersion: stat && {
      size: stat.size, changedAt: stat.ctimeMs, modifiedAt: stat.mtimeMs,
    } } : {}) };
}

async function recheckPath(target) {
  if (await realpath(target.parent) !== target.parent ||
      !sameFile(await lstat(target.parent), target.parentStat) ||
      !sameFile(await lstat(target.root), target.rootStat)) throw blocked();
  const current = await lstat(target.path).catch(error => {
    if (error.code === "ENOENT") return null;
    throw error;
  });
  if (current?.isSymbolicLink() || (current?.isFile() && current.nlink !== 1) ||
      (current ? !target.entry || !sameFile(current, target.entry) : target.entry)) throw blocked();
}

async function readText(target) {
  await recheckPath(target);
  const file = await open(target.path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const stat = await file.stat();
    if (!stat.isFile() || stat.nlink !== 1 || !sameFile(stat, target.entry) || stat.size > maxDataBytes) throw blocked();
    const bytes = Buffer.alloc(maxDataBytes + 1);
    let size = 0;
    for (;;) {
      const { bytesRead } = await file.read(bytes, size, bytes.length - size);
      if (!bytesRead) break;
      size += bytesRead;
      if (size > maxDataBytes) throw blocked();
    }
    return { text: new TextDecoder("utf-8", { fatal: true }).decode(bytes.subarray(0, size)) };
  } finally {
    await file.close();
  }
}

// The fixed host helper's cwd pins the approved parent. All staging, publication,
// and cleanup use leaf names relative to that directory, even if the path moves.
const commitText = String.raw`
import { randomUUID } from "node:crypto";
import { closeSync, constants, fstatSync, fsyncSync, linkSync, lstatSync, openSync,
  readFileSync, realpathSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { basename } from "node:path";

const { target, text } = JSON.parse(readFileSync(0, "utf8"));
const name = basename(target.path);
const sameFile = (actual, expected) => actual.dev === expected.dev && actual.ino === expected.ino;
const entry = name => {
  try {
    return lstatSync(name);
  } catch (error) {
    if (error.code === "ENOENT") return null;
    throw error;
  }
};

function isCurrent() {
  try {
    if (realpathSync(".") !== target.parent || !sameFile(lstatSync("."), target.parentStat) ||
        !sameFile(lstatSync(target.root), target.rootStat)) return false;
    const current = entry(name);
    if (!target.entry) return current === null;
    return current?.isFile() && current.nlink === 1 && sameFile(current, target.entry) &&
      current.size === target.entryVersion.size && current.ctimeMs === target.entryVersion.changedAt &&
      current.mtimeMs === target.entryVersion.modifiedAt;
  } catch (error) {
    if (error.code === "ENOENT" || error.code === "ENOTDIR") return false;
    throw error;
  }
}

function commit() {
  if (!isCurrent()) return false;
  const staging = ".harness-" + randomUUID() + ".tmp";
  const fd = openSync(staging, constants.O_WRONLY | constants.O_NOFOLLOW | constants.O_CREAT | constants.O_EXCL, 0o600);
  try {
    const started = fstatSync(fd);
    writeFileSync(fd, text);
    fsyncSync(fd);
    const staged = entry(staging);
    if (!staged?.isFile() || staged.nlink !== 1 || !sameFile(staged, started) || !isCurrent()) return false;
    if (target.entry) renameSync(staging, name);
    else {
      try {
        linkSync(staging, name);
      } catch (error) {
        if (error.code === "EEXIST") return false;
        throw error;
      }
    }
    return true;
  } finally {
    try {
      const staged = entry(staging);
      if (staged && sameFile(staged, fstatSync(fd))) unlinkSync(staging);
    } finally {
      closeSync(fd);
    }
  }
}

console.log(commit() ? "written" : "stale");
`;

async function writeText(target, text, { signal, verifyAuthorization }) {
  if (signal?.aborted || !(await verifyAuthorization())) throw blocked();
  const { dev, ino } = target.parentStat;
  const key = `${dev}:${ino}:${basename(target.path).normalize("NFC").toLowerCase()}`;
  if (activeReplacements.has(key)) throw new HarnessOperationBlocked("workspace_file_busy");
  activeReplacements.add(key);
  try {
    try {
      await recheckPath(target);
    } catch {
      throw blocked();
    }
    if (signal?.aborted) throw blocked();
    const worker = exec(process.execPath, ["--input-type=module", "--eval", commitText], {
      cwd: target.parent, env: {}, maxBuffer: 1024,
    });
    const input = worker.child.stdin;
    input.on("error", () => {});
    input.end(JSON.stringify({ target, text }));
    const result = await worker.catch(error => {
      if (error.code === "ENOENT" || error.code === "ENOTDIR") throw blocked();
      throw error;
    });
    if (result.stdout.trim() === "stale") throw blocked();
    if (result.stdout.trim() !== "written") throw new Error("The workspace replacement could not be confirmed.");
    return { written: true, bytes: Buffer.byteLength(text) };
  } finally {
    activeReplacements.delete(key);
  }
}

export function createWorkspaceOperations({ lifeRoot, skillStagingRoot, databases = {}, protectedFiles = {} } = {}) {
  const roots = new Map(Object.entries({ life: lifeRoot, skill_staging: skillStagingRoot }).filter(([, root]) => root));
  const data = new Map(Object.entries(databases));
  const protectedPaths = new Map(Object.entries(protectedFiles));
  for (const root of roots.values()) if (!isAbsolute(root)) throw new TypeError("A workspace root must be absolute.");
  const prepared = async ({ workspace, path }, options) => {
    const root = roots.get(workspace);
    if (!root) throw blocked();
    return locate(root, path, options);
  };
  const file = { workspace: z.enum([...roots.keys()]), path: pathSchema };
  const operations = [
    {
      name: "files.read_text", description: "Read one small text file in the selected local workspace.",
      schema: z.strictObject(file), approval: "none", effect: "read",
      prepare: async args => {
        if (!stageExtension.test(args.path)) throw blocked();
        return prepared(args);
      },
      run: (_, { binding }) => readText(binding),
    },
    {
      name: "files.list", description: "List visible entries in one local workspace folder.",
      schema: z.strictObject({ ...file, path: pathSchema.optional() }), approval: "none", effect: "read",
      prepare: args => prepared(args, { directory: true }),
      async run(_, { binding }) {
        await recheckPath(binding);
        const entries = [];
        let scanned = 0;
        let truncated = false;
        for await (const item of await opendir(binding.path)) {
          if (++scanned > 2000 || entries.length >= 100) {
            truncated = true;
            break;
          }
          if (pathSchema.safeParse(item.name).success && !sensitiveEntry.test(item.name) &&
              (item.isDirectory() || item.isFile())) {
            entries.push({ name: item.name, kind: item.isDirectory() ? "directory" : "file" });
          }
        }
        return { entries: entries.sort((a, b) => a.name.localeCompare(b.name)), truncated };
      },
    },
    {
      name: "files.write_text", description: "Create or replace a text file in the local life workspace or skill staging folder.",
      schema: z.strictObject({ ...file, text: textSchema }), approval: "none", effect: "write",
      prepare: async args => {
        if (!stageExtension.test(args.path)) throw blocked();
        return prepared(args, { missing: true, replacement: true });
      },
      run: ({ text }, context) => writeText(context.binding, text, context),
    },
    {
      name: "sqlite.read", description: "Read named columns of a registered local database table. Select a database, table and columns.",
      schema: z.strictObject({ database: label, table: identifier, columns: z.array(identifier).min(1).max(12),
        limit: z.number().int().min(1).max(50).default(20) }),
      approval: "required", effect: "read",
      async prepare({ database, table, columns }) {
        const registration = data.get(database);
        const allowed = registration && Object.hasOwn(registration.tables, table) && registration.tables[table];
        if (!allowed || columns.some(column => !allowed.includes(column)) || !isAbsolute(registration.path)) throw blocked();
        const path = resolve(registration.path);
        const target = await locate(dirname(path), basename(path));
        return { target, database, table, columns };
      },
      async run({ table, columns, limit }, { binding }) {
        await recheckPath(binding.target);
        for (const suffix of ["-journal", "-wal", "-shm"]) {
          const stat = await lstat(binding.target.path + suffix).catch(error => {
            if (error.code === "ENOENT") return null;
            throw error;
          });
          if (stat && (!stat.isFile() || stat.nlink !== 1)) throw blocked();
        }
        const db = new DatabaseSync(binding.target.path, { readOnly: true, enableForeignKeyConstraints: false, allowExtension: false });
        try {
          db.exec("PRAGMA trusted_schema = OFF");
          if (!db.prepare("SELECT 1 FROM main.sqlite_schema WHERE name = ? AND type = 'table' AND sql NOT LIKE 'CREATE VIRTUAL TABLE%'").get(table)) {
            throw blocked();
          }
          const selection = columns.map(column => `CASE WHEN length(CAST(src."${column}" AS BLOB)) <= 2048 AND typeof(src."${column}") != 'blob' THEN src."${column}" ELSE NULL END AS "${column}"`).join(", ");
          const rows = db.prepare(`SELECT ${selection} FROM main."${table}" AS src LIMIT ?`).all(limit);
          return { rows, limit };
        } finally {
          db.close();
        }
      },
    },
  ];
  if (protectedPaths.size) operations.push({
    name: "files.write_approved_text", description: "Replace one exact text file registered by the owner, with approval.",
    schema: z.strictObject({ file: label, text: textSchema }), approval: "required", effect: "write", allowProceed: false,
    async prepare({ file: selected }) {
      const path = protectedPaths.get(selected);
      if (typeof path !== "string" || !isAbsolute(path) || resolve(path) !== path || !stageExtension.test(path) ||
          !path.slice(1).split("/").every(part => pathSchema.safeParse(part).success && !sensitiveEntry.test(part))) throw blocked();
      return locate(dirname(path), basename(path), { replacement: true });
    },
    run: ({ text }, context) => writeText(context.binding, text, context),
  });
  return operations;
}

const privateV4 = new BlockList();
for (const [network, prefix] of [
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16],
  ["172.16.0.0", 12], ["192.0.0.0", 24], ["192.0.2.0", 24], ["192.88.99.0", 24], ["192.168.0.0", 16],
  ["198.18.0.0", 15], ["198.51.100.0", 24], ["203.0.113.0", 24], ["224.0.0.0", 3],
]) privateV4.addSubnet(network, prefix);
const globalV6 = new BlockList();
globalV6.addSubnet("2000::", 3, "ipv6");
const privateV6 = new BlockList();
for (const [network, prefix] of [["2001::", 23], ["2001:db8::", 32], ["2002::", 16], ["3fff::", 20]]) {
  privateV6.addSubnet(network, prefix, "ipv6");
}

function approvedUrl(value) {
  const url = new URL(value);
  const hostname = url.hostname.replace(/^\[|\]$/gu, "");
  if (url.protocol !== "https:" || url.port || url.username || url.password || url.hash ||
      hostname.endsWith(".") || isIP(hostname) || !hostname.includes(".") ||
      /\.(?:localhost|local|internal|home\.arpa|test|invalid|example|onion)$/iu.test(hostname)) throw blocked();
  return url;
}

function publicAddress({ address, family }) {
  if (family === 4 && isIP(address) === 4) return !privateV4.check(address);
  if (family === 6 && isIP(address) === 6) {
    return globalV6.check(address, "ipv6") && !privateV6.check(address, "ipv6");
  }
  return false;
}

function readHttps(url, { pinned, signal }, requestHttps) {
  return new Promise((done, fail) => {
    const outbound = requestHttps(url, { method: "GET", agent: false, autoSelectFamily: false, family: pinned.family, signal,
      headers: { Accept: "text/*, application/json" }, lookup(_, options, callback) {
        if (options.all) callback(null, [pinned]);
        else callback(null, pinned.address, pinned.family);
      } }, response => {
      const contentType = response.headers["content-type"]?.split(";")[0].trim() ?? "";
      if (response.statusCode < 200 || response.statusCode >= 300 ||
          !/^(?:text\/[a-z0-9._-]+|application\/(?:json|[a-z0-9._-]+\+json))$/iu.test(contentType)) {
        response.destroy();
        fail(new Error("The approved destination did not return a supported response."));
        return;
      }
      let size = 0;
      const buffers = [];
      response.on("data", chunk => {
        size += chunk.length;
        if (size > maxDataBytes) {
          response.destroy();
          fail(new Error("The approved response exceeded the byte limit."));
        } else buffers.push(chunk);
      });
      response.once("aborted", () => fail(new Error("The approved response was interrupted.")));
      response.once("error", fail);
      response.once("end", () => done({ status: response.statusCode, contentType, text: Buffer.concat(buffers).toString("utf8") }));
    });
    outbound.once("error", fail);
    outbound.end();
  });
}

export function createHttpOperations({ resolveHost = lookup, requestHttps = request,
  read = (url, options) => readHttps(url, options, requestHttps) } = {}) {
  return [{
    name: "http.get", description: "Read a small text response from an exact, approved public HTTPS URL. Redirects are blocked.",
    schema: z.strictObject({ url: z.string().min(1).max(2048) }), approval: "required", effect: "write",
    allowProceed: false, backends: ["local", "remote"],
    prepare: ({ url }) => ({ method: "GET", url: approvedUrl(url).href }),
    async run(_, { binding, signal, verifyAuthorization }) {
      const url = approvedUrl(binding.url);
      const addresses = await resolveHost(url.hostname, { all: true, verbatim: true });
      if (signal?.aborted || !addresses.length || !addresses.every(publicAddress) || !(await verifyAuthorization())) {
        throw blocked();
      }
      const timeout = AbortSignal.timeout(10_000);
      return read(url, { pinned: addresses[0], signal: signal ? AbortSignal.any([signal, timeout]) : timeout });
    },
  }];
}

const safeGitConfigKeys = /^(?:core\.(?:repositoryformatversion|filemode|bare|logallrefupdates|ignorecase|precomposeunicode|symlinks)|remote\.[^.]+\.(?:url|fetch)|branch\.[^.]+\.(?:remote|merge)|user\.(?:name|email)|extensions\.objectformat)$/u;

async function gitConfig(git, target, signal) {
  await recheckPath(target);
  const result = await exec(git, ["config", "--file", target.path, "--no-includes", "--null", "--list"], {
    cwd: target.root, env: defaultEnv, maxBuffer: maxDataBytes, timeout: 5000, signal,
  });
  if (result.stdout.split("\0").filter(Boolean).some(entry => !safeGitConfigKeys.test(entry.split("\n", 1)[0]))) {
    throw blocked();
  }
}

async function gitTarget(root) {
  if (!root || !isAbsolute(root) || await realpath(root) !== root) throw blocked();
  const gitDir = join(root, ".git");
  const directory = await lstat(gitDir);
  if (!directory.isDirectory() || await realpath(gitDir) !== gitDir) throw blocked();
  const config = await locate(gitDir, "config");
  for (const unsupported of ["commondir", "config.worktree", "objects/info/alternates"]) {
    if (await lstat(join(gitDir, unsupported)).then(() => true, error => {
      if (error.code === "ENOENT") return false;
      throw error;
    })) throw blocked();
  }
  return { checkout: root, config };
}

export function createGitOperations({ repositories = {}, git = "/usr/bin/git", gh, githubHome } = {}) {
  if (!isAbsolute(git) || (gh && (!isAbsolute(gh) || !githubHome || !isAbsolute(githubHome)))) {
    throw new TypeError("Git executable and GitHub environment must use owner-configured absolute paths.");
  }
  const projects = new Map(Object.entries(repositories));
  const repositorySchema = z.strictObject({ repository: reposlug });
  const prepare = async ({ repository }) => ({ repository, ...await gitTarget(projects.get(repository)) });
  async function invokeGit(args, { binding, signal, verifyAuthorization }, { write = false } = {}) {
    const { checkout, config } = binding;
    await gitConfig(git, config, signal);
    if ((write && !(await verifyAuthorization())) || signal?.aborted) throw blocked();
    const result = await exec(git, ["--no-pager", "--no-optional-locks", "--git-dir", config.root, "--work-tree", checkout,
      "-c", "core.fsmonitor=false", "-c", "core.hooksPath=/dev/null", ...args], {
      cwd: checkout, env: defaultEnv, maxBuffer: maxDataBytes, timeout: 8000, signal,
    });
    return result.stdout;
  }

  const operations = [
    {
      name: "git.status", description: "Read tracked-file status and branch state in a registered local Git checkout.",
      schema: repositorySchema, approval: "none", effect: "read", prepare,
      async run(_, context) {
        return { status: await invokeGit(["status", "--porcelain=v1", "--branch", "--untracked-files=no", "--ignore-submodules=all"], context) };
      },
    },
    {
      name: "git.read_commit", description: "Read timestamp, author and subject for one exact local commit ID.",
      schema: repositorySchema.extend({ commit: oid }), approval: "none", effect: "read", prepare,
      async run({ commit }, context) {
        return { commit: await invokeGit(["show", "--no-patch", "--no-ext-diff", "--no-textconv", "--format=%H%n%aI%n%an%n%s",
          commit, "--"], context) };
      },
    },
    {
      name: "git.create_branch", description: "Create a branch at an exact existing local commit without checking it out or pushing it.",
      schema: repositorySchema.extend({ branch, commit: oid }), approval: "required", effect: "write", allowProceed: false,
      prepare,
      async run({ branch: name, commit }, context) {
        const type = await invokeGit(["cat-file", "-t", commit], context);
        if (type.trim() !== "commit") throw blocked();
        await invokeGit(["branch", "--no-track", "--", name, commit], context, { write: true });
        return { created: true, branch: name, commit };
      },
    },
  ];
  if (gh) operations.push({
    name: "github.set_issue_title", description: "Change the title of one issue in a registered GitHub repository.",
    schema: repositorySchema.extend({ issue: z.number().int().min(1).max(100_000_000),
      title: z.string().trim().min(1).max(256).regex(/^[^\x00-\x1f\x7f]+$/u) }),
    approval: "required", effect: "write", allowProceed: false,
    prepare({ repository, issue }) {
      if (!projects.has(repository)) throw blocked();
      return { hostname: "github.com", repository, issue };
    },
    async run({ title }, { binding, signal, verifyAuthorization }) {
      if (signal?.aborted) throw blocked();
      const { repository, issue } = binding;
      const endpoint = ["api", `repos/${repository}/issues/${issue}`, "--hostname", "github.com"];
      const projection = ["--jq", "{number,title,pullRequest:has(\"pull_request\")}"];
      const options = {
        cwd: "/", env: { PATH: defaultEnv.PATH, HOME: githubHome, GH_PROMPT_DISABLED: "1", GH_PAGER: "cat", LC_ALL: "C" },
        maxBuffer: maxDataBytes, timeout: 10_000, signal,
      };
      const current = await exec(gh, [...endpoint, "--method", "GET", ...projection], options)
        .then(result => JSON.parse(result.stdout)).catch(() => null);
      if (current?.number !== issue || current.pullRequest !== false || signal?.aborted || !(await verifyAuthorization())) {
        throw blocked();
      }
      const result = await exec(gh, [...endpoint, "--method", "PATCH", "--raw-field", `title=${title}`, ...projection], options);
      const updated = JSON.parse(result.stdout);
      if (updated.number !== issue || updated.title !== title || updated.pullRequest !== false) {
        throw new Error("The changed issue could not be confirmed.");
      }
      return { changed: true, repository, issue };
    },
  });
  return operations;
}

export function createPublicBrowserOperations({ render, resolveHost, read } = {}) {
  if (typeof render !== "function") return [];
  const [http] = createHttpOperations({ resolveHost, read });
  return [{
    ...http, name: "browser.read_public_page", backends: ["remote"],
    description: "Read visible text from an exact, approved public HTTPS page in a disposable browser with networking turned off.",
    async run(args, context) {
      const page = await http.run(args, context);
      if (context.signal?.aborted || page.contentType !== "text/html") throw blocked();
      // The trusted adapter renders this snapshot in an isolated browser. It receives no URL,
      // owner cookies, credentials, account connection or signed-in desktop context.
      const rendered = await render({ html: page.text, signal: context.signal });
      const result = z.strictObject({ title: textSchema, text: textSchema }).safeParse(rendered);
      if (!result.success) throw new Error("The isolated browser returned an invalid read result.");
      return result.data;
    },
  }];
}
