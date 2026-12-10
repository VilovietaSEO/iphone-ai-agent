import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { z } from "zod";
import { createPermissionRouter } from "../permission/permission-router.mjs";
import { createHarnessApproval } from "./approval-adapter.mjs";
import { createHarnessBroker, HarnessOperationBlocked } from "./broker.mjs";
import { createHarnessRunStore } from "./run-store.mjs";

const actor = { kind: "messages", chatId: 51 };
const other = { kind: "messages", chatId: 57 };
const revision = "a".repeat(64);
const otherRevision = "b".repeat(64);

function fixture(t, { browserGrants = false } = {}) {
  const path = mkdtempSync(join(tmpdir(), "iphone-harness-approval-"));
  const store = createHarnessRunStore({ dataDir: path });
  t.after(() => {
    store.close();
    rmSync(path, { recursive: true });
  });
  let currentTime = 1_000_000;
  let code = 0;
  let wake = Promise.withResolvers();
  let nextEffect;
  const state = {};
  const published = [];
  const effects = [];
  const abort = new AbortController();
  t.after(() => abort.abort());
  const now = () => currentTime;
  const approval = createHarnessApproval({
    store, now,
    ...(browserGrants ? { readOwnerState: async () => ({ state }) } : {}),
    async publish(message) {
      const proposal = await router.prepare(message.name, message.args, { signal: message.signal });
      if (!proposal) return { status: "blocked" };
      const routed = router.route(state, proposal, message.actor.chatId, state.forgetSourceRevision, "proceed");
      published.push({ ...message, text: routed.text, code: state.permissionRouting.requests.at(-1).code });
      wake.resolve();
      wake = Promise.withResolvers();
      return { status: routed.pending === true ? "pending" : "blocked" };
    },
  });
  const router = createPermissionRouter({ adapters: [approval.adapter], now,
    makeCode: () => (++code).toString(16).padStart(12, "0") });

  function startRun(request, options = {}) {
    const { backend = "local", capabilities = [], owner = actor,
      epoch = "screen-epoch", app = "com.apple.Safari", window = 42 } = options;
    const session = Object.hasOwn(options, "session") ? options.session : "host-session-1";
    const run = store.createRun({ actor: owner, backend, request: { language: "javascript", code: request, backend },
      source: typeof request === "string" ? request : "console.log(1)" });
    const desktopTarget = (_args, context) => ({ actor: owner, runId: context.runId, epoch,
      target: { bundle: app, pid: 10, started: 123, window, bounds: [0, 0, 1200, 800] } });
    const operations = [{ name: "computer.type", backends: ["local"], schema: z.strictObject({ text: z.string() }),
      allowProceed: false, prepare: desktopTarget,
    }, { name: "computer.observe", schema: z.strictObject({}), effect: "read", allowProceed: false, prepare: desktopTarget,
    }, { name: "computer.screenshot", schema: z.strictObject({}), effect: "read", allowProceed: false, prepare: desktopTarget,
    }, { name: "http.get", schema: z.strictObject({ url: z.url() }), backends: ["local", "remote"],
      prepare: () => null,
    }, { name: "skills.run_script", schema: z.strictObject({}), backends: ["local"],
      prepare: () => ({ skill: request.skill, revision: request.revision, capabilities, script: request.script }),
    }].map(item => ({ description: item.name, effect: "write", approval: "required", ...item,
      async run(args, context) {
        await nextEffect;
        if (!await context.verifyAuthorization()) throw new HarnessOperationBlocked();
        effects.push({ args, approval: context.approval });
        return { done: true };
      } }));
    const broker = createHarnessBroker({ store, operations, authorize: approval.authorize, verifyAuthorization: approval.verifyAuthorization })
      .forRun({ runId: run.runId, actor: owner, backend, ...(session === undefined ? {} : { session }) });
    return { ...run, async operation(sequence, name, args) {
      try { return await broker.onOperation({ kind: "operation", sequence, name, args }, { signal: abort.signal }); }
      finally { approval.observeResult({ runId: run.runId, actor: owner, sequence }); }
    } };
  }

  async function publication(index) {
    while (!published[index]) await wake.promise;
    return published[index];
  }

  function command(message, action, owner = actor, standing = false) {
    const result = router.command(state, { action, code: message?.code, standing }, owner.chatId);
    approval.permissionChanged(state);
    return result;
  }

  async function execute(dispatch, host = router) {
    const result = await host.execute(dispatch, abort.signal, () => host.canDispatch(state, dispatch),
      () => host.canRetainSession(state, dispatch));
    assert.equal(host.settle(state, dispatch, result.status), true);
    return result;
  }

  return { approval, router, state, store, startRun, publication, command, execute, now, effects, abort, published,
    advance: increase => { currentTime += increase; }, deferEffect: promise => { nextEffect = promise; } };
}

