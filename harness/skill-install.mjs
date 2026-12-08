import { execFile } from "node:child_process";
import { constants, lstatSync, mkdirSync, realpathSync, renameSync } from "node:fs";
import { lstat, mkdir, mkdtemp, open, readdir, realpath, rename, rm, writeFile } from "node:fs/promises";
import { createHash, randomUUID } from "node:crypto";
import { isAbsolute, join } from "node:path";
import { promisify } from "node:util";
import { crc32, inflateRawSync } from "node:zlib";
import { z } from "zod";
import {
  installationSkillSlots, parseSkillHeader, skillPackage, skillPackagePointer, skillPackageRevisions,
  withSkillPublicationGuard,
} from "../skill-system/skills.mjs";
import { actorSchema, backendSchema, languageSchema, operationNameSchema, runCodeSchema, skillScriptName, sourceSchema } from "./run-contract.mjs";

const exec = promisify(execFile);
const decoder = new TextDecoder("utf-8", { fatal: true });
const archiveLimit = 32 * 1024 * 1024;
const packageLimit = 64 * 1024 * 1024;
const fileLimit = 8 * 1024 * 1024;
const fileCount = 1024;
const stageTTL = 15 * 60_000;
const namePattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/u;
const digestPattern = /^[a-f0-9]{64}$/u;
const repositoryPattern = /^[A-Za-z0-9][A-Za-z0-9-]{0,38}\/[A-Za-z0-9_][A-Za-z0-9_.-]{0,99}$/u;
const commitPattern = /^[a-f0-9]{40}$/u;
const pathPart = /^[A-Za-z0-9_][A-Za-z0-9_.-]{0,125}$/u;
const deniedParts = new Set(["node_modules", "__pycache__", "credentials", "secrets"]);
const deniedExtension = /\.(?:pem|key|p12|pfx|sqlite(?:3)?|db|pyc)$/iu;
const lang = new Map([["py", "python"], ["js", "javascript"], ["mjs", "javascript"], ["ts", "typescript"], ["mts", "typescript"]]);
const declarationsName = "skill-harness.json";

const hash = bytes => createHash("sha256").update(bytes).digest("hex");
const badPackage = () => new Error("The skill archive has an unsupported entry or failed validation.");
const changed = () => new Error("The skill or destination changed. Prepare and approve a fresh installation.");
const blocked = () => new Error("The skill operation lacks current approval.");
const missingAsNull = error => { if (error.code === "ENOENT") return null; throw error; };

function archivePath(path) {
  if (typeof path !== "string" || !path.length || path.length > 240) throw badPackage();
  const parts = path.split("/");
  if (parts.length > 12 || parts.some(part => !pathPart.test(part.startsWith(".") ? part.slice(1) : part) ||
    part.endsWith("."))) throw badPackage();
  return path;
}

function cleanPath(path) {
  archivePath(path);
  if (path.split("/").some(part => !pathPart.test(part) ||
      deniedParts.has(part.toLowerCase()) || deniedExtension.test(part))) throw badPackage();
  return path;
}

function zipDirectory(archive) {
  if (!Buffer.isBuffer(archive) || archive.length < 22 || archive.length > archiveLimit) throw badPackage();
  let end = archive.length - 22;
  const earliest = Math.max(0, end - 65535);
  while (end >= earliest && !(archive.readUInt32LE(end) === 0x06054b50 &&
    end + 22 + archive.readUInt16LE(end + 20) === archive.length)) end--;
  if (end < earliest) throw badPackage();
  const entryCount = archive.readUInt16LE(end + 10);
  const start = archive.readUInt32LE(end + 16);
  if (!entryCount || entryCount > fileCount || archive.readUInt16LE(end + 4) || archive.readUInt16LE(end + 6) ||
      archive.readUInt16LE(end + 8) !== entryCount || start + archive.readUInt32LE(end + 12) !== end) throw badPackage();
  return { start, end, entryCount };
}

function registerPath(paths, path, directory) {
  const parts = path.split("/");
  for (let index = 1; index <= parts.length; index++) {
    const current = parts.slice(0, index).join("/");
    const key = current.toLowerCase();
    const exact = index === parts.length;
    const isDirectory = !exact || directory;
    const prior = paths.get(key);
    if (prior && (prior.path !== current || prior.directory !== isDirectory || (exact && prior.exact))) throw badPackage();
    paths.set(key, { path: current, directory: isDirectory, exact: exact || prior?.exact === true });
  }
}

