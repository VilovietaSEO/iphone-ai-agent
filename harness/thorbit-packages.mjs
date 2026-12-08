import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { closeSync, constants, fstatSync, linkSync, lstatSync, openSync, readSync, realpathSync, unlinkSync } from "node:fs";
import { lstat, mkdir, mkdtemp, open, realpath, rm, writeFile } from "node:fs/promises";
import { basename, dirname, isAbsolute, join, resolve } from "node:path";
import { promisify } from "node:util";
import { z } from "zod";
import {
  loadSkill, skillCatalog, skillPackage, skillPackagePointer, skillPackageRevisions, withSkillPublicationGuard,
} from "../skill-system/skills.mjs";
import { HarnessOperationBlocked } from "./broker.mjs";

const exec = promisify(execFile);
const digest = bytes => createHash("sha256").update(bytes).digest("hex");
const sha = z.string().regex(/^[a-f0-9]{64}$/u);
const absolute = z.string().max(1024).refine(isAbsolute);
const packageNames = [
  "thorbit", "database-v2", "local-onpage-v2", "semantic-html",
  "advanced-seo-audit-v2", "internal-linking-v2", "interactive-elements",
];
const declaredDependencies = {
  thorbit: ["database-v2", "thorbit-data", "thorbit-authorization"],
  "database-v2": ["sqlite-operation", "database-v2-store"],
  "local-onpage-v2": ["database-v2", "local-onpage-runtime"],
  "semantic-html": ["web-builder-runtime"],
  "advanced-seo-audit-v2": ["database-v2", "technical-audit-connectors"],
  "internal-linking-v2": ["database-v2", "link-index", "internal-linking-connectors"],
  "interactive-elements": ["web-builder-runtime"],
};
const migrations = [
  "001_store.sql", "002_domain_projections.sql", "003_fal_budget.sql",
  "004_site_materials.sql", "005_email_campaigns.sql", "006_seo_campaigns.sql",
  "007_design_results.sql", "008_thorbit_core.sql",
];
const appId = 1129338418;
const databaseName = "project-data.sqlite3";
const archiveLimit = 32 * 1024 * 1024;
const manifestLimit = 64 * 1024;
const privatePlans = new WeakSet();
const subfolder = z.string().max(512).regex(/^[A-Za-z0-9_-]+(?:[.][A-Za-z0-9_-]+)*(?:\/[A-Za-z0-9_-]+(?:[.][A-Za-z0-9_-]+)*)*$/u).optional();
const manifestSchema = z.strictObject({
  version: z.literal(1),
  packages: z.array(z.strictObject({
    name: z.enum(packageNames),
    revision: sha,
    replaces: z.strictObject({ revision: sha, bundled: z.boolean() }).optional(),
    resource: z.string().max(180).regex(/^(?:[A-Za-z0-9_-]+\/)*[A-Za-z0-9_-]+[.](?:md|html)$/u).optional(),
    source: z.discriminatedUnion("kind", [
      z.strictObject({ kind: z.literal("zip"), file: absolute, sha256: sha, subfolder }),
      z.strictObject({ kind: z.literal("github"), repository: z.string().max(140).regex(/^[A-Za-z0-9-]+\/[A-Za-z0-9_.-]+$/u),
        commit: z.string().regex(/^[a-f0-9]{40}$/u), subfolder }),
    ]),
  })).length(packageNames.length),
  sqliteOperation: z.strictObject({ directory: absolute, cli: sha, runtime: sha }),
  database: z.strictObject({ directory: absolute, migrations: z.array(sha).length(migrations.length) }),
});

async function ownerDirectory(path, mask = 0o077) {
  const exact = resolve(path);
  const stat = await lstat(exact);
  if (exact !== await realpath(exact) || !stat.isDirectory() || (stat.mode & mask) ||
      (process.getuid && stat.uid !== process.getuid())) {
    throw new Error("Use an owner-controlled local directory.");
  }
  return { path: exact, dev: stat.dev, ino: stat.ino };
}

