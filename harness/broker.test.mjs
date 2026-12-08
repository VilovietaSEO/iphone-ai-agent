import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { execFileSync } from "node:child_process";
import { existsSync, linkSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { z } from "zod";
import { createConnectedHarnessOperations, createHarnessBroker, HarnessOperationBlocked } from "./broker.mjs";
import { createHarnessRunStore } from "./run-store.mjs";
import { createGitOperations, createHttpOperations, createPublicBrowserOperations, createWorkspaceOperations } from "./workspace-operations.mjs";

const actor = { kind: "messages", chatId: 12345 };
const otherActor = { kind: "messages", chatId: 54321 };
const approve = () => "owner-approved";
const frame = (sequence, name, args) => ({ kind: "operation", sequence, name, args });
const exampleUrl = "https://www.iana.org/domains/reserved";

function fixture(t, { backend = "local" } = {}) {
  const root = mkdtempSync(join(realpathSync(tmpdir()), "harness-broker-"));
  const dir = name => mkdirSync(join(root, name)) ?? join(root, name);
  const store = createHarnessRunStore({ dataDir: dir("run") });
  const { runId } = store.createRun({ actor, request: { language: "javascript", code: "1" }, backend });
  t.after(() => {
    store.close();
    rmSync(root, { recursive: true, force: true });
  });
  const forRun = options => createHarnessBroker({ store, ...options }).forRun({ runId, actor, backend, session: "session-fixture" });
  const events = () => store.readAudit({ runId, actor }).map(event => [event.sequence, event.approval, event.outcome]);
  return { root, dir, store, runId, forRun, events };
}

test("strict broker denies undisclosed operations and malformed inputs with audited receipts", async t => {
  const f = fixture(t);
  let dispatched = 0;
  const operations = [{ name: "fixture.read", schema: z.strictObject({ id: z.number() }), effect: "read", approval: "none",
    run: () => ++dispatched }];
  const broker = createHarnessBroker({ store: f.store, operations });
  assert.throws(() => broker.forRun({ runId: f.runId, actor: otherActor, backend: "local" }));
  assert.throws(() => broker.forRun({ runId: f.runId, actor, backend: "remote" }));
  const host = broker.forRun({ runId: f.runId, actor, backend: "local" });
  assert.deepEqual(host.tools.map(tool => tool.name), ["fixture.read"]);
  assert.deepEqual(broker.describe(name => name === "fixture.read"), ["fixture.read({id: number})"]);
  assert.equal((await host.onOperation(frame(1, "shell.run", { arbitrary: "fixture" }))).ok, false);
  const malformed = await host.onOperation(frame(2, "fixture.read", { id: 1, extra: 2 }));
  assert.equal(malformed.ok, false);
  assert.match(malformed.error, /\(invalid_arguments\)$/u);
  assert.equal((await host.onOperation(frame(3, "fixture.read", { id: 1 }))).value, 1);
  assert.equal(dispatched, 1);
  assert.deepEqual(f.events(), [
    [1, "pending", "pending"], [1, "denied", "blocked"], [2, "pending", "pending"], [2, "denied", "blocked"],
    [3, "pending", "pending"], [3, "not-required", "claimed"], [3, "not-required", "confirmed"],
  ]);
});

test("approval holds the exact operation and settled receipts never redispatch it", async t => {
  const f = fixture(t);
  let release;
  const answer = new Promise(resolve => { release = resolve; });
  let requestApproval;
  const requested = new Promise(resolve => { requestApproval = resolve; });
  let dispatches = 0;
  const operations = [{ name: "fixture.write", schema: z.strictObject({ amount: z.number() }), effect: "write", retainResult: true,
    prepare: () => ({ target: "fixture" }), run: (args, { approval }) => {
      assert.equal(approval, "owner-approved");
      dispatches++;
      return args.amount;
    } }];
  const original = frame(1, "fixture.write", { amount: 1 });
  const pending = f.forRun({ operations, authorize: async request => {
    requestApproval(request);
    return answer;
  } });
  const running = pending.onOperation(original);
  const { ref, args, actor: owner, session, binding } = await requested;
  assert.deepEqual(args, { amount: 1 });
  assert.deepEqual(owner, actor);
  assert.equal(session, "session-fixture");
  assert.deepEqual(binding, { target: "fixture" });
  assert.deepEqual(f.events(), [[1, "pending", "pending"]]);
  assert.equal(dispatches, 0);
  release("owner-approved");
  assert.equal((await running).value, 1);
  assert.equal(ref.operationId, f.store.readOperation({ actor, runId: f.runId, sequence: 1 }).operationId);
  const otherBroker = f.forRun({ operations });
  assert.equal((await otherBroker.onOperation(original)).value, 1);
  await assert.rejects(otherBroker.onOperation(frame(1, "fixture.write", { amount: 2 })), /different inputs/u);
  assert.equal((await otherBroker.onOperation(frame(2, "fixture.write", { amount: 1 }))).ok, false);
  assert.equal(dispatches, 1);
});

test("revocation or cancellation before approval blocks, while interrupted writes require reconciliation", async t => {
  const f = fixture(t);
  let dispatches = 0;
  const operations = [{ name: "fixture.write", schema: z.strictObject({}), effect: "write",
    run: () => { dispatches++; throw new Error("provider details are private"); } }];
  const canceled = new AbortController();
  const host = f.forRun({ operations, authorize: ({ ref }) => {
    if (ref.sequence === 1) return "denied";
    if (ref.sequence === 2) canceled.abort();
    return "owner-approved";
  } });
  assert.equal((await host.onOperation(frame(1, "fixture.write", {}))).ok, false);
  assert.equal((await host.onOperation(frame(2, "fixture.write", {}), { signal: canceled.signal })).ok, false);
  const request = frame(3, "fixture.write", {});
  assert.match((await host.onOperation(request)).error, /outcome is unknown/u);
  assert.match((await host.onOperation(request)).error, /outcome is unknown/u);
  assert.equal(dispatches, 1);
  assert.deepEqual(f.events().slice(-3), [
    [3, "pending", "pending"], [3, "owner-approved", "claimed"], [3, "owner-approved", "unknown"],
  ]);
});

test("workspace file reads and edits stay in the owner-selected roots and reject special paths", async t => {
  const f = fixture(t);
  const lifeRoot = f.dir("life");
  const skillStagingRoot = f.dir("skill-staging");
  const outside = join(f.root, "private.txt");
  writeFileSync(outside, "private");
  symlinkSync(outside, join(lifeRoot, "escape.txt"));
  linkSync(outside, join(lifeRoot, "hardlink.txt"));
  symlinkSync(f.root, join(lifeRoot, "escape"));
  writeFileSync(join(lifeRoot, "credential-note.md"), "sensitive");
  const { onOperation } = f.forRun({ operations: createWorkspaceOperations({ lifeRoot, skillStagingRoot }) });
  assert.deepEqual((await onOperation(frame(1, "files.write_text", { workspace: "life", path: "note.md", text: "draft" }))).value,
    { written: true, bytes: 5 });
  assert.deepEqual((await onOperation(frame(2, "files.read_text", { workspace: "life", path: "note.md" }))).value, { text: "draft" });
  for (const [index, path] of ["../private.txt", "escape.txt", "hardlink.txt", "escape/private.txt", ".env", "credential-note.md"].entries()) {
    assert.equal((await onOperation(frame(index + 3, "files.read_text", { workspace: "life", path }))).ok, false);
  }
  const list = await onOperation(frame(9, "files.list", { workspace: "life" }));
  assert.equal(list.value.entries.some(entry => entry.name === "credential-note.md" || entry.name === "escape"), false);
  assert.equal(readFileSync(outside, "utf8"), "private");
});

test("SQLite reads only registered main tables and columns after gate", async t => {
  const f = fixture(t);
  const path = join(f.root, "fixture.sqlite");
  const db = new DatabaseSync(path);
  db.exec("CREATE TABLE notes (title TEXT, secret TEXT); INSERT INTO notes VALUES ('draft','private')");
  db.close();
  const operations = createWorkspaceOperations({ lifeRoot: f.dir("life"),
    databases: { fixture: { path, tables: { notes: ["title"] } } } });
  const { onOperation } = f.forRun({ operations, authorize: approve });
  assert.deepEqual(JSON.parse(JSON.stringify((await onOperation(frame(1, "sqlite.read", {
    database: "fixture", table: "notes", columns: ["title"], limit: 2,
  }))).value)), { rows: [{ title: "draft" }], limit: 2 });
  for (const [index, fields] of [
    { table: "notes", columns: ["secret"] }, { table: "sqlite_schema", columns: ["name"] },
    { table: "notes", columns: ["title"], sql: "ATTACH DATABASE 'private' AS other" },
  ].entries()) {
    assert.equal((await onOperation(frame(index + 2, "sqlite.read", { database: "fixture", ...fields }))).ok, false);
  }
});

test("network requires exact approval before DNS and pins public IPs; browser receives only fetched HTML", async t => {
  const f = fixture(t, { backend: "remote" });
  let addresses = [{ address: "1.1.1.1", family: 4 }];
  const activity = [];
  const transport = {
    async resolveHost(host) { activity.push(["resolve", host]); return addresses; },
    async read(url, { pinned }) {
      activity.push(["read", url.href, pinned.address]);
      return { contentType: "text/html", text: "<h1>Fixture</h1>" };
    },
  };
  const render = async args => {
    assert.deepEqual(Object.keys(args).sort(), ["html", "signal"]);
    activity.push(["render", args.html]);
    return { title: "", text: "Fixture" };
  };
  const operations = [...createHttpOperations(transport), ...createPublicBrowserOperations({ ...transport, render })];
  const { onOperation } = f.forRun({ operations, authorize(request) {
    activity.push(["approval", request.binding.url]);
    return request.ref.sequence > 1 ? "owner-approved" : "denied";
  } });
  assert.equal((await onOperation(frame(1, "http.get", { url: exampleUrl }))).ok, false);
  assert.deepEqual(activity, [["approval", exampleUrl]]);
  assert.equal((await onOperation(frame(2, "browser.read_public_page", { url: exampleUrl }))).value.text, "Fixture");
  assert.deepEqual(activity.slice(1), [["approval", exampleUrl], ["resolve", "www.iana.org"], ["read", exampleUrl, "1.1.1.1"],
    ["render", "<h1>Fixture</h1>"]]);
  for (const [index, url] of ["http://www.iana.org", "https://127.0.0.1", "https://[::ffff:127.0.0.1]", "https://a.local",
    "https://owner@www.iana.org", "https://www.iana.org:8443/"].entries()) {
    assert.equal((await onOperation(frame(index + 3, "http.get", { url }))).ok, false);
  }
  assert.equal(activity.length, 5);
  addresses = [{ address: "1.1.1.1", family: 4 }, { address: "100.79.1.1", family: 4 }];
  assert.equal((await onOperation(frame(9, "http.get", { url: exampleUrl }))).ok, false);
  assert.deepEqual(activity.slice(5), [["approval", exampleUrl], ["resolve", "www.iana.org"]]);
});

test("connected mutations use the existing typed action handler only after owner approval", async t => {
  const f = fixture(t);
  const calls = [];
  const mcp = { has: name => name === "slack_send_message",
    async call(name, args) { calls.push([name, args]); return { channel: args.channel, ts: "1700000000.123456" }; } };
  const operations = createConnectedHarnessOperations({ mcp });
  const { onOperation, tools } = f.forRun({ operations, authorize: ({ ref }) => ref.sequence === 3 ? "owner-approved" : "denied" });
  assert.deepEqual(tools.map(tool => tool.name), ["connected.slack_message_send"]);
  const args = { connectionId: "fixture-account", channel: "C123456", text: "Fixture only" };
  assert.equal((await onOperation(frame(1, "connected.slack_message_send", args))).ok, false);
  assert.equal((await onOperation(frame(2, "call_service_connection_action", args))).ok, false);
  assert.equal(calls.length, 0);
  assert.equal((await onOperation(frame(3, "connected.slack_message_send", args))).value.sent, true);
  assert.equal(calls.length, 1);
  assert.equal(calls[0][0], "slack_send_message");
  assert.equal(calls[0][1].confirmed, true);
  assert.equal(typeof calls[0][1].idempotencyKey, "string");
});

test("Git uses fixed arguments in one registered checkout and skips arbitrary config", async t => {
  const f = fixture(t);
  const repo = f.dir("repo");
  const invoke = (...args) => execFileSync("/usr/bin/git", args, { cwd: repo, encoding: "utf8" }).trim();
  invoke("init", "-q");
  invoke("-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid", "commit", "--allow-empty", "-qm", "Initial");
  const commit = invoke("rev-parse", "HEAD");
  const operations = createGitOperations({ repositories: { "fixture/repo": repo } });
  const { onOperation } = f.forRun({ operations, authorize: approve });
  const repository = "fixture/repo";
  assert.match((await onOperation(frame(1, "git.status", { repository }))).value.status, /^## /u);
  assert.match((await onOperation(frame(2, "git.read_commit", { repository, commit }))).value.commit, /Initial/u);
  assert.equal((await onOperation(frame(3, "git.create_branch", { repository, commit, branch: "--help" }))).ok, false);
  assert.equal((await onOperation(frame(4, "git.create_branch", { repository, commit, branch: "fixture" }))).value.created, true);
  assert.equal(invoke("rev-parse", "fixture"), commit);
  invoke("config", "filter.unsafe.clean", "/bin/false");
  assert.equal((await onOperation(frame(5, "git.status", { repository }))).ok, false);
});

test("a native desktop adapter's blocked and unknown outcomes stay distinct in durable receipts", async t => {
  const f = fixture(t);
  const { onOperation } = f.forRun({ authorize: approve, verifyAuthorization: () => true, operations: [{
    name: "computer.click", schema: z.strictObject({ selector: z.string() }), effect: "write", reportsOutcome: true,
    prepare({ selector }) {
      if (selector === "missing") throw new HarnessOperationBlocked("stale_target");
      return { target: selector };
    },
    run({ selector }) {
      return selector === "blocked" ? { status: "blocked", reason: "accessibility_required" }
        : { status: "unknown", reason: "native_readback_lost" };
    },
  }] });
  assert.match((await onOperation(frame(1, "computer.click", { selector: "missing" }))).error, /stale_target/u);
  assert.match((await onOperation(frame(2, "computer.click", { selector: "blocked" }))).error, /accessibility_required/u);
  assert.match((await onOperation(frame(3, "computer.click", { selector: "existing" }))).error, /native_readback_lost/u);
  assert.deepEqual(f.events().filter(([, , disposition]) => ["blocked", "unknown"].includes(disposition)), [
    [1, "denied", "blocked"], [2, "owner-approved", "blocked"], [3, "owner-approved", "unknown"],
  ]);
});

test("network transport refuses a redirect without asking to connect to the redirected origin", async t => {
  const f = fixture(t);
  const requests = [];
  const { onOperation } = f.forRun({ authorize: approve, operations: createHttpOperations({
    resolveHost: async () => [{ address: "1.1.1.1", family: 4 }],
    requestHttps(url, options, receive) {
      requests.push(url.href);
      assert.equal(options.agent, false);
      options.lookup(url.hostname, { all: true }, (error, entries) => {
        assert.ifError(error);
        assert.deepEqual(entries, [{ address: "1.1.1.1", family: 4 }]);
      });
      const outbound = new EventEmitter();
      outbound.end = () => receive({
        statusCode: 302, headers: { "content-type": "text/html", location: "https://127.0.0.1/" }, destroy() {},
      });
      return outbound;
    },
  }) });
  assert.equal((await onOperation(frame(1, "http.get", { url: exampleUrl }))).ok, false);
  assert.deepEqual(requests, [exampleUrl]);
});

test("protected file replacements require approval for the exact registered owner path", async t => {
  const f = fixture(t);
  const file = join(f.root, "approved.md");
  writeFileSync(file, "original");
  const operations = createWorkspaceOperations({ protectedFiles: { fixture: file } });
  const { onOperation } = f.forRun({ operations, authorize(request) {
    assert.equal(request.binding.path, file);
    return request.ref.sequence === 2 ? "owner-approved" : "denied";
  } });
  assert.equal((await onOperation(frame(1, "files.write_approved_text", { file: "fixture", text: "denied" }))).ok, false);
  assert.equal(readFileSync(file, "utf8"), "original");
  assert.equal((await onOperation(frame(2, "files.write_approved_text", { file: "fixture", text: "approved" }))).ok, true);
  assert.equal(readFileSync(file, "utf8"), "approved");
});

test("GitHub issue updates use exact argument arrays and reject pull requests", async t => {
  const f = fixture(t);
  const gh = join(f.root, "gh-fixture");
  const capture = join(f.root, "gh-invocations.ndjson");
  writeFileSync(gh, `#!${process.execPath}
const fs = require("node:fs");
const args = process.argv.slice(2);
fs.appendFileSync(${JSON.stringify(capture)}, JSON.stringify(args) + "\\n");
const number = Number(args[1].split("/").at(-1));
const field = args.find(arg => arg.startsWith("title="));
console.log(JSON.stringify({number, title: field?.slice(6) ?? "Prior title", pullRequest: number === 2}));
`, { mode: 0o700 });
  const repository = "fixture/repo";
  const operations = createGitOperations({ repositories: { [repository]: f.root }, gh, githubHome: f.root });
  const { onOperation } = f.forRun({ operations, authorize: approve });
  const literal = "Treat $(including backticks ` and *) as text";
  assert.equal((await onOperation(frame(1, "github.set_issue_title", { repository, issue: 1, title: literal }))).value.changed, true);
  assert.equal((await onOperation(frame(2, "github.set_issue_title", { repository, issue: 2, title: literal }))).ok, false);
  const commands = readFileSync(capture, "utf8").trim().split("\n").map(line => JSON.parse(line));
  assert.equal(commands.length, 3);
  assert.equal(commands[1][1], "repos/fixture/repo/issues/1");
  assert.deepEqual(commands[1].slice(4, 8), ["--method", "PATCH", "--raw-field", `title=${literal}`]);
  assert.equal(commands[2][5], "GET");
});

test("desktop requires a current authorization fence and sees revocation while waiting", async t => {
  const f = fixture(t);
  let dispatches = 0;
  let checks = 0;
  let release;
  let queueEntered;
  const waiting = new Promise(resolve => { release = resolve; });
  const entered = new Promise(resolve => { queueEntered = resolve; });
  const operations = [{
    name: "computer.click", schema: z.strictObject({}), effect: "write", reportsOutcome: true,
    async run(_, context) {
      queueEntered();
      await waiting;
      if (!(await context.verifyAuthorization())) return { status: "blocked", reason: "approval_revoked" };
      dispatches++;
      return { status: "confirmed" };
    },
  }];
  const noVerifier = f.forRun({ operations, authorize: approve });
  assert.equal((await noVerifier.onOperation(frame(1, "computer.click", {}))).ok, false);
  const host = f.forRun({ operations, authorize: approve, verifyAuthorization(request) {
    assert.equal(request.approval, "owner-approved");
    assert.equal(request.ref.sequence, 2);
    return ++checks === 1;
  } });
  const processing = host.onOperation(frame(2, "computer.click", {}));
  await entered;
  release();
  assert.match((await processing).error, /approval_revoked/u);
  assert.equal(dispatches, 0);
});

test("broker prevents exposure of configured credentials even when operation results are not retained", async t => {
  const f = fixture(t);
  const fixtureCredential = "synthetic configured credential";
  const operations = [{
    name: "fixture.read", schema: z.strictObject({}), effect: "read", approval: "none",
    run: () => ({ [fixtureCredential]: "protected" }),
  }];
  const host = f.forRun({ operations, scrub: text => text.replaceAll(fixtureCredential, "[protected]") });
  const response = await host.onOperation(frame(1, "fixture.read", {}));
  assert.equal(response.ok, false);
  assert.match(response.error, /contains protected data/u);
  assert.equal(JSON.stringify(response).includes(fixtureCredential), false);
  const receipt = f.store.readAudit({ actor, runId: f.runId }).at(-1);
  assert.equal(receipt.outcome, "confirmed");
  assert.equal(receipt.resultHash, null);
});

for (const changed of ["file", "parent", "in-place edit"]) {
  test(`protected replacement detects an owner ${changed} change during approval`, async t => {
    const f = fixture(t);
    const parent = f.dir("notes");
    const retired = join(f.root, "retired");
    const file = join(parent, "approved.md");
    writeFileSync(file, "approved version");
    let checks = 0;
    let gateReached;
    let releaseGate;
    const reached = new Promise(resolve => { gateReached = resolve; });
    const gate = new Promise(resolve => { releaseGate = resolve; });
    const operations = createWorkspaceOperations({ protectedFiles: { fixture: file } });
    const { onOperation } = f.forRun({
      operations, authorize: approve,
      async verifyAuthorization() {
        if (++checks === 2) {
          gateReached();
          await gate;
        }
        return true;
      },
    });
    const request = onOperation(frame(1, "files.write_approved_text", { file: "fixture", text: "agent replacement" }));
    await reached;
    if (changed === "file") renameSync(file, retired);
    if (changed === "parent") {
      renameSync(parent, retired);
      mkdirSync(parent);
    }
    writeFileSync(file, "new owner version");
    releaseGate();
    assert.equal((await request).ok, false);
    assert.equal(readFileSync(file, "utf8"), "new owner version");
    assert.deepEqual(readdirSync(parent), ["approved.md"]);
    if (changed === "file") assert.equal(readFileSync(retired, "utf8"), "approved version");
    if (changed === "parent") {
      assert.deepEqual(readdirSync(retired), ["approved.md"]);
      assert.equal(readFileSync(join(retired, "approved.md"), "utf8"), "approved version");
    }
    assert.deepEqual(f.events().at(-1), [1, "owner-approved", "blocked"]);
  });
}

test("Git checks revocation after the final config preflight, before launching the branch command", async t => {
  const f = fixture(t);
  const repo = f.dir("repo");
  const invoke = (...args) => execFileSync("/usr/bin/git", args, { cwd: repo, encoding: "utf8" }).trim();
  invoke("init", "-q");
  invoke("-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid", "commit", "--allow-empty", "-qm", "Initial");
  const commit = invoke("rev-parse", "HEAD");
  const git = join(f.root, "git-fixture");
  const invocations = join(f.root, "git-invocations.ndjson");
  const revoked = join(f.root, "revoked");
  writeFileSync(git, `#!${process.execPath}
const fs = require("node:fs");
const { execFileSync } = require("node:child_process");
const args = process.argv.slice(2);
const path = ${JSON.stringify(invocations)};
fs.appendFileSync(path, JSON.stringify(args) + "\\n");
const entries = fs.readFileSync(path, "utf8").trim().split("\\n").map(line => JSON.parse(line));
if (args[0] === "config" && entries.filter(entry => entry[0] === "config").length === 2) {
  fs.writeFileSync(${JSON.stringify(revoked)}, "");
}
execFileSync("/usr/bin/git", args, { stdio: "inherit" });
`, { mode: 0o700 });
  const repository = "fixture/repo";
  const operations = createGitOperations({ repositories: { [repository]: repo }, git });
  const { onOperation } = f.forRun({
    operations, authorize: approve, verifyAuthorization: () => !existsSync(revoked),
  });
  assert.equal((await onOperation(frame(1, "git.create_branch", { repository, commit, branch: "fixture" }))).ok, false);
  assert.equal(existsSync(revoked), true);
  assert.equal(invoke("branch", "--list", "fixture"), "");
  const commands = readFileSync(invocations, "utf8").trim().split("\n").map(line => JSON.parse(line));
  assert.equal(commands.length, 3);
  assert.equal(commands.some(args => args.includes("branch")), false);
  assert.deepEqual(f.events().at(-1), [1, "owner-approved", "blocked"]);
});