function readZip(archive) {
  const { start, end, entryCount } = zipDirectory(archive);
  const paths = new Map();
  const offsets = [];
  const files = new Map();
  let cursor = start;
  let total = 0;
  for (let entry = 0; entry < entryCount; entry++) {
    if (cursor + 46 > end || archive.readUInt32LE(cursor) !== 0x02014b50) throw badPackage();
    const flags = archive.readUInt16LE(cursor + 8);
    const method = archive.readUInt16LE(cursor + 10);
    const checksum = archive.readUInt32LE(cursor + 16);
    const compressed = archive.readUInt32LE(cursor + 20);
    const size = archive.readUInt32LE(cursor + 24);
    const nameBytes = archive.readUInt16LE(cursor + 28);
    const next = cursor + 46 + nameBytes + archive.readUInt16LE(cursor + 30) + archive.readUInt16LE(cursor + 32);
    const mode = (archive.readUInt32LE(cursor + 38) >>> 16) & 0xf000;
    const offset = archive.readUInt32LE(cursor + 42);
    if (!nameBytes || next > end || archive.readUInt16LE(cursor + 34) || (flags & ~0x080e) ||
        (method !== 0 && method !== 8) || size > fileLimit || (total += size) > packageLimit ||
        offset + 30 > start || archive.readUInt32LE(offset) !== 0x04034b50) throw badPackage();
    const name = archive.subarray(cursor + 46, cursor + 46 + nameBytes);
    const rawName = decoder.decode(name);
    const directory = rawName.endsWith("/");
    const path = archivePath(directory ? rawName.slice(0, -1) : rawName);
    if ((mode !== 0 && mode !== (directory ? 0x4000 : 0x8000)) || (directory && size !== 0)) throw badPackage();
    registerPath(paths, path, directory);
    if (archive.readUInt16LE(offset + 6) !== flags || archive.readUInt16LE(offset + 8) !== method ||
        archive.readUInt16LE(offset + 26) !== nameBytes ||
        !archive.subarray(offset + 30, offset + 30 + nameBytes).equals(name)) throw badPackage();
    const from = offset + 30 + nameBytes + archive.readUInt16LE(offset + 28);
    const to = from + compressed;
    if (to > start) throw badPackage();
    let used = to;
    if (flags & 8) {
      if (to + 12 > start) throw badPackage();
      const descriptor = archive.readUInt32LE(to) === 0x08074b50 ? to + 4 : to;
      used = descriptor + 12;
      if (used > start || archive.readUInt32LE(descriptor) !== checksum ||
          archive.readUInt32LE(descriptor + 4) !== compressed || archive.readUInt32LE(descriptor + 8) !== size) throw badPackage();
    } else if (archive.readUInt32LE(offset + 14) !== checksum || archive.readUInt32LE(offset + 18) !== compressed ||
      archive.readUInt32LE(offset + 22) !== size) throw badPackage();
    offsets.push([offset, used]);
    const content = archive.subarray(from, to);
    const bytes = method === 0 ? Buffer.from(content) : inflateRawSync(content, { maxOutputLength: Math.max(size, 1) });
    if (bytes.length !== size || crc32(bytes) !== checksum) throw badPackage();
    if (!directory) files.set(path, bytes);
    cursor = next;
  }
  if (cursor !== end) throw badPackage();
  offsets.sort((a, b) => a[0] - b[0]);
  if (offsets.some(([offset], index) => index && offset < offsets[index - 1][1])) throw badPackage();
  return files;
}

const scriptSchema = z.strictObject({ capabilities: z.array(operationNameSchema).max(24).default([]) });
const declarationsSchema = z.strictObject({
  dependencies: z.array(z.string()).max(64).default([]),
  scripts: z.record(z.string().max(80), scriptSchema).default({}),
});
const emptyDeclarations = Object.freeze({ dependencies: [], scripts: {} });