async function ownerFile(path, maximum, { mask = 0o077, expected } = {}) {
  const exact = resolve(path);
  if (exact !== await realpath(exact)) throw new Error("Use the exact local file selected for this setup.");
  const file = await open(exact, constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    const stat = await file.stat();
    if (!stat.isFile() || stat.nlink !== 1 || stat.size < 1 || stat.size > maximum || (stat.mode & mask) ||
        (process.getuid && stat.uid !== process.getuid())) throw new Error("Use an owner-controlled local file.");
    const bytes = Buffer.alloc(stat.size + 1);
    let count = 0;
    while (count < bytes.length) {
      const { bytesRead } = await file.read(bytes, count, bytes.length - count, count);
      if (!bytesRead) break;
      count += bytesRead;
    }
    const readback = bytes.subarray(0, count);
    if (count !== stat.size || (expected && digest(readback) !== expected)) {
      throw new Error("The exact file changed after it was pinned.");
    }
    return readback;
  } finally {
    await file.close();
  }
}

function freeze(value) {
  if (value && typeof value === "object") {
    Object.values(value).forEach(freeze);
    Object.freeze(value);
  }
  return value;
}

function approvedPlan(plan) {
  if (!privatePlans.has(plan)) throw new TypeError("Load the private Thorbit package manifest first.");
  return plan;
}

export async function thorbitPackagePlan({ manifestPath, catalog = skillCatalog } = {}) {
  if (!isAbsolute(manifestPath ?? "")) throw new TypeError("Select the absolute path to the private Thorbit manifest.");
  const source = await ownerFile(manifestPath, manifestLimit);
  let parsed;
  try { parsed = manifestSchema.parse(JSON.parse(source.toString("utf8"))); }
  catch { throw new Error("The private Thorbit manifest is invalid."); }
  const indexed = new Map(parsed.packages.map(item => [item.name, item]));
  if (indexed.size !== packageNames.length) throw new Error("Provide one pin for each of the seven named Thorbit skills.");
  if (parsed.packages.some(item => item.replaces?.bundled && item.name !== "thorbit")) {
    throw new Error("Only the bundled Thorbit skill has an explicit replacement scope in this set.");
  }
  const dataVizCount = (await catalog()).filter(item => item.name === "data-viz").length;
  if (dataVizCount !== 1) throw new Error("Verify the existing Data Viz skill before installing this set.");
  if (basename(resolve(parsed.database.directory)) !== "database-v2") {
    throw new Error("Select a dedicated database-v2 directory for the project store.");
  }
  const plan = freeze({
    ...parsed,
    packages: packageNames.map(name => ({ ...indexed.get(name), dependencies: [...declaredDependencies[name]] })),
    dataViz: "kept",
    manifestDigest: digest(source),
  });
  privatePlans.add(plan);
  return plan;
}

export async function installThorbitPackages({ plan, installer, context, catalog = skillCatalog } = {}) {
  approvedPlan(plan);
  const results = [];
  for (const item of plan.packages) {
    context?.signal?.throwIfAborted();
    const current = await installer.preview({ name: item.name }, context);
    if (current.revision === item.revision && !current.bundled) {
      results.push({ name: item.name, revision: item.revision, state: "kept" });
      continue;
    }
    if (current.revision !== (item.replaces?.revision ?? null) || current.bundled !== (item.replaces?.bundled ?? false)) {
      throw new Error("The existing skill revision differs from the approved replacement.");
    }
    const source = item.source.kind === "zip" ? {
      kind: "zip", sha256: item.source.sha256, subfolder: item.source.subfolder,
      bytes: await ownerFile(item.source.file, archiveLimit, { expected: item.source.sha256 }),
    } : item.source;
    const staged = await installer.stage({ name: item.name, source, replace: item.replaces }, context);
    if (staged.revision !== item.revision) throw new Error("The staged package differs from the approved revision.");
    const installed = await installer.install({ stageId: staged.stageId }, context);
    if (installed.installed !== item.name || installed.revision !== item.revision) {
      throw new Error("The skill installer did not confirm the expected revision.");
    }
    results.push({ name: item.name, revision: item.revision, state: "installed" });
  }
  const available = await catalog();
  if (available.filter(item => item.name === "data-viz").length !== 1 ||
      results.some(item => !available.some(skill => skill.name === item.name && skill.revision === item.revision))) {
    throw new Error("The active skill catalog did not confirm the expected package set.");
  }
  return results;
}

