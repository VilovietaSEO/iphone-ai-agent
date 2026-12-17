import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { once } from "node:events";
import { chmod, mkdir, mkdtemp, readFile, readdir, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { crc32, deflateRawSync } from "node:zlib";
import { loadSkill, skillCatalog, skillFolder, skillPackage, skillTools, useSkillHome } from "../skill-system/skills.mjs";
import { createLocalRuntime } from "./local-runtime.mjs";
import { createSkillInstaller, createSkillSyntaxValidator } from "./skill-install.mjs";

const name = "portable-fixture";
const founder = { actor: { kind: "messages", chatId: 1 }, session: "session-1" };
const skill = (id, prose) => `---\nname: ${id}\ndescription: Check the fixture.\n---\n\n${prose}\n`;
const digest = bytes => createHash("sha256").update(bytes).digest("hex");

function zip(entries) {
  const local = [];
  const central = [];
  let offset = 0;
  for (const [path, data = "", mode = path.endsWith("/") ? 0o40700 : 0o100600] of entries) {
    const file = Buffer.from(path);
    const bytes = Buffer.from(data);
    const compressed = deflateRawSync(bytes);
    const head = Buffer.alloc(30);
    head.writeUInt32LE(0x04034b50);
    head.writeUInt16LE(20, 4);
    head.writeUInt16LE(8, 8);
    head.writeUInt32LE(crc32(bytes), 14);
    head.writeUInt32LE(compressed.length, 18);
    head.writeUInt32LE(bytes.length, 22);
    head.writeUInt16LE(file.length, 26);
    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50);
    entry.writeUInt16LE(0x0314, 4);
    entry.writeUInt16LE(20, 6);
    entry.writeUInt16LE(8, 10);
    entry.writeUInt32LE(crc32(bytes), 16);
    entry.writeUInt32LE(compressed.length, 20);
    entry.writeUInt32LE(bytes.length, 24);
    entry.writeUInt16LE(file.length, 28);
    entry.writeUInt32LE(mode * 0x10000, 38);
    entry.writeUInt32LE(offset, 42);
    central.push(entry, file);
    local.push(head, file, compressed);
    offset += head.length + file.length + compressed.length;
  }
  const directory = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...local, directory, end]);
}

function fixtureEntries(prose = "Current portable fixture") {
  return [
    ["SKILL.md", skill(name, prose)],
    ["references/"],
    ["references/note.md", "A concrete reference."],
    ["templates/check.json", "{}"],
    ["examples/demo.txt", "example"],
    ["assets/pixel.bin", Buffer.from([0, 255])],
    ["scripts/demo.js", "finish({value:input.args[0]});"],
    ["scripts/demo.mts", "const output: string = input.args[0]; finish({value:output});"],
    ["scripts/demo.py", "finish({\"value\":input[\"args\"][0]})"],
    ["skill-harness.json", JSON.stringify({ dependencies: ["references/note.md"], scripts: { "demo.js": { capabilities: ["files.read_text"] } } })],
  ];
}

function archive(entries) {
  const bytes = zip(entries);
  return { kind: "zip", sha256: digest(bytes), bytes };
}

async function useFixture(t, overrides = {}) {
  const root = await realpath(await mkdtemp(join(tmpdir(), "aa-package-fixture-")));
  useSkillHome(root);
  t.after(async () => {
    useSkillHome(null);
    await rm(root, { recursive: true, force: true });
  });
  const installer = createSkillInstaller({ root, authorize: async () => true, verifyAuthorization: async () => true,
    ...overrides });
  return { root, installer };
}

async function install(installer, entries = fixtureEntries(), replace) {
  const prepared = await installer.stage({ name, source: archive(entries), replace }, founder);
  return installer.install({ stageId: prepared.stageId }, founder);
}