test("one browser approval covers the package and later Chrome operations until revoked", { timeout: 5000 }, async t => {
  const f = fixture(t, { browserGrants: true });
  const capabilities = ["computer.observe", "computer.press", "computer.windows"];
  const chrome = { app: "com.google.Chrome", capabilities };
  const code = { skill: "local-browser", revision, script: "open-page.mjs", args: ["chrome", "Test page"] };
  const run = f.startRun(code, chrome);
  const pending = run.operation(1, "skills.run_script", {});
  const prompt = await f.publication(0);
  assert.match(prompt.text, /control com\.google\.Chrome on this Mac until you revoke/);
  const first = f.execute(f.command(prompt, "approve").dispatch);
  assert.equal((await pending).ok, true);
  assert.equal((await first).status, "confirmed");
  assert.equal((await run.operation(2, "computer.observe", {})).ok, true);
  assert.equal((await run.operation(3, "computer.type", { text: "test" })).ok, true);
  f.advance(31 * 24 * 60 * 60_000);
  const next = f.startRun(code, { ...chrome, session: "after-restart", epoch: "new-console" });
  assert.equal((await next.operation(1, "skills.run_script", {})).ok, true);
  assert.equal(f.published.length, 1);
  const inventory = await f.router.inventory(f.state, actor.chatId);
  assert.equal(inventory.active[0].untilRevoked, true);
  assert.equal(inventory.active[0].remainingUses, null);
  assert.ok(inventory.canBePreapproved.some(item => item.untilRevoked && /chrome/i.test(item.description)));
  const reloaded = fixture(t, { browserGrants: true });
  reloaded.state.permissionRouting = structuredClone(f.state.permissionRouting);
  const newProcess = reloaded.startRun(code, { ...chrome, session: "fresh-adapter", epoch: "fresh-console" });
  assert.equal((await newProcess.operation(1, "skills.run_script", {})).ok, true);
  assert.equal(reloaded.published.length, 0);
  const safari = f.startRun("unrelated browser").operation(1, "computer.observe", {});
  const safariPrompt = await f.publication(1);
  assert.match(safariPrompt.text, /com\.apple\.Safari/);
  f.command(safariPrompt, "decline");
  assert.equal((await safari).ok, false);
  const otherChat = f.startRun(code, { ...chrome, owner: other }).operation(1, "skills.run_script", {});
  const otherPrompt = await f.publication(2);
  assert.equal(otherPrompt.actor.chatId, other.chatId);
  f.command(otherPrompt, "decline", other);
  assert.equal((await otherChat).ok, false);
  f.router.revokeGrant(f.state, actor.chatId, inventory.active[0].id);
  const revoked = next.operation(2, "computer.observe", {});
  f.command(await f.publication(3), "decline");
  assert.equal((await revoked).ok, false);
});

test("same-chat approval unblocks exactly one held operation and returns the durable receipt", { timeout: 5000 }, async t => {
  const f = fixture(t);
  const run = f.startRun("example");
  const pending = run.operation(1, "computer.type", { text: "Private draft body" });
  const review = await f.publication(0);
  assert.match(review.text, /com\.apple\.Safari window 42/);
  assert.doesNotMatch(JSON.stringify(review), /Private draft body|screen-epoch/);
  assert.equal(f.effects.length, 0);
  assert.equal(f.command(review, "approve", other).dispatch, undefined);
  assert.equal(f.command(review, "approve", actor, true).dispatch, undefined);

  const claim = f.command(review, "approve").dispatch;
  const dispatch = f.execute(claim);
  assert.equal((await pending).ok, true);
  assert.equal((await dispatch).status, "confirmed");
  const duplicate = f.command(review, "approve");
  assert.equal(duplicate.dispatch, undefined);
  assert.match(duplicate.text, /already used/);
  assert.equal(f.effects.length, 1);
  assert.equal(f.store.readAudit({ runId: run.runId, actor }).at(-1).outcome, "confirmed");
});

