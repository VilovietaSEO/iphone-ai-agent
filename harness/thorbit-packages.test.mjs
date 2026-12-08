import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { chmod, mkdir, mkdtemp, readFile, readdir, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { promisify } from "node:util";
import { loadSkill, skillPackage, useSkillHome } from "../skill-system/skills.mjs";
import { createHarnessBroker } from "./broker.mjs";
import { createHarnessRunStore } from "./run-store.mjs";
import { createSkillInstaller } from "./skill-install.mjs";
import {
  createDatabaseV2ProjectRead, initializeDatabaseV2, inspectThorbitPackages, installThorbitPackages, thorbitPackagePlan,
} from "./thorbit-packages.mjs";

const exec = promisify(execFile);
const python = "/usr/bin/python3";
const canUsePython = existsSync(python);
const hash = bytes => createHash("sha256").update(bytes).digest("hex");
const names = ["thorbit", "database-v2", "local-onpage-v2", "semantic-html", "advanced-seo-audit-v2", "internal-linking-v2", "interactive-elements"];
const migrations = [
  "001_store.sql", "002_domain_projections.sql", "003_fal_budget.sql",
  "004_site_materials.sql", "005_email_campaigns.sql", "006_seo_campaigns.sql",
  "007_design_results.sql", "008_thorbit_core.sql",
];
const context = { actor: { kind: "messages", chatId: 7 }, session: "thorbit-fixture" };
const createProjects = "CREATE TABLE projects(project_id TEXT PRIMARY KEY, name TEXT, canonical_domain TEXT, status TEXT) STRICT;";
const operator = `
import argparse, hashlib, json, sqlite3
from pathlib import Path
from runtime_sqlite import fixture_marker
a = argparse.ArgumentParser()
a.add_argument("--db", required=True)
a.add_argument("command")
a.add_argument("--version", type=int)
a.add_argument("--file")
a.add_argument("--sql")
a.add_argument("--parameters", default="[]")
a.add_argument("--limit", type=int, default=100)
args = a.parse_args()
path = Path(args.db)
current = args.command == "migrate"
c = sqlite3.connect(path.as_uri() + ("?mode=rw" if current else "?mode=ro"), uri=True)
c.row_factory = sqlite3.Row
c.execute("PRAGMA foreign_keys=ON")
if current:
    file = Path(args.file).read_bytes()
    if args.version == 1:
        c.execute("CREATE TABLE schema_migrations(version INT PRIMARY KEY, migration_sha256 TEXT) STRICT")
    c.executescript(file.decode())
    c.execute("PRAGMA application_id=1129338418")
    sha = hashlib.sha256(file).hexdigest()
    c.execute("INSERT INTO schema_migrations VALUES(?, ?)", (args.version, sha))
    result = {"version":args.version,"sha256":sha,"state":"applied"}
elif args.command == "doctor":
    result = {"application_id": c.execute("PRAGMA application_id").fetchone()[0],
        "integrity":c.execute("PRAGMA integrity_check").fetchone()[0],
        "foreign_keys":c.execute("PRAGMA foreign_keys").fetchone()[0],
        "journal_mode":c.execute("PRAGMA journal_mode").fetchone()[0],
        "sqlite_version":sqlite3.sqlite_version,
        "foreign_key_errors":c.execute("PRAGMA foreign_key_check").fetchall()}
else:
    rows = [dict(row) for row in c.execute(args.sql, json.loads(args.parameters)).fetchmany(args.limit + 1)]
    result = {"rows":rows[:args.limit], "has_more":len(rows)>args.limit}
c.commit()
print(json.dumps(result))
`;
const runtime = "fixture_marker = True\n";
const archiveProgram = `
import base64, json, os, sys, zipfile
os.umask(0o077)
with zipfile.ZipFile(sys.argv[1], "w", zipfile.ZIP_DEFLATED) as archive:
    for path, content in json.loads(sys.argv[2]):
        entry = zipfile.ZipInfo(path)
        entry.create_system = 3
        entry.external_attr = 0o100600 << 16
        archive.writestr(entry, base64.b64decode(content), zipfile.ZIP_DEFLATED)
`;

async function fixture(t) {
  const base = await realpath(await mkdtemp(join(tmpdir(), "agent-thorbit-package-")));
  const root = join(base, "skills");
  const sqlite = join(base, "sqlite-operation");
  const data = join(base, "database-v2");
  const manifest = join(base, "manifest.json");
  const notes = join(base, "assistant-memory.sqlite3");
  await mkdir(root, { mode: 0o700 });
  await mkdir(join(sqlite, "bin"), { recursive: true, mode: 0o700 });
  await mkdir(data, { mode: 0o700 });
  await writeFile(notes, "Assistant notes fixture must stay untouched.", { mode: 0o600 });
  await writeFile(join(sqlite, "bin", "sqlite_cli.py"), operator, { mode: 0o600 });
  await writeFile(join(sqlite, "bin", "runtime_sqlite.py"), runtime, { mode: 0o600 });
  useSkillHome(root);
  t.after(async () => {
    useSkillHome(null);
    await rm(base, { recursive: true, force: true });
  });
  const options = { root, allowBundledOverride: ["thorbit"],
    authorize: async () => true, verifyAuthorization: async () => true };
  const installer = createSkillInstaller(options);
  const migrationBytes = migrations.map((file, index) => index ? `CREATE TABLE table_${index}(id INTEGER PRIMARY KEY) STRICT;` : createProjects);
  const packages = [];
  for (const name of names) {
    const files = [
      ["SKILL.md", Buffer.from(`---\nname: ${name}\ndescription: Pinned skill integration fixture.\n---\n\nVerify the approved revision.\n`)],
      ["references/check.md", Buffer.from("A verified reference.")],
    ];
    if (name === "database-v2") {
      migrations.forEach((file, index) => files.push([`bin/${file}`, Buffer.from(migrationBytes[index])]));
    }
    const ordered = files.toSorted(([a], [b]) => a < b ? -1 : a > b ? 1 : 0);
    const revision = hash(JSON.stringify(ordered.map(([file, bytes]) => [file, bytes.length, hash(bytes)])));
    const file = join(base, `${name}.zip`);
    await exec(python, ["-c", archiveProgram, file, JSON.stringify(files.map(([key, bytes]) => [key, bytes.toString("base64")]))]);
    const current = await installer.preview({ name }, context);
    packages.push({ name, revision, resource: "references/check.md",
      ...(current.revision && { replaces: { revision: current.revision, bundled: current.bundled } }),
      source: { kind: "zip", file, sha256: hash(await readFile(file)) },
    });
  }
  const recipe = { version: 1, packages, sqliteOperation: { directory: sqlite, cli: hash(operator), runtime: hash(runtime) },
    database: { directory: data, migrations: migrationBytes.map(hash) } };
  async function save(value) {
    await writeFile(manifest, JSON.stringify(value), { mode: 0o600 });
    return thorbitPackagePlan({ manifestPath: manifest });
  }
  const plan = await save(recipe);
  const initialize = overrides => initializeDatabaseV2({
    plan, python, authorize: async () => true, verifyAuthorization: async () => true, ...overrides,
  });
  return { base, root, data, sqlite, notes, manifest, options, installer, plan, recipe, save, initialize };
}

test("installs seven exact private revisions and retains Data Viz across repeated installs", { skip: !canUsePython }, async t => {
  const home = await fixture(t);
  const dataViz = await skillPackage("data-viz");
  const installed = await installThorbitPackages({ plan: home.plan, installer: home.installer, context });
  assert.deepEqual(installed.map(result => result.name), names);
  assert.ok(installed.every(result => result.state === "installed"));
  assert.deepEqual(await skillPackage("data-viz"), dataViz);
  const readable = await inspectThorbitPackages({ plan: home.plan });
  assert.ok(readable.every(item => item.state === "readable" && item.dependencies.length));
  const proof = await inspectThorbitPackages({
    plan: home.plan,
    async probe({ name, revision, dependencies }) {
      return { revision, passed: name === "database-v2", dependencies };
    },
  });
  assert.deepEqual(proof.filter(item => item.state === "verified").map(item => item.name), ["database-v2"]);
  assert.equal((await loadSkill.run({ skill: "semantic-html", revision: installed[3].revision, resource: "references/check.md" })).guidance,
    "A verified reference.");
  const second = await installThorbitPackages({ plan: home.plan, installer: home.installer, context });
  assert.ok(second.every(result => result.state === "kept"));
});

test("rejects a duplicate, exposed manifest, and changed source before installation", { skip: !canUsePython }, async t => {
  const home = await fixture(t);
  await assert.rejects(home.save({ ...home.recipe, packages: [home.recipe.packages[0], ...home.recipe.packages.slice(0, 6)] }), /one pin/);
  await assert.rejects(thorbitPackagePlan({ manifestPath: home.manifest, catalog: async () => [] }), /one pin/);
  await home.save(home.recipe);
  await assert.rejects(thorbitPackagePlan({ manifestPath: home.manifest, catalog: async () => [] }), /Data Viz/);
  await chmod(home.manifest, 0o644);
  await assert.rejects(thorbitPackagePlan({ manifestPath: home.manifest }), /owner-controlled/);
  await writeFile(home.recipe.packages[0].source.file, "Changed after approval.");
  await assert.rejects(installThorbitPackages({ plan: home.plan, installer: home.installer, context }), /exact file changed/u);
  assert.equal((await home.installer.preview({ name: "thorbit" }, context)).bundled, true);
});

test("initializes and verifies eight ordered migrations in a distinct owner store and never rewrites existing notes", { skip: !canUsePython }, async t => {
  const home = await fixture(t);
  await installThorbitPackages({ plan: home.plan, installer: home.installer, context });
  const concurrent = await Promise.all([home.initialize(), home.initialize()]);
  assert.deepEqual(concurrent.map(result => result.state).sort(), ["initialized", "ready"]);
  const receipt = concurrent.find(result => result.state === "initialized");
  assert.equal(receipt.state, "initialized");
  assert.equal(receipt.applicationId, 1129338418);
  assert.equal(receipt.integrity, "ok");
  assert.deepEqual(receipt.migrations.map(row => row.sha256), home.recipe.database.migrations);
  assert.deepEqual(receipt.migrations.map(row => row.version), [1, 2, 3, 4, 5, 6, 7, 8]);
  assert.equal(await readFile(home.notes, "utf8"), "Assistant notes fixture must stay untouched.");
  assert.deepEqual(await readdir(home.data), ["project-data.sqlite3"]);
  const current = await home.initialize({ authorize: async () => assert.fail("No migration or new approval for a current store.") });
  assert.deepEqual(current, { ...receipt, state: "ready" });
  const target = join(home.data, "project-data.sqlite3");
  const database = new DatabaseSync(target);
  database.prepare("INSERT INTO projects VALUES (?, ?, ?, ?)").run("prj_fixture", "Fixture project", "fixture.invalid", "active");
  database.prepare("INSERT INTO projects VALUES (?, ?, ?, ?)").run("prj_long", "a".repeat(80_000), null, "active");
  database.close();
  const operation = createDatabaseV2ProjectRead({ plan: home.plan, python });
  const binding = await operation.prepare();
  assert.deepEqual(await operation.run({ projectId: "prj_fixture" }, { binding, verifyAuthorization: async () => true }),
    { project: { id: "prj_fixture", name: "Fixture project", domain: "fixture.invalid", status: "active" } });
  assert.deepEqual(await operation.run({ projectId: "prj_unknown" }, { binding, verifyAuthorization: async () => true }), { project: null });
  const bounded = await operation.run({ projectId: "prj_long" }, { binding, verifyAuthorization: async () => true });
  assert.equal(bounded.project.name, "a".repeat(255));
  await assert.rejects(operation.run({ projectId: "prj_fixture" }, { binding, verifyAuthorization: async () => false }), /approval_or_target_changed/);
  assert.equal(operation.schema.safeParse({ projectId: "../foreign.sqlite3" }).success, false);
  assert.deepEqual(operation.backends, ["local"]);
  const runDirectory = join(home.base, "harness-runs");
  await mkdir(runDirectory, { mode: 0o700 });
  const store = createHarnessRunStore({ dataDir: runDirectory });
  try {
    const actor = context.actor;
    const request = { language: "javascript", code: "finish(null)" };
    const local = store.createRun({ actor, request, backend: "local" });
    const remote = store.createRun({ actor, request, backend: "remote" });
    const broker = createHarnessBroker({
      store, operations: [operation], authorize: async () => "owner-approved", verifyAuthorization: async () => true,
    });
    const localHost = broker.forRun({ runId: local.runId, actor, backend: "local" });
    const remoteHost = broker.forRun({ runId: remote.runId, actor, backend: "remote" });
    assert.deepEqual(remoteHost.tools, []);
    const frame = { kind: "operation", sequence: 1, name: operation.name, args: { projectId: "prj_fixture" } };
    assert.equal((await remoteHost.onOperation(frame)).ok, false);
    assert.equal((await localHost.onOperation(frame)).value.project.id, "prj_fixture");
    assert.equal(store.readAudit({ runId: local.runId, actor }).at(-1).outcome, "confirmed");
  } finally {
    store.close();
  }
});

test("an owner package update during final confirmation leaves the database unpublished", { skip: !canUsePython }, async t => {
  const home = await fixture(t);
  await installThorbitPackages({ plan: home.plan, installer: home.installer, context });
  const original = await home.installer.preview({ name: "database-v2" }, context);
  const archive = join(home.base, "database-v2-update.zip");
  const updatedEntry = "---\nname: database-v2\ndescription: Updated Database v2 fixture.\n---\n\nRead the current project store.\n";
  const entries = [["SKILL.md", Buffer.from(updatedEntry).toString("base64")]];
  await exec(python, ["-c", archiveProgram, archive, JSON.stringify(entries)]);
  const bytes = await readFile(archive);
  const update = await home.installer.stage({
    name: "database-v2", source: { kind: "zip", bytes, sha256: hash(bytes) },
    replace: { revision: original.revision, bundled: original.bundled },
  }, context);
  await assert.rejects(home.initialize({
    async verifyAuthorization() {
      const installed = await home.installer.install({ stageId: update.stageId }, context);
      assert.equal(installed.revision, update.revision);
      return true;
    },
  }), /active Database v2 package changed/);
  assert.equal((await skillPackage("database-v2")).revision, update.revision);
  assert.deepEqual(await readdir(home.data), []);
});

test("blocks revocation and refuses a foreign or incomplete store without overwriting it", { skip: !canUsePython }, async t => {
  const home = await fixture(t);
  await installThorbitPackages({ plan: home.plan, installer: home.installer, context });
  const target = join(home.data, "project-data.sqlite3");
  await assert.rejects(home.initialize({ verifyAuthorization: async () => false }), /approval expired/);
  assert.deepEqual(await readdir(home.data), []);
  await writeFile(target, "", { mode: 0o600 });
  const database = new DatabaseSync(target);
  database.exec("CREATE TABLE unrelated_note(value TEXT); INSERT INTO unrelated_note VALUES ('Fixture note');");
  database.close();
  const original = await readFile(target);
  await assert.rejects(home.initialize({ authorize: async () => assert.fail("Do not offer to replace an unrelated file.") }), /healthy Database v2/);
  assert.deepEqual(await readFile(target), original);
  const eligible = new DatabaseSync(target);
  eligible.exec("PRAGMA application_id=1129338418; CREATE TABLE schema_migrations(version INT PRIMARY KEY, migration_sha256 TEXT);");
  eligible.prepare("INSERT INTO schema_migrations VALUES(?, ?)").run(1, home.recipe.database.migrations[0]);
  eligible.close();
  const incomplete = await readFile(target);
  await assert.rejects(home.initialize(), /upgrade and recovery workflow/);
  assert.deepEqual(await readFile(target), incomplete);
});