test("whole-folder installation and authoring share one active, verified package identity", async t => {
  const { root, installer } = await useFixture(t);
  const installed = await install(installer);
  assert.equal(installed.installed, name);
  const selected = await skillPackage(name);
  assert.equal(selected.revision, installed.revision);
  assert.equal((await skillCatalog()).find(entry => entry.name === name).revision, installed.revision);
  assert.equal(await skillFolder(name), selected.directory);
  assert.ok(selected.directory.startsWith(join(root, name) + "/"));
  assert.equal((await loadSkill.run({ skill: name })).revision, installed.revision);
  assert.equal((await loadSkill.run({ skill: name, resource: "references/note.md", revision: installed.revision })).guidance, "A concrete reference.");
  assert.equal((await loadSkill.run({ skill: name, resource: "examples/demo.txt" })).guidance, "example");
  assert.deepEqual(await readFile(join(selected.directory, "assets/pixel.bin")), Buffer.from([0, 255]));
  assert.ok((await loadSkill.run({ skill: name, resource: "../SKILL.md" })).error);
  const [save, remove] = skillTools();
  assert.match((await save.run({ name, description: "Edit the fixture", instructions: "Replacement" })).error, /package installer/);
  assert.match((await remove.run({ name })).error, /package installer/);
  const resource = join(selected.directory, "references/note.md");
  await chmod(resource, 0o600);
  await writeFile(resource, "A forged reference.");
  assert.match((await loadSkill.run({ skill: name, resource: "references/note.md" })).error, /unavailable/);
});

test("a same-name grouped author edit stays in its discovered folder and keeps references", async t => {
  const { root } = await useFixture(t);
  const group = join(root, "my-group", name);
  await mkdir(join(group, "references"), { recursive: true });
  await writeFile(join(group, "SKILL.md"), skill(name, "Write the first draft."));
  await writeFile(join(group, "references", "note.md"), "Keep this background.");
  const [save] = skillTools();
  assert.equal((await save.run({ name, description: "Change the existing draft", instructions: "Write the second draft." })).replaced, true);
  assert.equal(await skillFolder(name), group);
  assert.match((await loadSkill.run({ skill: name })).guidance, /second draft/);
  assert.match((await loadSkill.run({ skill: name, resource: "references/note.md" })).guidance, /Keep this/);
});

for (const operation of ["save", "remove"]) {
  test(`an accepted owner ${operation} during live approval invalidates the outgoing install revision`, async t => {
    let approvalEdit;
    const { installer, root } = await useFixture(t, {
      verifyAuthorization: async binding => {
        if (binding.operation === "skill.install") await approvalEdit?.();
        return true;
      },
    });
    const [save, remove] = skillTools();
    const authored = { name, description: "A legacy owner skill", instructions: "First authored revision." };
    assert.equal((await save.run(authored)).saved, name);
    await mkdir(join(root, name, "references"), { recursive: true });
    await writeFile(join(root, name, "references", "original.md"), "Original supplemental context.");
    const { revision } = await installer.preview({ name }, founder);
    const incoming = { name, source: archive(fixtureEntries("Incoming package revision.")), replace: { revision } };
    const pending = await installer.stage(incoming, founder);
    approvalEdit = async () => {
      if (operation === "save") {
        const result = await save.run({ ...authored, instructions: "Accepted author edit." });
        assert.equal(result.replaced, true);
      } else assert.deepEqual(await remove.run({ name }), { removed: name });
    };
    await assert.rejects(installer.install({ stageId: pending.stageId }, founder), /skill or destination changed/i);
    if (operation === "save") {
      assert.match((await loadSkill.run({ skill: name })).guidance, /Accepted author edit/);
      assert.equal((await loadSkill.run({ skill: name, resource: "references/original.md" })).guidance,
        "Original supplemental context.");
      assert.equal((await skillPackage(name)).revision, undefined);
    } else {
      assert.ok((await loadSkill.run({ skill: name })).error);
      assert.equal((await installer.preview({ name }, founder)).revision, null);
    }
  });
}