function inspectPackage(files, name) {
  const entry = files.get("SKILL.md");
  if (!entry || entry.length > 262_144 || !parseSkillHeader(decoder.decode(entry).slice(0, 8192), name)) throw badPackage();
  const rules = files.get(declarationsName);
  if (!rules) return emptyDeclarations;
  if (rules.length > 16_384) throw badPackage();
  const declared = declarationsSchema.parse(JSON.parse(decoder.decode(rules)));
  for (const path of declared.dependencies) if (!files.has(cleanPath(path))) throw badPackage();
  for (const [script, { capabilities }] of Object.entries(declared.scripts)) {
    const language = scriptLanguage(script);
    if (!files.has(cleanPath(`scripts/${script}`)) || !language || new Set(capabilities).size !== capabilities.length) throw badPackage();
  }
  return declared;
}

function scriptLanguage(script) {
  return /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}\.[a-z]{2,3}$/u.test(script) ? lang.get(script.split(".").at(-1)) : undefined;
}

function selectPackage(files, subfolder, github) {
  let sources = files;
  if (github) {
    const folders = new Set([...files.keys()].map(path => path.includes("/") ? path.split("/")[0] : ""));
    if (folders.size !== 1 || folders.has("")) throw badPackage();
    const base = [...folders][0] + "/";
    sources = new Map([...files].map(([path, bytes]) => [path.slice(base.length), bytes]));
  }
  if (subfolder) {
    const prefix = cleanPath(subfolder) + "/";
    sources = new Map([...sources].filter(([path]) => path.startsWith(prefix)).map(([path, bytes]) => [path.slice(prefix.length), bytes]));
  }
  for (const path of sources.keys()) cleanPath(path);
  return sources;
}

function integrityOf(files) {
  return [...files].sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)
    .map(([path, bytes]) => [path, bytes.length, hash(bytes)]);
}
const revisionOf = files => hash(JSON.stringify(integrityOf(files)));

async function readPackage(directory, { legacy = false } = {}) {
  if (await realpath(directory) !== directory) throw badPackage();
  const files = new Map();
  const paths = new Map();
  let entriesSeen = 0;
  let total = 0;
  async function walk(dir, prefix) {
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      if (legacy && !prefix && [skillPackagePointer, skillPackageRevisions].includes(entry.name)) continue;
      if (++entriesSeen > fileCount) throw badPackage();
      const path = cleanPath(prefix + entry.name);
      const full = join(dir, entry.name);
      registerPath(paths, path, entry.isDirectory());
      if (entry.isDirectory()) {
        if (await realpath(full) !== full) throw badPackage();
        await walk(full, path + "/");
        continue;
      }
      if (!entry.isFile()) throw badPackage();
      const handle = await open(full, constants.O_RDONLY | constants.O_NOFOLLOW);
      try {
        const current = await handle.stat();
        if (!current.isFile() || current.nlink !== 1 || current.size > fileLimit || (total += current.size) > packageLimit) throw badPackage();
        const bytes = Buffer.alloc(current.size);
        const { bytesRead } = await handle.read(bytes, 0, current.size, 0);
        const last = await handle.stat();
        if (bytesRead !== current.size || last.size !== current.size || last.mtimeMs !== current.mtimeMs ||
            last.ctimeMs !== current.ctimeMs) throw changed();
        files.set(path, bytes);
      } finally { await handle.close(); }
    }
  }
  await walk(directory, "");
  return files;
}

// The host supplies the trusted gh binary and its existing signed-in home.
export function createGitHubSkillArchive({ gh, githubHome } = {}) {
  if (typeof gh !== "string" || !isAbsolute(gh) || typeof githubHome !== "string" || !isAbsolute(githubHome)) {
    throw new TypeError("Configure a signed-in GitHub CLI for skill imports.");
  }
  return async ({ repository, commit, signal }) => {
    if (!repositoryPattern.test(repository) || !commitPattern.test(commit)) throw badPackage();
    try {
      const result = await exec(gh, ["api", `repos/${repository}/zipball/${commit}`, "--hostname", "github.com", "--method", "GET"], {
        cwd: "/", env: { HOME: githubHome, PATH: "/usr/bin:/bin", GH_PROMPT_DISABLED: "1", GH_PAGER: "cat", LC_ALL: "C" },
        encoding: "buffer", maxBuffer: archiveLimit, timeout: 30_000, signal,
      });
      return result.stdout;
    } catch { throw new Error("The signed-in GitHub export could not be fetched at the requested commit."); }
  };
}