// The probe must exercise a trusted representative workflow with the named dependencies.
// Catalog presence alone can establish a readable package, never workflow readiness.
export async function inspectThorbitPackages({ plan, probe, load = loadSkill.run, signal } = {}) {
  approvedPlan(plan);
  const readback = [];
  for (const item of plan.packages) {
    signal?.throwIfAborted();
    const entry = await load({ skill: item.name, resource: "SKILL.md", revision: item.revision });
    const reference = item.resource && await load({ skill: item.name, resource: item.resource, revision: item.revision });
    const readable = entry?.skill === item.name && entry.revision === item.revision && Boolean(entry.guidance) &&
      (!item.resource || reference?.skill === item.name && reference.resource === item.resource && Boolean(reference.guidance));
    const proof = readable && typeof probe === "function" && await probe({
      name: item.name, revision: item.revision, dependencies: item.dependencies, signal,
    });
    const callable = proof?.revision === item.revision && proof?.passed === true &&
      item.dependencies.every(name => proof.dependencies?.includes(name));
    readback.push({ name: item.name, revision: item.revision, state: callable ? "verified" : readable ? "readable" : "unavailable",
      ...(callable ? {} : { dependencies: item.dependencies }) });
  }
  return readback;
}

async function exactDatabase(path) {
  const stat = await lstat(path).catch(error => {
    if (error.code === "ENOENT") return null;
    throw error;
  });
  if (stat && (!stat.isFile() || stat.nlink !== 1 || (stat.mode & 0o077) ||
      (process.getuid && stat.uid !== process.getuid()) || await realpath(path) !== path)) {
    throw new Error("The configured project store is not an owner-private SQLite file.");
  }
  return stat && [stat.dev, stat.ino];
}

async function runSqlite(python, paths, database, arguments_, signal) {
  try {
    const { stdout } = await exec(python, ["-I", "-B", paths.cli, "--db", database, ...arguments_], {
      cwd: paths.cwd, env: { LANG: "C", LC_ALL: "C" },
      timeout: 15_000, maxBuffer: 64 * 1024, signal,
    });
    return JSON.parse(stdout);
  } catch {
    signal?.throwIfAborted();
    throw new Error("The pinned SQLite Operation command failed.");
  }
}

// Isolated Python omits the script directory from sys.path. Insert only the
// private snapshot directory before importing the two pinned operator modules.
const launcher = 'import runpy,sys\nfrom pathlib import Path\nsys.path.insert(0,str(Path(__file__).resolve().parent))\nrunpy.run_module("sqlite_cli",run_name="__main__")\n';

async function withSqliteOperator(plan, python, signal, operation) {
  if (!isAbsolute(python ?? "")) throw new TypeError("Configure an absolute host Python interpreter for SQLite Operation.");
  const directory = await ownerDirectory(plan.database.directory);
  const sqlite = await ownerDirectory(plan.sqliteOperation.directory, 0o022);
  const sqliteBin = join(sqlite.path, "bin");
  const [cli, runtime] = await Promise.all([
    ownerFile(join(sqliteBin, "sqlite_cli.py"), 512 * 1024, { mask: 0o022, expected: plan.sqliteOperation.cli }),
    ownerFile(join(sqliteBin, "runtime_sqlite.py"), 512 * 1024, { mask: 0o022, expected: plan.sqliteOperation.runtime }),
  ]);
  signal?.throwIfAborted();
  const scratch = await mkdtemp(join(directory.path, ".provision-"));
  try {
    const launch = join(scratch, "launch.py");
    for (const [name, bytes] of [["launch.py", launcher], ["sqlite_cli.py", cli], ["runtime_sqlite.py", runtime]]) {
      await writeFile(join(scratch, name), bytes, { mode: 0o400, flag: "wx" });
    }
    const paths = { cwd: scratch, cli: launch };
    return await operation({ directory, scratch, query: (target, ...args) => runSqlite(python, paths, target, args, signal) });
  } finally {
    await rm(scratch, { recursive: true, force: true });
  }
}

