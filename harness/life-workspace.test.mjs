import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdtemp, readFile, rename, rm, stat, symlink, unlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { test } from "node:test";
import { memoryStore } from "../adapters/memory-store.mjs";
import { createWorker } from "../imessage/worker.mjs";
import { formatLifeQueue } from "./life-queue.mjs";
import { createLifeWorkspace } from "./life-workspace.mjs";

const instant = Date.parse("2026-12-08T14:00:00Z");
const commitLimit = 4000;
const agreed = Symbol("fixture owner approval");
const todo = title => ({ id: randomUUID(), name: "todo_add", args: { title } });

async function fixture(t, settings = {}) {
  const base = await mkdtemp(join(tmpdir(), "iphone-life-"));
  const root = join(base, "life");
  const file = join(root, "inbox", "queue.md");
  const lives = [];
  let note;
  let nextStateRead;
  let at = instant;
  let cal = { events: [{ title: "Fixture private appointment", start: "2026-12-08T16:00:00Z", eventId: "event-fixture" }] };
  const now = () => at;
  const source = memoryStore({
    async call(name, args) {
      if (name === "memory_get") {
        const held = nextStateRead;
        nextStateRead = undefined;
        if (held) {
          held.entered.resolve();
          await held.release.promise;
        }
        return note ? { ok: true, note: structuredClone(note) } : { ok: false, error: "note not found" };
      }
      assert.equal(name, "memory_put");
      if (note) assert.equal(args.baseRevision, note.revision);
      note = { revision: (note?.revision ?? 0) + 1, path: `${args.path}.md`, content: args.content };
      return { ok: true, note: { revision: note.revision, path: note.path } };
    },
  }, { vault: "Fixture", path: "owner/state", owner: "+15551230000", zone: "America/Denver" });
  await source.provision(instant);
  const worker = createWorker({
    store: source, now, assistant: { async reply() { throw new Error("The life service should not call the model."); } },
    send: async () => { throw new Error("The life fixture should not send Messages."); },
  });
  t.after(async () => {
    await Promise.all(lives.map(life => life.close()));
    await worker.shutdown({ timeoutMs: 30 });
    await rm(base, { recursive: true, force: true });
  });

  const calls = [];
  const runTask = async action => {
    calls.push(action);
    return worker.serializeOwnerState(action);
  };
  function open(overrides = {}) {
    const life = createLifeWorkspace({
      root, dataDir: base, now, debounceMs: 15, refreshMs: 20_000,
      readOwnerState: source.load,
      readCalendar: async ({ from, to, signal }) => {
        assert.ok(Date.parse(to) > Date.parse(from));
        signal.throwIfAborted();
        if (cal instanceof Error) throw cal;
        return cal;
      },
      serializeOwnerState: runTask,
      async verifyQueueAdmission(binding, evidence) {
        return evidence?.authority === agreed && evidence.id === binding.id && evidence.digest === binding.digest &&
          evidence.expectedRevision === binding.expectedRevision && evidence.name === binding.name;
      },
      git: null, ...settings, ...overrides,
    });
    lives.push(life);
    return life;
  }
  async function write(rows) {
    const temporary = join(root, "inbox", `queue-${randomUUID()}.tmp`);
    await writeFile(temporary, formatLifeQueue(rows), { mode: 0o600 });
    await rename(temporary, file);
  }
  async function admit(life, row, { revision, authorize = true } = {}) {
    const selected = life.queue.inspect().find(item => item.id === row.id);
    const expectedRevision = revision ?? (await source.load()).revision;
    const evidence = { authority: authorize ? agreed : "queue text", id: selected.id, digest: selected.digest,
      expectedRevision, name: selected.name };
    return life.queue.admit({ id: selected.id, digest: selected.digest, expectedRevision, evidence });
  }
  return { base, root, file, source, worker, calls, open, write, admit, setCal: value => { cal = value; },
    advance: ms => { at += ms; },
    pauseNextStateRead() {
      assert.equal(nextStateRead, undefined);
      nextStateRead = { entered: Promise.withResolvers(), release: Promise.withResolvers() };
      return nextStateRead;
    },
  };
}