const pythonCheck = `try:
    compile(input["source"], "skill.py", "exec")
    finish(True)
except (SyntaxError, ValueError):
    finish(False)`;
const javascriptCheck = `import { registerHooks, stripTypeScriptTypes } from "node:module";
import * as vm from "node:vm";
async function parseModule(source) {
  if (typeof vm.SourceTextModule === "function") return new vm.SourceTextModule(source);
  // The trusted first statement prevents evaluation of package code. Resolve
  // stops static dependencies before loading them, after native compilation.
  const stopped = new Error("Stop after parsing");
  const marker = 127631;
  const body = source.replace(/^#![^\\r\\n]*/, "");
  const url = "data:text/javascript," + encodeURIComponent("throw " + marker + ";\\n" + body);
  const hook = registerHooks({ resolve(specifier, context, next) {
    if (context.parentURL === url) throw stopped;
    return next(specifier, context);
  } });
  try {
    await import(url);
    throw new Error("Parser guard did not run");
  } catch (error) {
    if (error !== stopped && error !== marker) throw error;
  } finally { hook.deregister(); }
}
try {
  const output = stripTypeScriptTypes(input.source);
  if (input.language === "javascript" && output !== input.source) finish(false);
  else {
    await parseModule(output);
    finish(true);
  }
} catch { finish(false); }`;

export function createSkillSyntaxValidator({ runtime, backend } = {}) {
  backendSchema.parse(backend);
  if (typeof runtime?.run !== "function") throw new TypeError("Configure an isolated syntax-check runtime.");
  return async ({ source, language, signal }) => {
    const python = language === "python";
    const runId = randomUUID();
    const result = await runtime.run({ runId, source: python ? pythonCheck : javascriptCheck,
      language: python ? "python" : "javascript", tools: [], input: { source, language }, signal,
      onOperation() { throw blocked(); },
    });
    return { valid: result === true, backend, runId };
  };
}

const authContext = z.strictObject({
  actor: actorSchema,
  session: z.string().min(1).max(128),
});
const stageSource = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("zip"), sha256: z.string().regex(digestPattern),
    bytes: z.instanceof(Buffer), subfolder: z.string().optional() }),
  z.strictObject({ kind: z.literal("github"), repository: z.string().regex(repositoryPattern),
    commit: z.string().regex(commitPattern), subfolder: z.string().optional() }),
]);
const requestSchema = z.strictObject({
  name: z.string().max(64).regex(namePattern),
  source: stageSource,
  replace: z.strictObject({ revision: z.string().regex(digestPattern), bundled: z.boolean().default(false) }).optional(),
});
const capabilitiesSchema = z.array(operationNameSchema).max(24);
function exactIdentity(context) {
  const identity = authContext.parse({ actor: context?.actor, session: context?.session });
  return { ...identity, actor: Object.freeze(identity.actor) };
}

function identityOf(stat) {
  return stat ? [stat.dev, stat.ino] : null;
}

function same(a, b) { return JSON.stringify(a) === JSON.stringify(b); }
function pathIdentity(path) { return lstat(path).then(identityOf, missingAsNull); }

async function targetSnapshot(root, name) {
  const rootStat = await lstat(root);
  if (!rootStat.isDirectory() || (process.getuid && rootStat.uid !== process.getuid()) || (rootStat.mode & 0o022)) {
    throw new Error("Use a skill directory writable only by the local owner.");
  }
  const names = await readdir(root);
  if (names.some(existing => existing !== name && existing.toLowerCase() === name)) throw badPackage();
  const directory = join(root, name);
  const directoryStat = await lstat(directory).catch(missingAsNull);
  const { builtIn, owner } = await installationSkillSlots(root, name);
  if ((directoryStat && (!directoryStat.isDirectory() || !owner || owner.baseDirectory !== directory)) ||
      (owner && owner.baseDirectory !== directory)) throw new Error("Resolve the existing skill folder or group before installing this package.");
  const selected = owner ?? builtIn;
  const installed = selected ? revisionOf(await readPackage(selected.directory, { legacy: !selected.info.revision })) : null;
  if (owner?.info.revision && owner.info.revision !== installed) throw changed();
  const pointerId = await pathIdentity(join(directory, skillPackagePointer));
  return {
    rootId: identityOf(rootStat), directoryId: identityOf(directoryStat), pointerId,
    installed, bundled: !owner && Boolean(builtIn), overridesBundled: owner?.overridesBundled === true,
  };
}