test("archive intake fails closed for incorrect pins, metadata, links, limits and ambiguous entries", async t => {
  const { root, installer } = await useFixture(t);
  const source = archive(fixtureEntries());
  await assert.rejects(installer.stage({ name, source: { ...source, sha256: "0".repeat(64) } }, founder), /validation/);
  const entries = fixtureEntries();
  for (const additional of [
    ["../escaped.md", "wrong"], ["references/NOTE.md", "casefold"], ["references/note.md", "duplicate"],
    ["references/../escaped.md", "traversal"], ["references/link.md", "../SKILL.md", 0o120777],
    ["credentials/token.txt", "placeholder"], [".env", "placeholder"], ["assets/large.bin", Buffer.alloc(9 * 1024 * 1024)],
  ]) {
    await assert.rejects(installer.stage({ name, source: archive([...entries, additional]) }, founder), /validation/);
  }
  const rulesWithout = fixtureEntries().filter(([path]) => path !== "skill-harness.json");
  for (const dependencies of [["../escaped.md"], ["references/missing.md"]]) {
    const faulty = [...rulesWithout, ["skill-harness.json", JSON.stringify({ dependencies })]];
    await assert.rejects(installer.stage({ name, source: archive(faulty) }, founder), /validation/);
  }
  await assert.rejects(installer.stage({ name, source: archive([["SKILL.md", skill("wrong", "An invalid entry")]]) }, founder), /validation/);
  assert.deepEqual(await readdir(root), []);
});

test("a GitHub export is requested only for the approved exact commit and subfolder", async t => {
  const requests = [];
  const fetches = [];
  const repository = "fixture-owner/portable-catalog";
  const commit = "b".repeat(40);
  const { installer } = await useFixture(t, {
    authorize: async binding => { requests.push(binding); return true; },
    fetchGitArchive: async request => {
      fetches.push(request);
      return zip([["fixture-catalog/.gitignore", "out/"],
        ...fixtureEntries().map(([path, ...rest]) => [`fixture-catalog/my-skill/${path}`, ...rest]),
      ]);
    },
  });
  const source = { kind: "github", repository, commit, subfolder: "my-skill" };
  await assert.rejects(installer.stage({ name, source: { ...source, commit: "main" } }, founder));
  assert.equal(fetches.length, 0);
  const prepared = await installer.stage({ name, source }, founder);
  assert.deepEqual(fetches, [{ repository, commit, signal: undefined }]);
  assert.equal(requests[0].operation, "skill.fetch");
  assert.equal(requests[0].destination, "api.github.com");
  assert.equal(requests[0].source.commit, commit);
  await assert.rejects(installer.install({ stageId: prepared.stageId }, { ...founder, actor: { kind: "messages", chatId: 8 } }), /approval/);
  await assert.rejects(installer.install({ stageId: prepared.stageId }, { ...founder, session: "another-session" }), /approval/);
  const installed = await installer.install({ stageId: prepared.stageId }, founder);
  assert.equal(requests[1].source.commit, commit);
  assert.equal(requests[1].source.archiveDigest, (await skillPackage(name)).source.archiveDigest);
  assert.equal(installed.revision, prepared.revision);
  await assert.rejects(installer.install({ stageId: prepared.stageId }, founder), /approval/);
});

test("GitHub staging rechecks the same frozen permission and cancellation before dispatch", async t => {
  const observations = [];
  let permit = false;
  let cancel;
  let fetches = 0;
  const { root, installer } = await useFixture(t, {
    authorize: async binding => {
      observations.push(binding);
      return true;
    },
    verifyAuthorization: async binding => {
      assert.equal(binding, observations.at(-1));
      assert.ok(Object.isFrozen(binding) && Object.isFrozen(binding.source) && Object.isFrozen(binding.actor));
      cancel?.();
      return permit;
    },
    fetchGitArchive: async () => {
      fetches++;
      return zip(fixtureEntries().map(([path, ...rest]) => [`repository/${path}`, ...rest]));
    },
  });
  const github = { kind: "github", repository: "fixture-owner/portable-catalog", commit: "b".repeat(40) };
  const request = { name, source: github };
  await assert.rejects(installer.stage(request, founder), /approval/);
  permit = true;
  const controller = new AbortController();
  cancel = () => controller.abort();
  await assert.rejects(installer.stage(request, { ...founder, signal: controller.signal }), /approval/);
  assert.equal(fetches, 0);
  assert.deepEqual(await readdir(root), []);
});