async function until(predicate) {
  const finish = Date.now() + commitLimit;
  do {
    if (predicate()) return;
    await sleep(20);
  } while (Date.now() < finish);
  assert.fail("The expected workspace change did not arrive.");
}

async function within(promise) {
  let timer;
  const expired = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error("The life queue did not reach its claim.")), commitLimit);
  });
  try { return await Promise.race([promise, expired]); } finally { clearTimeout(timer); }
}

test("the filesystem watcher proposes an exact owner task once, updates the projection and keeps Git local", async t => {
  const home = await fixture(t, { git: "/usr/bin/git" });
  const life = home.open();
  assert.equal((await stat(life.root)).mode & 0o777, 0o700);
  assert.equal((await stat(home.file)).mode & 0o777, 0o600);
  assert.deepEqual(life.queue.inspect(), []);
  assert.equal((await life.refresh()).audit, "recorded");
  await writeFile(join(life.root, "notes", "Planning.md"), "Private notes fixture content\n", { mode: 0o600 });
  await writeFile(join(life.root, "notes", ".private.tmp"), "Temporary secret fixture content\n", { mode: 0o600 });
  const row = todo("Private queue task fixture");
  assert.equal(life.start(), true);
  await home.write([row]);
  await sleep(120);
  assert.equal(home.calls.length, 0);
  assert.equal((await home.admit(life, row, { authorize: false })).status, "blocked");
  assert.equal((await home.admit(life, row)).status, "admitted");
  await until(() => life.readTasks()?.tasks.some(item => item.title === row.args.title));
  assert.equal(life.queue.receipt(row.id).status, "confirmed");
  await home.write([row]);
  await home.write([row]);
  await sleep(125);
  assert.equal(home.calls.length, 1);
  assert.equal((await home.source.load()).state.todos.filter(item => item.title === row.args.title).length, 1);
  await life.stop();
  const git = (...args) => execFileSync("/usr/bin/git", ["--git-dir", join(life.root, ".life-audit"), ...args], { encoding: "utf8" });
  assert.equal(git("remote").trim(), "");
  const entries = JSON.parse(git("show", "life-audit:workspace.json"));
  assert.deepEqual(entries.files.map(item => item.path), [
    "calendar/agenda.json", "inbox/queue.md", "notes/Planning.md", "tasks/current.json",
  ]);
  assert.ok(entries.files.every(item => /^[a-f0-9]{64}$/.test(item.sha256)));
  const history = git("log", "-p", "life-audit");
  assert.doesNotMatch(history, /Private notes fixture|Private queue task fixture|Temporary secret fixture|Private appointment/);
  assert.ok(!history.includes(row.id));
});

test("neither an edited proposal nor the restoration of a stale proposal can reuse its prior approval", async t => {
  const entered = Promise.withResolvers();
  const allow = Promise.withResolvers();
  const home = await fixture(t);
  const life = home.open({ async verifyQueueAdmission() { entered.resolve(); return allow.promise; } });
  const row = todo("Fixture first revision");
  await home.write([row]);
  const requested = home.admit(life, row);
  await entered.promise;
  await home.write([{ ...row, args: { title: "Fixture another revision" } }]);
  allow.resolve(true);
  assert.equal((await requested).status, "stale");
  assert.equal(life.queue.receipt(row.id), null);
  await home.write([row]);
  assert.equal((await home.admit(life, row)).status, "admitted");
  await home.write([{ ...row, args: { title: "Fixture a different proposal" } }]);
  assert.deepEqual(await life.queue.drain(), []);
  assert.equal(life.queue.receipt(row.id).status, "stale");
  await home.write([row]);
  assert.deepEqual(await life.queue.drain(), []);
  assert.equal(home.calls.length, 0);
});