test("decline, expiry and privacy revision change each stop the held guest", { timeout: 5000 }, async t => {
  const f = fixture(t);
  const run = f.startRun("example");
  const one = run.operation(1, "http.get", { url: "https://example.com/path?private=marker" });
  const r1 = await f.publication(0);
  assert.match(r1.text, /example\.com/);
  assert.doesNotMatch(r1.text, /private=marker/);
  f.command(r1, "decline");
  assert.equal((await one).ok, false);

  const two = run.operation(2, "http.get", { url: "https://example.com/second" });
  const r2 = await f.publication(1);
  f.advance(31 * 60_000);
  assert.equal(f.command(r2, "approve").dispatch, undefined);
  assert.equal((await two).ok, false);

  const three = run.operation(3, "http.get", { url: "https://example.com/third" });
  const r3 = await f.publication(2);
  f.state.forgetSourceRevision = 1;
  f.approval.permissionChanged(f.state);
  assert.equal(f.command(r3, "approve").dispatch, undefined);
  assert.equal((await three).ok, false);
  assert.equal(f.effects.length, 0);
});

test("revocation before the final desktop authorization fence prevents input", { timeout: 5000 }, async t => {
  const f = fixture(t);
  const held = Promise.withResolvers();
  f.deferEffect(held.promise);
  const run = f.startRun("example");
  const pending = run.operation(1, "computer.type", { text: "draft" });
  const review = await f.publication(0);
  const claim = f.command(review, "approve").dispatch;
  const dispatched = f.execute(claim);
  await new Promise(resolve => setImmediate(resolve));
  f.command(null, "revoke");
  held.resolve();
  assert.equal((await pending).ok, false);
  assert.equal(f.effects.length, 0);
  assert.equal((await dispatched).status, "blocked");
  assert.equal(f.store.readAudit({ runId: run.runId, actor }).at(-1).outcome, "blocked");
});

test("an aborted waiting guest can't be revived by approving its expired local continuation", { timeout: 5000 }, async t => {
  const f = fixture(t);
  const run = f.startRun("example");
  const pending = run.operation(1, "http.get", { url: "https://example.com" });
  const review = await f.publication(0);
  f.abort.abort();
  assert.equal((await pending).ok, false);
  const claim = f.command(review, "approve").dispatch;
  assert.equal((await f.execute(claim)).status, "blocked");
  assert.equal(f.effects.length, 0);
});

test("desktop observation lease covers the exact app, window, GUI session and capability", { timeout: 5000 }, async t => {
  const f = fixture(t);
  const sameHostSession = { session: "desktop-host-session-1" };
  const first = f.startRun("example", sameHostSession).operation(1, "computer.observe", {});
  const review = await f.publication(0);
  assert.match(review.text, /com\.apple\.Safari window 42/);
  assert.match(review.text, /read-only observations of this window for up to 30 minutes/);
  const dispatch = f.execute(f.command(review, "approve").dispatch);
  assert.equal((await first).ok, true);
  assert.equal((await dispatch).status, "confirmed");
  assert.equal((await f.startRun("example", sameHostSession).operation(1, "computer.observe", {})).ok, true);
  assert.deepEqual(f.effects.map(effect => effect.approval), ["owner-approved", "session-approved"]);

  for (const [index, [operation, args, changed]] of [
    ["computer.observe", {}, { app: "com.google.Chrome" }],
    ["computer.observe", {}, { epoch: "new-gui-session" }],
    ["computer.observe", {}, { window: 44 }],
    ["computer.observe", {}, { session: "desktop-host-session-2" }],
    ["computer.screenshot", {}, {}],
    ["computer.type", { text: "example text" }, {}],
  ].entries()) {
    const result = f.startRun("example", { ...sameHostSession, ...changed }).operation(1, operation, args);
    f.command(await f.publication(index + 1), "decline");
    assert.equal((await result).ok, false);
  }

  f.command(null, "revoke");
  const afterRevocation = f.startRun("example", sameHostSession).operation(1, "computer.observe", {});
  f.command(await f.publication(7), "decline");
  assert.equal((await afterRevocation).ok, false);
  assert.equal(f.effects.length, 2);
});