test("replacement binds the active revision and revocation prevents pointer publication", async t => {
  let approve = true;
  let permit = true;
  let changeDuringApproval;
  const { installer } = await useFixture(t, {
    authorize: async binding => {
      if (binding.operation === "skill.install") await changeDuringApproval?.();
      return approve;
    },
    verifyAuthorization: async () => permit,
  });
  const original = await install(installer);
  const updated = fixtureEntries("Second portable fixture");
  await assert.rejects(installer.stage({ name, source: archive(updated) }, founder), /changed/);
  const prepare = () => installer.stage({ name, source: archive(updated), replace: { revision: original.revision } }, founder);
  approve = false;
  const held = await prepare();
  await assert.rejects(installer.install({ stageId: held.stageId }, founder), /approval/);
  approve = true;
  permit = false;
  await assert.rejects(installer.install({ stageId: held.stageId }, founder), /approval/);
  assert.equal((await skillPackage(name)).revision, original.revision);
  permit = true;
  const stale = await prepare();
  const filepath = join(await skillFolder(name), "references/note.md");
  changeDuringApproval = async () => {
    await chmod(filepath, 0o600);
    await writeFile(filepath, "Edited during approval");
  };
  await assert.rejects(installer.install({ stageId: stale.stageId }, founder), /changed/);
  changeDuringApproval = undefined;
  await writeFile(filepath, "A concrete reference.");
  const replacement = await install(installer, updated, { revision: original.revision });
  assert.notEqual(replacement.revision, original.revision);
  assert.match((await loadSkill.run({ skill: name, revision: original.revision, resource: "references/note.md" })).error, /changed/);
  assert.match((await loadSkill.run({ skill: name, revision: replacement.revision })).guidance, /Second portable fixture/);
});

for (const sameRevision of [true, false]) {
  test(sameRevision ? "a revoked publisher cannot remove the identical winning revision" :
    "different publishers cannot overwrite an intervening approved revision", async t => {
    const { root, installer } = await useFixture(t);
    const original = await install(installer);
    const paused = Promise.withResolvers();
    const settle = Promise.withResolvers();
    const competing = createSkillInstaller({ root, authorize: async () => true,
      verifyAuthorization: async () => { paused.resolve(); return settle.promise; } });
    const first = fixtureEntries("Winning package");
    const second = sameRevision ? first : fixtureEntries("Stale competing package");
    const replace = { revision: original.revision };
    const competingStage = await competing.stage({ name, source: archive(second), replace }, founder);
    const stage = await installer.stage({ name, source: archive(first), replace }, founder);
    const pending = competing.install({ stageId: competingStage.stageId }, founder);
    const rejected = assert.rejects(pending, sameRevision ? /approval/ : /changed/);
    await paused.promise;
    let loaded;
    try {
      const installed = await installer.install({ stageId: stage.stageId }, founder);
      loaded = await loadSkill.run({ skill: name });
      assert.equal(loaded.revision, installed.revision);
      assert.match(loaded.guidance, /Winning package/);
    } finally { settle.resolve(!sameRevision); }
    await rejected;
    assert.deepEqual(await loadSkill.run({ skill: name }), loaded);
    assert.equal((await loadSkill.run({ skill: name, resource: "references/note.md" })).guidance, "A concrete reference.");
    const leftovers = (await readdir(root)).filter(path => path.startsWith(".package-stage-"));
    assert.deepEqual(leftovers, []);
  });
}