test("an admitted proposal survives reopen, rejects an owner revision change and leaves one durable result", async t => {
  const home = await fixture(t);
  let life = home.open();
  const row = todo("Fixture survived restart");
  await home.write([row]);
  const approved = await home.admit(life, row);
  assert.equal(approved.status, "admitted");
  await life.close();
  life = home.open();
  const duplicate = home.open();
  await Promise.all([life.queue.drain(), duplicate.queue.drain()]);
  assert.equal(home.calls.length, 1);
  assert.equal(life.queue.receipt(row.id).status, "confirmed");
  assert.equal(life.readTasks().tasks[0].title, row.args.title);
  await life.close();
  life = home.open();
  const older = todo("Fixture bound to old revision");
  await home.write([older]);
  const old = await home.admit(life, older);
  assert.equal(old.status, "admitted");
  const current = await home.worker.serializeOwnerState({
    expectedRevision: old.expectedRevision, name: "todo_add", args: { title: "Other saved fixture" },
  });
  assert.equal(current.status, "confirmed");
  await life.queue.drain();
  assert.equal(life.queue.receipt(older.id).status, "stale");
  assert.ok(!(await home.source.load()).state.todos.some(item => item.title === older.args.title));
});

test("a lost response is retained as unknown and the owning mutation is never replayed", async t => {
  const home = await fixture(t, {
    async serializeOwnerState(request) {
      const applied = await home.worker.serializeOwnerState(request);
      assert.equal(applied.status, "confirmed");
      throw new Error("Fixture response was lost after the owner saved state.");
    },
  });
  let life = home.open();
  const row = todo("Fixture already applied");
  await home.write([row]);
  assert.equal((await home.admit(life, row)).status, "admitted");
  assert.equal((await life.queue.drain())[0].status, "unknown");
  await life.close();
  life = home.open();
  assert.equal(life.queue.receipt(row.id).status, "unknown");
  assert.deepEqual(await life.queue.drain(), []);
  assert.equal((await home.source.load()).state.todos.filter(item => item.title === row.args.title).length, 1);
});

test("a process interruption leaves a claimed action uncertain and prevents automatic replay", async t => {
  const home = await fixture(t);
  const life = home.open();
  const row = todo("Fixture claimed by another worker");
  await home.write([row]);
  assert.equal((await home.admit(life, row)).status, "admitted");
  await life.close();
  const child = spawnSync(process.execPath, ["--input-type=module", "-e", `
    import { createLifeWorkspace } from ${JSON.stringify(String(new URL("./life-workspace.mjs", import.meta.url)))};
    const life = createLifeWorkspace({
      root: process.argv[1], dataDir: process.argv[2], git: null, now: () => ${instant},
      readOwnerState: async () => { throw new Error("No source read expected."); },
      serializeOwnerState() { process.exit(31); },
    });
    await life.queue.drain();
  `, home.root, home.base], { encoding: "utf8", timeout: commitLimit });
  assert.equal(child.status, 31, child.stderr);
  const reopened = home.open();
  assert.equal(reopened.queue.receipt(row.id).status, "dispatching");
  assert.deepEqual(await reopened.queue.drain(), []);
  home.advance(31 * 60_000);
  assert.equal(reopened.queue.receipt(row.id).status, "unknown");
  assert.deepEqual(await reopened.queue.drain(), []);
  assert.equal(home.calls.length, 0);
});

test("revoking a task behind an ordinary owner state operation preserves the owner's tasks", async t => {
  const home = await fixture(t);
  const life = home.open();
  const before = await home.source.load();
  const seeded = await home.worker.serializeOwnerState({
    expectedRevision: before.revision, name: "todo_add", args: { title: "Fixture existing owner work" },
  });
  assert.equal(seeded.status, "confirmed");
  const withdrawn = todo("Fixture withdrawn queue task");
  const later = todo("Fixture later approved task");
  await home.write([withdrawn, later]);
  const first = await home.admit(life, withdrawn, { revision: seeded.revision });
  assert.equal(first.status, "admitted");
  const held = home.pauseNextStateRead();
  const occupied = home.worker.serializeOwnerState({ expectedRevision: seeded.revision, name: "todo_list", args: {} });
  let pending;
  try {
    await within(held.entered.promise);
    pending = life.queue.drain();
    assert.equal(life.queue.receipt(withdrawn.id).status, "dispatching");
    assert.equal(life.queue.revoke({ id: withdrawn.id, digest: first.digest }), true);
  } finally {
    held.release.resolve();
  }
  assert.equal((await occupied).status, "confirmed");
  assert.equal((await pending)[0].status, "blocked");
  const unchanged = await home.source.load();
  assert.equal(unchanged.revision, seeded.revision);
  assert.deepEqual(unchanged.state.todos.map(row => row.title), ["Fixture existing owner work"]);
  assert.equal((await home.admit(life, later)).status, "admitted");
  assert.equal((await life.queue.drain())[0].status, "confirmed");
  assert.deepEqual((await home.source.load()).state.todos.map(row => row.title), [
    "Fixture existing owner work", "Fixture later approved task",
  ]);
});