async function verifyStore(plan, query, target) {
  const doctor = await query(target, "doctor");
  if (doctor?.application_id !== appId || doctor.integrity !== "ok" || doctor.foreign_keys !== 1 ||
      doctor.journal_mode !== "delete" || !Array.isArray(doctor.foreign_key_errors) || doctor.foreign_key_errors.length) {
    throw new Error("SQLite Operation did not confirm a healthy Database v2 store.");
  }
  const ledger = await query(target, "inspect", "--sql", "SELECT version, migration_sha256 FROM schema_migrations ORDER BY version",
    "--limit", String(migrations.length));
  if (!Array.isArray(ledger.rows) || ledger.has_more || ledger.rows.length !== migrations.length ||
      ledger.rows.some((row, index) => row.version !== index + 1 || row.migration_sha256 !== plan.database.migrations[index])) {
    throw new Error("The existing project store differs from the pinned migration ledger. Use the Database v2 upgrade and recovery workflow.");
  }
  return { applicationId: appId, integrity: doctor.integrity, sqliteVersion: doctor.sqlite_version,
    migrations: ledger.rows.map(row => ({ version: row.version, sha256: row.migration_sha256 })) };
}

function activePackagePointer(packageDirectory, revision, revisionDirectory) {
  let fd;
  try {
    const bytes = Buffer.alloc(1024);
    fd = openSync(join(packageDirectory, skillPackagePointer), constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    const pointer = fstatSync(fd);
    if (!pointer.isFile() || pointer.nlink !== 1 || pointer.mode & 0o077 || pointer.size >= bytes.length ||
        (process.getuid && pointer.uid !== process.getuid())) return false;
    const length = readSync(fd, bytes, 0, bytes.length, 0);
    return length === pointer.size && JSON.parse(bytes.toString("utf8", 0, length))?.revision === revision &&
      realpathSync(revisionDirectory) === revisionDirectory && lstatSync(revisionDirectory).isDirectory();
  } catch {
    return false;
  } finally {
    if (fd !== undefined) closeSync(fd);
  }
}

export async function initializeDatabaseV2({ plan, python, authorize, verifyAuthorization, select = skillPackage, signal } = {}) {
  approvedPlan(plan);
  if (typeof authorize !== "function" || typeof verifyAuthorization !== "function") {
    throw new TypeError("Database v2 setup needs an exact owner authorization and live verification.");
  }
  const pkg = plan.packages.find(item => item.name === "database-v2");
  const active = await select("database-v2");
  if (active?.name !== "database-v2" || active.own !== true || active.revision !== pkg.revision ||
      !isAbsolute(active.directory ?? "")) throw new Error("Activate the pinned Database v2 package first.");
  const packageDirectory = dirname(dirname(active.directory));
  const publicationRoot = dirname(packageDirectory);
  if (packageDirectory !== join(publicationRoot, pkg.name) ||
      active.directory !== join(packageDirectory, skillPackageRevisions, pkg.revision)) {
    throw new Error("Activate the pinned Database v2 package first.");
  }
  const directory = await ownerDirectory(plan.database.directory);
  const binding = freeze({
    operation: "database_v2.initialize", target: join(directory.path, databaseName),
    manifestDigest: plan.manifestDigest, revision: pkg.revision, migrations: [...plan.database.migrations],
  });
  return withSqliteOperator(plan, python, signal, async ({ scratch, query }) => {
    async function readExisting(identity) {
      const receipt = await verifyStore(plan, query, binding.target);
      if (JSON.stringify(await exactDatabase(binding.target)) !== JSON.stringify(identity)) {
        throw new Error("The project store changed during readback.");
      }
      return { state: "ready", ...receipt };
    }
    const existing = await exactDatabase(binding.target);
    if (existing) return readExisting(existing);
    if (await authorize(binding) !== true || signal?.aborted) throw new Error("Database v2 initialization was not approved.");
    const staged = join(scratch, databaseName);
    // An exclusive empty file stays private when the native migration CLI opens it.
    await writeFile(staged, "", { mode: 0o600, flag: "wx" });
    for (const [index, name] of migrations.entries()) {
      signal?.throwIfAborted();
      const expected = plan.database.migrations[index];
      const bytes = await ownerFile(join(active.directory, "bin", name), 8 * 1024 * 1024, { mask: 0o022, expected });
      const path = join(scratch, name);
      await writeFile(path, bytes, { mode: 0o400, flag: "wx" });
      const result = await query(staged, "migrate", "--version", String(index + 1), "--file", path);
      if (result?.version !== index + 1 || result.sha256 !== expected || result.state !== "applied") {
        throw new Error("SQLite Operation did not confirm the approved migration.");
      }
    }
    const receipt = await verifyStore(plan, query, staged);
    if (await verifyAuthorization(binding) !== true || signal?.aborted) throw new Error("Database v2 initialization approval expired.");
    const current = await select("database-v2");
    if (current?.name !== pkg.name || current.revision !== pkg.revision || current.directory !== active.directory) {
      throw new Error("The active Database v2 package changed during setup.");
    }
    const published = await withSkillPublicationGuard(publicationRoot, () => {
      if (!activePackagePointer(packageDirectory, pkg.revision, active.directory)) {
        throw new Error("The active Database v2 package changed during setup.");
      }
      const lastDirectory = lstatSync(directory.path);
      if (realpathSync(directory.path) !== directory.path || !lastDirectory.isDirectory() ||
          lastDirectory.dev !== directory.dev || lastDirectory.ino !== directory.ino || (lastDirectory.mode & 0o077) ||
          (process.getuid && lastDirectory.uid !== process.getuid())) {
        throw new Error("The approved project store directory changed.");
      }
      signal?.throwIfAborted();
      try { linkSync(staged, binding.target); }
      catch (error) {
        if (error.code !== "EEXIST") throw error;
        return false;
      }
      unlinkSync(staged);
      return true;
    });
    if (published) return { state: "initialized", ...receipt };
    const winner = await exactDatabase(binding.target);
    if (!winner) throw new Error("The concurrently published project store could not be confirmed.");
    return readExisting(winner);
  });
}

export function createDatabaseV2ProjectRead({ plan, python } = {}) {
  approvedPlan(plan);
  const database = join(resolve(plan.database.directory), databaseName);
  const projectId = z.string().max(90).regex(/^prj_[a-z0-9_]+$/u);
  return {
    name: "database_v2.read_project",
    description: "Read one project by its exact Database v2 project ID on this Mac.",
    schema: z.strictObject({ projectId }),
    effect: "read",
    approval: "required",
    allowProceed: false,
    backends: ["local"],
    async prepare() {
      const identity = await exactDatabase(database);
      if (!identity) throw new HarnessOperationBlocked("database_v2_not_initialized");
      return { database: digest(database), identity, manifest: plan.manifestDigest };
    },
    async run({ projectId: requested }, { binding, signal, verifyAuthorization }) {
      return withSqliteOperator(plan, python, signal, async ({ query }) => {
        const sameStore = async () => JSON.stringify(await exactDatabase(database)) === JSON.stringify(binding?.identity);
        if (!await sameStore() || await verifyAuthorization?.() !== true || !await sameStore()) {
          throw new HarnessOperationBlocked("database_v2_approval_or_target_changed");
        }
        const result = await query(database, "inspect", "--sql",
          "SELECT project_id, substr(name, 1, 255) AS name, substr(canonical_domain, 1, 253) AS canonical_domain, status FROM projects WHERE project_id = ?",
          "--parameters", JSON.stringify([requested]), "--limit", "1");
        const row = result?.rows?.[0];
        if (result?.has_more || !Array.isArray(result?.rows) || result.rows.length > 1 ||
            row && (row.project_id !== requested || typeof row.name !== "string" ||
              row.canonical_domain !== null && typeof row.canonical_domain !== "string" ||
              !["active", "paused", "archived"].includes(row.status))) {
          throw new HarnessOperationBlocked("database_v2_read_not_confirmed");
        }
        // Never make the project read a retained guest artifact.
        return { project: row ? { id: row.project_id, name: row.name,
          domain: row.canonical_domain, status: row.status } : null };
      });
    },
  };
}