test("publication checks a separate process's writer guard and recovers after its exit", async t => {
  const { root, installer } = await useFixture(t);
  const original = await install(installer);
  const [save, remove] = skillTools();
  const legacy = { name: "legacy-sibling", description: "A concurrent owner entry", instructions: "Keep the original entry." };
  assert.equal((await save.run(legacy)).saved, legacy.name);
  const replacement = { name, source: archive(fixtureEntries("After a writer exits")), replace: { revision: original.revision } };
  const path = join(root, ".package-publication.sqlite3");
  const entrypoint = `import { DatabaseSync } from "node:sqlite";
    const database = new DatabaseSync(process.argv[1]);
    database.exec("BEGIN IMMEDIATE");
    console.log("ready");
    setInterval(() => {}, 60_000);`;
  const child = spawn(process.execPath, ["--input-type=module", "-e", entrypoint, path], { stdio: ["ignore", "pipe", "pipe"] });
  const exited = once(child, "exit");
  t.after(() => { child.kill(); });
  const data = once(child.stdout, "data").then(([chunk]) => chunk.toString().trim());
  assert.equal(await Promise.race([data, exited.then(() => "exited")]), "ready");
  try {
    const busy = await installer.stage(replacement, founder);
    await assert.rejects(installer.install({ stageId: busy.stageId }, founder), /another skill change is publishing/i);
    assert.match((await save.run({ ...legacy, instructions: "A refused concurrent edit." })).error, /another skill change is publishing/i);
    assert.match((await remove.run({ name: legacy.name })).error, /another skill change is publishing/i);
    assert.equal((await skillPackage(name)).revision, original.revision);
    assert.match((await loadSkill.run({ skill: legacy.name })).guidance, /Keep the original entry/);
  } finally {
    child.kill("SIGKILL");
    await exited;
  }
  const ready = await installer.stage(replacement, founder);
  assert.equal((await installer.install({ stageId: ready.stageId }, founder)).revision, ready.revision);
  assert.match((await loadSkill.run({ skill: name })).guidance, /After a writer exits/);
});

test("a matching inactive revision left before a crash can be completed without touching the prior pointer", async t => {
  const { installer, root } = await useFixture(t);
  const original = await install(installer);
  const incoming = fixtureEntries("Recovered matching version");
  const ready = await installer.stage({ name, source: archive(incoming), replace: { revision: original.revision } }, founder);
  const destination = join(root, name, ".revisions", ready.revision);
  for (const [path, bytes] of incoming) {
    const folder = path.endsWith("/") ? path : path.split("/").slice(0, -1).join("/");
    await mkdir(join(destination, folder), { recursive: true, mode: 0o700 });
    if (!path.endsWith("/")) await writeFile(join(destination, path), bytes, { mode: 0o400 });
  }
  assert.equal((await skillPackage(name)).revision, original.revision);
  assert.equal((await installer.install({ stageId: ready.stageId }, founder)).revision, ready.revision);
  assert.match((await loadSkill.run({ skill: name })).guidance, /Recovered matching version/);
});

test("an explicitly configured bundled collision needs the exact bundled revision", async t => {
  const bundle = await skillFolder("data-viz");
  const walk = async (dir, prefix = "") => {
    const members = [];
    for (const item of await readdir(dir, { withFileTypes: true })) {
      const relative = prefix + item.name;
      if (item.isDirectory()) members.push(...await walk(join(dir, item.name), relative + "/"));
      else {
        const bytes = await readFile(join(dir, item.name));
        members.push([relative, bytes.length, digest(bytes)]);
      }
    }
    return members;
  };
  const manifest = (await walk(bundle)).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0);
  const expected = digest(JSON.stringify(manifest));
  const { installer, root } = await useFixture(t, { allowBundledOverride: ["data-viz"] });
  const copy = archive([["SKILL.md", skill("data-viz", "Use this deliberately selected owner copy.")]]);
  assert.deepEqual(await installer.preview({ name: "data-viz" }, founder),
    { name: "data-viz", revision: expected, bundled: true, canReplace: true });
  await assert.rejects(installer.stage({ name: "data-viz", source: copy }, founder), /changed/);
  const forbidden = createSkillInstaller({ root, authorize: async () => true, verifyAuthorization: async () => true });
  const replace = { revision: expected, bundled: true };
  await assert.rejects(forbidden.stage({ name: "data-viz", source: copy, replace }, founder), /changed/);
  const approved = await installer.stage({ name: "data-viz", source: copy, replace }, founder);
  await installer.install({ stageId: approved.stageId }, founder);
  assert.equal((await skillCatalog()).filter(item => item.name === "data-viz").length, 1);
  assert.match((await loadSkill.run({ skill: "data-viz" })).guidance, /selected owner copy/);
});