test("shutdown cancels work waiting for the owner and leaves later work pending for restart", async t => {
  const entered = Promise.withResolvers();
  const release = Promise.withResolvers();
  const home = await fixture(t, {
    async serializeOwnerState(request) {
      if (request.args.title === "Fixture first paused action") {
        entered.resolve();
        await release.promise;
      }
      return home.worker.serializeOwnerState(request);
    },
  });
  const life = home.open();
  const first = todo("Fixture first paused action");
  const next = todo("Fixture later paused action");
  await home.write([first, next]);
  const revision = (await home.source.load()).revision;
  assert.equal((await home.admit(life, first, { revision })).status, "admitted");
  assert.equal((await home.admit(life, next, { revision })).status, "admitted");
  assert.equal(life.start(), true);
  await within(entered.promise);
  const stopping = life.stop();
  assert.equal(life.queue.receipt(next.id).status, "admitted");
  release.resolve();
  await stopping;
  assert.equal(life.queue.receipt(first.id).status, "blocked");
  assert.equal(life.queue.receipt(next.id).status, "admitted");
  assert.equal((await home.source.load()).revision, revision);
  await life.close();
  const reopened = home.open();
  await reopened.queue.drain();
  assert.equal(reopened.queue.receipt(next.id).status, "confirmed");
  assert.deepEqual((await home.source.load()).state.todos.map(row => row.title), [next.args.title]);
});

test("failed or partial owning reads keep the last good agenda and recover on a complete read", async t => {
  const home = await fixture(t);
  const life = home.open();
  assert.equal((await life.refresh()).calendar, "current");
  const first = life.readAgenda();
  home.advance(100);
  home.setCal(new Error("Fixture Calendar service error."));
  assert.equal((await life.refresh()).calendar, "unavailable");
  assert.deepEqual(life.readAgenda(), first);
  home.setCal({ partial: true, events: [] });
  assert.equal((await life.refresh()).calendar, "unavailable");
  assert.deepEqual(life.readAgenda(), first);
  home.advance(10 * 60_000);
  assert.equal(life.readAgenda(), null);
  home.setCal({ events: [] });
  assert.equal((await life.refresh()).calendar, "current");
  assert.deepEqual(life.readAgenda().events, []);
});

test("ambient reads require the owner's private projection receipt, even across restart", async t => {
  const home = await fixture(t);
  let life = home.open();
  await life.refresh();
  const approved = life.readAgenda();
  assert.ok(approved);
  await life.close();
  life = home.open();
  assert.deepEqual(life.readAgenda(), approved);
  const file = join(life.root, "calendar", "agenda.json");
  const forged = { ...approved, events: [{ title: "An edited fixture row", start: approved.events[0].start }] };
  await writeFile(file, JSON.stringify(forged), { mode: 0o600 });
  assert.equal(life.readAgenda(), null);
  await life.refresh();
  assert.deepEqual(life.readAgenda(), approved);
});