function syncIdentity(root, directory, expectedRootId, expectedFolderId) {
  if (realpathSync(root) !== root || realpathSync(directory) !== directory ||
      !same(identityOf(lstatSync(root)), expectedRootId) ||
      !same(identityOf(lstatSync(directory)), expectedFolderId)) throw changed();
}

async function materialize(root, binding, files, baseline, recheck, ensureDispatchable) {
  const { name, revision, overridesBundled, source } = binding;
  const directory = join(root, name);
  const scratch = await mkdtemp(join(root, ".package-stage-"));
  const scratchId = identityOf(lstatSync(scratch));
  try {
    const bundle = join(scratch, "package");
    await mkdir(bundle, { mode: 0o700 });
    for (const [path, bytes] of files) {
      const parts = path.split("/");
      const folder = join(bundle, ...parts.slice(0, -1));
      await mkdir(folder, { recursive: true, mode: 0o700 });
      await writeFile(join(folder, parts.at(-1)), bytes, { flag: "wx", mode: 0o400 });
    }
    const manifest = JSON.stringify({ source, files: integrityOf(files) });
    if (revisionOf(await readPackage(bundle)) !== revision || !same(await targetSnapshot(root, name), baseline)) throw changed();
    const pointerBytes = JSON.stringify({ revision, overridesBundled });
    const initial = join(scratch, "first");
    const stagedPointer = join(scratch, skillPackagePointer);
    const stagedManifest = join(scratch, "integrity.json");
    if (!baseline.directoryId) {
      await mkdir(join(initial, skillPackageRevisions), { recursive: true, mode: 0o700 });
      await rename(bundle, join(initial, skillPackageRevisions, revision));
      await writeFile(join(initial, skillPackageRevisions, `${revision}.json`), manifest, { flag: "wx", mode: 0o400 });
      await writeFile(join(initial, skillPackagePointer), pointerBytes, { flag: "wx", mode: 0o600 });
    } else {
      await writeFile(stagedManifest, manifest, { flag: "wx", mode: 0o400 });
      await writeFile(stagedPointer, pointerBytes, { flag: "wx", mode: 0o600 });
    }
    // Approval may delegate to legacy authoring. Recheck before taking its
    // guard, then validate the exact outgoing digest under that same guard.
    await recheck();
    if (realpathSync(root) !== root || !same(identityOf(lstatSync(root)), baseline.rootId)) throw changed();
    await withSkillPublicationGuard(root, async () => {
      if (!same(await targetSnapshot(root, name), baseline)) throw changed();
      if (!baseline.directoryId) {
        ensureDispatchable();
        if (realpathSync(root) !== root || !same(identityOf(lstatSync(root)), baseline.rootId) ||
            lstatSync(directory, { throwIfNoEntry: false })) throw changed();
        renameSync(initial, directory);
        return;
      }

      const revisions = join(directory, skillPackageRevisions);
      const destination = join(revisions, revision);
      const integrity = `${destination}.json`;
      const revisionsId = await pathIdentity(revisions);
      if (revisionsId && await realpath(revisions) !== revisions) throw changed();
      const destinationId = await pathIdentity(destination);
      if (destinationId && revisionOf(await readPackage(destination)) !== revision) throw changed();
      const integrityFile = await open(integrity, constants.O_RDONLY | constants.O_NOFOLLOW).catch(missingAsNull);
      let integrityId = null;
      if (integrityFile) {
        try {
          const stat = await integrityFile.stat();
          if (!stat.isFile() || stat.nlink !== 1 || stat.size !== Buffer.byteLength(manifest) ||
              await integrityFile.readFile("utf8") !== manifest) throw changed();
          integrityId = identityOf(stat);
        } finally { await integrityFile.close(); }
      }
      ensureDispatchable();
      syncIdentity(root, directory, baseline.rootId, baseline.directoryId);
      const pointer = join(directory, skillPackagePointer);
      if (!same(identityOf(lstatSync(pointer, { throwIfNoEntry: false })), baseline.pointerId) ||
          !same(identityOf(lstatSync(revisions, { throwIfNoEntry: false })), revisionsId) ||
          !same(identityOf(lstatSync(destination, { throwIfNoEntry: false })), destinationId) ||
          !same(identityOf(lstatSync(integrity, { throwIfNoEntry: false })), integrityId)) throw changed();
      if (!revisionsId) mkdirSync(revisions, { mode: 0o700 });
      // An interrupted publication may leave a verified, inactive revision.
      // Only republish matching bytes. Never delete a shared revision on error.
      if (!destinationId) renameSync(bundle, destination);
      if (!integrityId) renameSync(stagedManifest, integrity);
      renameSync(stagedPointer, pointer);
    });
  } finally {
    if (same(identityOf(lstatSync(scratch, { throwIfNoEntry: false })), scratchId) &&
        await realpath(scratch).catch(() => "") === scratch) await rm(scratch, { recursive: true, force: true });
  }
}