test("script use checks package revision, capability scope, exact consent and validator provenance", async t => {
  const approved = [];
  let syntaxStage = "local";
  let allowed = true;
  let mutate;
  const { installer } = await useFixture(t, {
    authorize: async binding => { approved.push(binding); return true; },
    verifyAuthorization: async () => allowed,
    checkSyntax: async ({ source }) => {
      assert.match(source, /finish/);
      await mutate?.();
      return { valid: true, backend: syntaxStage };
    },
  });
  const installed = await install(installer);
  const spec = { skill: name, revision: installed.revision, script: "demo.js", args: ["value"] };
  const environment = { ...founder, language: "javascript", backend: "local", scope: ["files.read_text"] };
  await assert.rejects(installer.resolveScript(spec, { ...environment, scope: ["files.write_text"] }), /approval/);
  await assert.rejects(installer.resolveScript(spec, environment), /syntax/);
  syntaxStage = "remote";
  allowed = false;
  await assert.rejects(installer.resolveScript(spec, environment), /approval/);
  allowed = true;
  const resolved = await installer.resolveScript(spec, environment);
  assert.deepEqual(resolved.input, { args: ["value"] });
  assert.deepEqual(resolved.syntax, { backend: "remote" });
  assert.deepEqual(resolved.capabilities, ["files.read_text"]);
  const binding = approved.at(-1);
  assert.equal(binding.revision, installed.revision);
  assert.equal(binding.argsDigest, digest(JSON.stringify(["value"])));
  assert.equal(binding.sourceDigest, digest(resolved.source));
  assert.equal(binding.session, founder.session);
  const path = join(await skillFolder(name), "scripts/demo.js");
  mutate = async () => {
    await chmod(path, 0o600);
    await writeFile(path, "finish(99);");
  };
  await assert.rejects(installer.resolveScript(spec, environment), /changed/);
});

test("qualified OS sandbox parses without executing, then runs approved JS, TS and Python", { skip: process.platform !== "darwin" }, async t => {
  const runtime = createLocalRuntime();
  const checkSyntax = createSkillSyntaxValidator({ runtime, backend: "local" });
  const { installer } = await useFixture(t, { checkSyntax, syntaxBackend: "local" });
  const installed = await install(installer);
  const validThrow = await checkSyntax({ source: "throw new Error('not executed by syntax validation');", language: "javascript" });
  assert.equal(validThrow.valid, true);
  assert.equal(validThrow.backend, "local");
  assert.match(validThrow.runId, /^[a-f0-9-]+$/);
  assert.equal((await checkSyntax({ source: 'import unused from "file:///never-loaded.mjs";', language: "javascript" })).valid, true);
  assert.equal((await checkSyntax({ source: 'import unused from "file:///never-loaded.mjs"; let k=1; let k=2;', language: "javascript" })).valid, false);
  assert.equal((await checkSyntax({ source: "const bad = ;", language: "javascript" })).valid, false);
  assert.equal((await checkSyntax({ source: "def bad:", language: "python" })).valid, false);
  for (const [script, language] of [["demo.js", "javascript"], ["demo.mts", "typescript"], ["demo.py", "python"]]) {
    const { source, input } = await installer.resolveScript({ skill: name, revision: installed.revision, script, args: ["sandbox"] },
      { ...founder, language, backend: "local" });
    const result = await runtime.run({ runId: randomUUID(), language, source, input, tools: [] });
    assert.deepEqual(result, { value: "sandbox" });
  }
});