test("a desktop observation without a valid host session always asks for one-time approval", { timeout: 5000 }, async t => {
  const f = fixture(t);
  for (const [index, session] of [undefined, null, "", " "].entries()) {
    const observation = f.startRun("example", { session }).operation(1, "computer.observe", {});
    const review = await f.publication(index);
    assert.match(review.text, /com\.apple\.Safari window 42/);
    assert.doesNotMatch(review.text, /read-only observations of this window for up to 30 minutes/);
    const dispatch = f.execute(f.command(review, "approve").dispatch);
    assert.equal((await observation).ok, true);
    assert.equal((await dispatch).status, "confirmed");
  }
  assert.deepEqual(f.effects.map(effect => effect.approval), Array(4).fill("owner-approved"));
});

test("script reuse is limited to the approved revision, capability set and current session", { timeout: 5000 }, async t => {
  const f = fixture(t);
  const script = { skill: "daily", revision, script: "run.js" };
  const options = { capabilities: ["files.read_text"] };
  const first = f.startRun(script, options).operation(1, "skills.run_script", {});
  const review = await f.publication(0);
  assert.match(review.text, /daily using files\.read_text/);
  const dispatch = f.execute(f.command(review, "approve").dispatch);
  assert.equal((await first).ok, true);
  assert.equal((await dispatch).status, "confirmed");

  const reused = await f.startRun(script, options).operation(1, "skills.run_script", {});
  assert.equal(reused.ok, true);
  assert.deepEqual(f.effects.map(effect => effect.approval), ["owner-approved", "session-approved"]);

  for (const [index, changed] of [
    f.startRun({ ...script, revision: otherRevision }, options),
    f.startRun(script, { capabilities: ["files.write_text"] }),
    f.startRun(script, { ...options, session: "host-session-2" }),
  ].entries()) {
    const pending = changed.operation(1, "skills.run_script", {});
    f.command(await f.publication(index + 1), "decline");
    assert.equal((await pending).ok, false);
  }

  f.command(null, "revoke");
  const needsApproval = f.startRun(script, options).operation(1, "skills.run_script", {});
  f.command(await f.publication(4), "decline");
  assert.equal((await needsApproval).ok, false);
});

test("restart reconciles a durable dispatch claim without rerunning its effect", { timeout: 5000 }, async t => {
  const f = fixture(t);
  const old = f.startRun("example");
  const pending = old.operation(1, "http.get", { url: "https://example.com" });
  const review = await f.publication(0);
  const { authority: ignored, ...ref } = review.args;
  const claim = f.command(review, "approve").dispatch;
  assert.equal(f.store.claimOperation({ actor, ref, approval: "owner-approved" }).state, "claimed");
  const resumed = createHarnessApproval({ store: f.store, publish: () => { throw new Error("Unexpected publish"); } });
  const restartedRouter = createPermissionRouter({ adapters: [resumed.adapter], now: f.now });
  assert.match(restartedRouter.command(f.state, { action: "approve", code: review.code }, actor.chatId).text, /couldn’t confirm/);
  const result = await f.execute(claim, restartedRouter);
  assert.equal(result.status, "unknown");
  assert.equal(f.effects.length, 0);
  f.approval.permissionChanged(f.state);
  assert.equal((await pending).ok, false);
});

test("a lost request has no authority over a reconstructed pending frame", { timeout: 5000 }, async t => {
  const f = fixture(t);
  const old = f.startRun("example");
  const pending = old.operation(1, "http.get", { url: "https://example.com" });
  const original = await f.publication(0);
  const { authority: _, ...ref } = original.args;
  const captured = Promise.withResolvers();
  const resumed = createHarnessApproval({ store: f.store, publish: message => {
    captured.resolve(message);
    return { status: "pending" };
  } });
  const checked = resumed.authorize({ ref, runId: old.runId, actor, backend: "local", operation: "http.get",
    args: { url: "https://example.com" }, binding: null, effect: "write", signal: f.abort.signal, session: "host-session-1" });
  assert.notEqual((await captured.promise).args.authority, original.args.authority);
  const restartedRouter = createPermissionRouter({ adapters: [resumed.adapter], now: f.now });
  assert.equal((await f.execute(f.command(original, "approve").dispatch, restartedRouter)).status, "blocked");
  f.approval.permissionChanged(f.state);
  f.abort.abort();
  assert.equal(await checked, "denied");
  assert.equal((await pending).ok, false);
  assert.equal(f.effects.length, 0);
});