test("a slower older Calendar snapshot cannot overwrite a newer owner read", async t => {
  const home = await fixture(t);
  const entered = Promise.withResolvers();
  const release = Promise.withResolvers();
  const slow = home.open({
    async readCalendar() { entered.resolve(); return release.promise; },
  });
  const old = slow.refresh();
  await within(entered.promise);
  home.advance(10);
  home.setCal({ events: [{ title: "Newer source fixture", start: "2026-12-08T16:00:00Z" }] });
  const newer = home.open();
  assert.equal((await newer.refresh()).calendar, "current");
  release.resolve({ events: [{ title: "Older source fixture", start: "2026-12-08T16:00:00Z" }] });
  assert.equal((await old).calendar, "superseded");
  assert.equal(slow.readAgenda().events[0].title, "Newer source fixture");
});

test("Calendar proposals require an owning adapter and its final independent permission fence", async t => {
  const seen = [];
  const entered = Promise.withResolvers();
  const allow = Promise.withResolvers();
  const home = await fixture(t);
  const row = { id: randomUUID(), name: "calendar_event_change", args: { eventId: "fixture-event" } };
  const noCalendarWrites = home.open();
  await home.write([row]);
  assert.equal((await home.admit(noCalendarWrites, row)).status, "unavailable");
  const calendarOwner = home.open({
    async dispatchCalendar(request) {
      entered.resolve(request);
      await allow.promise;
      if (!await request.canProceed()) return { status: "blocked" };
      seen.push(request);
      return { status: "confirmed" };
    },
  });
  const approved = await home.admit(calendarOwner, row);
  assert.equal(approved.status, "admitted");
  const settling = calendarOwner.queue.drain();
  const waiting = await entered.promise;
  assert.equal(waiting.operationId, row.id);
  assert.equal(calendarOwner.queue.revoke({ id: row.id, digest: approved.digest }), true);
  allow.resolve();
  assert.equal((await settling)[0].status, "blocked");
  assert.deepEqual(seen, []);
  assert.deepEqual(home.calls, []);
});

test("a Calendar owner gets one exact current action and rejects an outdated owner revision", async t => {
  const home = await fixture(t);
  const dispatched = [];
  const life = home.open({
    async dispatchCalendar(request) {
      if (!await request.canProceed()) return { status: "blocked" };
      dispatched.push([request.name, request.args.eventId]);
      return { status: "confirmed" };
    },
  });
  const makeEvent = eventId => ({ id: randomUUID(), name: "calendar_event_change", args: { eventId } });
  const one = makeEvent("fixture-event-1");
  await home.write([one]);
  assert.equal((await home.admit(life, one)).status, "admitted");
  assert.equal((await life.queue.drain())[0].status, "confirmed");
  const old = makeEvent("fixture-event-2");
  await home.write([old]);
  const admitted = await home.admit(life, old);
  await home.worker.serializeOwnerState({
    expectedRevision: admitted.expectedRevision, name: "todo_add", args: { title: "Updated owner fixture" },
  });
  assert.equal((await life.queue.drain())[0].status, "stale");
  assert.deepEqual(dispatched, [["calendar_event_change", "fixture-event-1"]]);
});

test("malformed content and linked or shared queue files never create action authority", async t => {
  const home = await fixture(t, { scrub: value => value.replace("fixture-registered-value", "[protected]") });
  const life = home.open();
  const row = todo("Fixture untrusted command");
  await home.write([row]);
  const approved = await home.admit(life, row);
  assert.equal(approved.status, "admitted");
  await writeFile(home.file, "# arbitrary prose\n", { mode: 0o600 });
  await assert.rejects(life.queue.drain(), /needs one JSON array/);
  const other = join(home.base, "linked-source");
  await writeFile(other, formatLifeQueue([row]), { mode: 0o600 });
  await unlink(home.file);
  await symlink(other, home.file);
  await assert.rejects(life.queue.drain());
  await unlink(home.file);
  await writeFile(home.file, formatLifeQueue([row]), { mode: 0o644 });
  await assert.rejects(life.queue.drain(), /private owner-controlled/);
  await home.write([todo("fixture-registered-value")]);
  await assert.rejects(life.queue.drain(), /contains a credential/);
  assert.equal(home.calls.length, 0);
  assert.ok((await readFile(other, "utf8")).includes(row.id));
});