export function createSkillInstaller({ root, authorize, verifyAuthorization, checkSyntax, fetchGitArchive, syntaxBackend = "remote",
  allowBundledOverride = [], selectSkill = skillPackage, now = Date.now } = {}) {
  if (typeof root !== "string" || !isAbsolute(root) || typeof authorize !== "function" ||
      typeof verifyAuthorization !== "function") throw new TypeError("Configure a skill root and approval owner.");
  backendSchema.parse(syntaxBackend);
  const bundledNames = new Set(allowBundledOverride);
  const staged = new Map();
  const running = new Set();
  async function requireApproval(binding, context) {
    if (context?.signal?.aborted || await authorize(binding, context) !== true || context?.signal?.aborted) throw blocked();
  }
  async function recheckApproval(binding, context) {
    if (context?.signal?.aborted || await verifyAuthorization(binding, context) !== true || context?.signal?.aborted) throw blocked();
  }

  async function preview({ name }, context) {
    exactIdentity(context);
    if (typeof name !== "string" || name.length > 64 || !namePattern.test(name)) throw badPackage();
    const baseline = await targetSnapshot(await realpath(root), name);
    return { name, revision: baseline.installed, bundled: baseline.bundled,
      canReplace: !baseline.bundled || bundledNames.has(name) };
  }

  async function stage(request, context) {
    const { name, source, replace } = requestSchema.parse(request);
    const identity = exactIdentity(context);
    if (source.subfolder) cleanPath(source.subfolder);
    const ownerRoot = await realpath(root);
    const baseline = await targetSnapshot(ownerRoot, name);
    if (baseline.installed !== (replace?.revision ?? null) || baseline.bundled !== (replace?.bundled ?? false) ||
        (baseline.bundled && !bundledNames.has(name))) throw changed();
    let archive;
    let pinned;
    if (source.kind === "github") {
      if (typeof fetchGitArchive !== "function") throw new Error("GitHub skill export is unavailable.");
      const { repository, commit, subfolder } = source;
      pinned = Object.freeze({ kind: source.kind, repository, commit, subfolder: subfolder ?? null });
      const fetchBinding = Object.freeze({ operation: "skill.fetch", ...identity, source: pinned, destination: "api.github.com" });
      await requireApproval(fetchBinding, context);
      await recheckApproval(fetchBinding, context);
      archive = await fetchGitArchive({ repository, commit, signal: context?.signal });
    } else {
      if (source.bytes.length > archiveLimit || hash(source.bytes) !== source.sha256) throw badPackage();
      archive = Buffer.from(source.bytes);
      pinned = { kind: source.kind, sha256: source.sha256, subfolder: source.subfolder ?? null };
    }
    let files;
    try {
      files = selectPackage(readZip(archive), source.subfolder, source.kind === "github");
      inspectPackage(files, name);
    } catch { throw badPackage(); }
    if (context?.signal?.aborted) throw blocked();
    const revision = revisionOf(files);
    const stageId = randomUUID();
    const binding = Object.freeze({
      operation: "skill.install", ...identity, name, destination: join(ownerRoot, name),
      source: Object.freeze({ ...pinned, archiveDigest: hash(archive) }),
      revision, replaces: baseline.installed, overridesBundled: baseline.bundled || baseline.overridesBundled,
    });
    for (const [id, item] of staged) if (item.expires <= now()) staged.delete(id);
    if (staged.size >= 4) throw new Error("Too many skill packages are waiting for installation.");
    staged.set(stageId, { files, ownerRoot, baseline, binding, expires: now() + stageTTL });
    return { stageId, name, revision, replaces: baseline.installed, files: files.size };
  }

  async function install({ stageId }, context) {
    const item = staged.get(stageId);
    const identity = exactIdentity(context);
    if (!item || item.expires <= now() || !same(identity.actor, item.binding.actor) ||
        identity.session !== item.binding.session || running.has(item.binding.destination)) throw blocked();
    const { binding, baseline, files, ownerRoot } = item;
    running.add(binding.destination);
    try {
      await requireApproval(binding, context);
      staged.delete(stageId);
      if (item.expires <= now() || !same(await targetSnapshot(ownerRoot, binding.name), baseline)) throw changed();
      if (baseline.installed === binding.revision && baseline.pointerId) {
        await recheckApproval(binding, context);
        if (!same(await targetSnapshot(ownerRoot, binding.name), baseline)) throw changed();
        return { installed: binding.name, revision: binding.revision, files: files.size, unchanged: true };
      }
      const ensureDispatchable = () => {
        if (item.expires <= now() || context?.signal?.aborted) throw blocked();
      };
      await materialize(ownerRoot, binding, files, baseline, () => recheckApproval(binding, context), ensureDispatchable);
      return { installed: binding.name, revision: binding.revision, files: files.size };
    } finally { running.delete(binding.destination); }
  }

  async function resolveScript(request, context) {
    const language = languageSchema.parse(context?.language);
    const parsed = runCodeSchema.parse({ code: request, language, backend: context?.backend }).code;
    if (typeof parsed === "string") throw blocked();
    const code = { ...parsed, script: skillScriptName(parsed.script) };
    const backend = backendSchema.parse(context?.backend);
    const identity = exactIdentity(context);
    const capabilities = [...new Set(capabilitiesSchema.parse(context?.scope ?? []))].sort();
    if (typeof checkSyntax !== "function" || scriptLanguage(code.script) !== language) throw blocked();
    const selected = await selectSkill(code.skill);
    const ownerRoot = await realpath(root);
    if (selected?.revision !== code.revision ||
        selected.directory !== join(ownerRoot, code.skill, skillPackageRevisions, code.revision)) throw changed();
    const files = await readPackage(selected.directory);
    if (revisionOf(files) !== code.revision) throw changed();
    const declared = inspectPackage(files, code.skill).scripts;
    if (capabilities.some(capability => !declared[code.script]?.capabilities.includes(capability))) throw blocked();
    const scriptBytes = files.get(`scripts/${code.script}`);
    if (!scriptBytes) throw blocked();
    const source = sourceSchema.parse(decoder.decode(scriptBytes));
    const binding = Object.freeze({
      operation: "skill.script", ...identity, skill: code.skill, revision: code.revision,
      script: code.script, sourceDigest: hash(scriptBytes), language, backend,
      argsDigest: hash(JSON.stringify(code.args ?? [])), capabilities: Object.freeze(capabilities),
    });
    await requireApproval(binding, context);
    const syntax = await checkSyntax({ source, language, signal: context?.signal, binding });
    if (syntax?.valid !== true || syntax.backend !== syntaxBackend) {
      throw new Error("The skill script did not pass syntax validation in the configured isolated backend.");
    }
    await recheckApproval(binding, context);
    const current = await selectSkill(code.skill);
    if (current?.revision !== code.revision || current.directory !== selected.directory ||
        revisionOf(await readPackage(current.directory)) !== code.revision) throw changed();
    return { source, input: { args: code.args ?? [] }, capabilities, skill: { entry: code.script, files },
      syntax: { backend: syntax.backend, ...(syntax.runId ? { runId: syntax.runId } : {}) } };
  }

  return { preview, stage, install, resolveScript };
}
