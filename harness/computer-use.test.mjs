import { randomUUID } from "node:crypto";
import assert from "node:assert/strict";
import { mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { createHarnessBroker } from "./broker.mjs";
import { createComputerUse } from "./computer-use.mjs";
import { createHarnessRunStore } from "./run-store.mjs";

const safari = "com.apple.Safari";
const opera = "com.operasoftware.Opera";
const target = { bundle: safari, pid: 420, started: 1234, window: 87, bounds: [10, 20, 100, 50] };
const control = { path: [0], role: "AXButton", press: true, title: "Fixture" };
const png = Buffer.from("89504e470d0a1a0a0000000d494844520000006400000032", "hex");
const confirmed = value => ({ status: "confirmed", value });

function fixture() {
  const state = {
    owner: 501, locked: false, epoch: "fixture-session", ax: true, capture: true,
    now: 1_000, approved: true, focus: "a".repeat(64), window: target, running: true, ambiguous: false, effect: { status: "unknown", reason: "readback_failed" },
    controls: [control],
  };
  const requests = [];
  const artifacts = [];
  const desktop = createComputerUse({
    effectiveUid: () => 501,
    checkConsole: async ({ uid }) => uid === state.owner && !state.locked,
    now: () => state.now,
    helper: async request => {
      requests.push(request);
      switch (request.operation) {
        case "status":
          return confirmed({ epoch: state.epoch, ax: state.ax, capture: state.capture });
        case "inventory":
          return confirmed(request.apps.map(bundle => ({
            bundle, installed: bundle !== opera, runningInSession: bundle === safari && state.running,
            usableInSession: bundle === safari && state.running, frontmost: bundle === safari && state.running,
            ambiguous: state.ambiguous, process: bundle === safari && state.running ? { pid: 420, started: 1234 } : null,
            ...(bundle === opera ? {} : { identity: "a".repeat(64) }),
          })));
        case "windows": return confirmed([state.window]);
        case "observe": return confirmed(state.controls);
        case "screenshot": return confirmed(png.toString("base64"));
        case "keyboard_focus":
          return state.focus ? confirmed(state.focus) : { status: "blocked", reason: "focused_control_identity_ambiguous" };
        case "key":
        case "type":
          return request.focusDigest === state.focus ? state.effect : { status: "blocked", reason: "focused_control_changed" };
        default: return state.effect;
      }
    },
    writeArtifact: async request => {
      artifacts.push(request);
      return { artifactId: "private-fixture-artifact" };
    },
  });
  const context = {
    actor: { kind: "messages", chatId: 21 }, backend: "local", runId: randomUUID(),
    verifyAuthorization: async () => state.approved,
  };
  function operation(method) {
    const selected = desktop.operations.find(entry => entry.name === `computer.${method}`);
    assert.ok(selected);
    return selected;
  }
  async function prepare(method, input, from = context) {
    const descriptor = operation(method);
    const args = descriptor.schema.parse(input);
    const binding = await descriptor.prepare(args, from);
    return { descriptor, args, binding };
  }
  async function approved(method, input, from = context) {
    const { descriptor, args, binding } = await prepare(method, input, from);
    return descriptor.run(args, { ...from, binding, approval: "owner-approved" });
  }
  async function select(from) {
    const result = await approved("windows", { app: "Safari" }, from);
    return result.windows[0].window;
  }
  return { state, requests, artifacts, desktop, context, operation, prepare, approved, select };
}

test("browser observation reaches nested form controls without relaxing window or approval checks", async () => {
  const app = fixture();
  const window = await app.select();
  const toolbar = await app.approved("observe", { window });
  assert.equal(toolbar.pageAccessibilityExposed, false);
  const deepControl = { ...control, path: Array(14).fill(0), title: "Check booking eligibility" };
  app.state.controls = [{ path: [1, 0, 0, 0, 0], role: "AXWebArea", press: false }, deepControl];
  const page = await app.approved("observe", { window });
  assert.equal(page.pageAccessibilityExposed, true);
  assert.deepEqual(page.controls[1], deepControl);
  const input = { window, observation: page.observation, control: deepControl.path };
  const prepared = await app.prepare("press", input);
  const denied = await prepared.descriptor.run(prepared.args, { ...app.context, binding: prepared.binding });
  assert.equal(denied.status, "blocked");
  assert.equal(app.requests.some(request => request.operation === "press"), false);
  await app.approved("press", input);
  assert.deepEqual(app.requests.find(request => request.operation === "press").control, deepControl);
  assert.equal(app.operation("press").schema.safeParse({ ...input, control: Array(17).fill(0) }).success, false);

  app.state.window = { ...target, bundle: "com.apple.TextEdit" };
  const textEdit = await app.approved("windows", { app: "com.apple.TextEdit" });
  const result = await app.approved("observe", { window: textEdit.windows[0].window });
  assert.equal(result.reason, "desktop_observation_failed");
});

test("resource descriptors use exact native browser aliases, local routing and separate explicit consent", async () => {
  const app = fixture();
  assert.equal(app.desktop.operations.length, 10);
  for (const descriptor of app.desktop.operations) {
    assert.deepEqual(descriptor.backends, ["local"]);
    assert.equal(descriptor.approval, "required");
    assert.equal(descriptor.allowProceed, false);
    assert.equal(descriptor.reportsOutcome, true);
  }
  const result = await app.approved("inventory", { apps: ["Safari", "Chrome", "Opera", "Opera GX", "org.example.Test"] });
  assert.deepEqual(result.apps.map(app => app.bundle), [
    safari, "com.google.Chrome", opera, "com.operasoftware.OperaGX", "org.example.Test",
  ]);
  assert.equal(result.apps[0].usableInSession, true);
  assert.equal(result.apps[1].installed, true);
  assert.equal(result.apps[1].runningInSession, false);
  assert.equal(result.apps[2].installed, false);
  assert.ok(result.apps.every(app => !("identity" in app) && !("process" in app)));
  await assert.rejects(app.approved("open", { app: "Opera" }), /app_not_installed/);
  assert.equal(app.requests.some(request => request.operation === "open"), false);
});

test("approved desktop discovery and window observation survive durable receipt serialization", async t => {
  const app = fixture();
  const directory = await mkdtemp(join(await realpath(tmpdir()), "iphone-agent-desktop-receipt-"));
  const store = createHarnessRunStore({ dataDir: directory });
  t.after(async () => {
    store.close();
    await rm(directory, { recursive: true, force: true });
  });
  const broker = createHarnessBroker({ store, operations: app.desktop.operations,
    authorize: () => "owner-approved", verifyAuthorization: () => true });
  const actors = [{ kind: "messages", chatId: 21 }, { kind: "operator", id: "desktop-fixture" }];
  for (const actor of actors) {
    const { runId } = store.createRun({ actor, request: { language: "javascript", code: "fixture" }, backend: "local" });
    const { onOperation } = broker.forRun({ actor, runId, backend: "local", session: "desktop-fixture" });
    const discovered = await onOperation({ kind: "operation", sequence: 1, name: "computer.windows", args: { app: safari } });
    assert.equal(discovered.ok, true, discovered.error);
    const [{ window }] = discovered.value.windows;
    const observed = await onOperation({ kind: "operation", sequence: 2, name: "computer.observe", args: { window } });
    assert.equal(observed.ok, true, observed.error);
    assert.deepEqual(observed.value.controls, [control]);
    assert.equal(store.readAudit({ runId, actor }).at(-1).outcome, "confirmed");
  }
});

test("remote runs, mismatched console UIDs and locked owner sessions fail before native work", async () => {
  const app = fixture();
  await assert.rejects(app.approved("windows", { app: "Safari" }, { ...app.context, backend: "remote" }), /local backend/);
  app.state.owner = 504;
  await assert.rejects(app.approved("windows", { app: "Safari" }), /owner_console_unavailable/);
  app.state.owner = 501;
  app.state.locked = true;
  await assert.rejects(app.approved("windows", { app: "Safari" }), /owner_console_unavailable/);
  assert.deepEqual(app.requests, []);
});

test("AX denial and Screen Recording denial are independent and report actionable blockers", async () => {
  const app = fixture();
  const window = await app.select();
  app.state.ax = false;
  await assert.rejects(app.approved("observe", { window }), /accessibility_required/);
  const capture = await app.approved("screenshot", { window });
  assert.equal(capture.status, "confirmed");
  assert.equal(capture.artifact.artifactId, "private-fixture-artifact");
  assert.equal(capture.width, 100);
  assert.equal(capture.height, 50);
  assert.deepEqual(app.artifacts[0], { actor: app.context.actor, runId: app.context.runId, mediaType: "image/png", bytes: png });
  assert.ok(!JSON.stringify(capture).includes(png.toString("base64")));
  app.state.ax = true;
  app.state.capture = false;
  await assert.rejects(app.approved("screenshot", { window }), /screen_recording_required/);
  assert.deepEqual((await app.approved("observe", { window })).controls, [control]);
});

test("window handles cannot cross runs, chats or account epochs", async () => {
  const app = fixture();
  const window = await app.select();
  await assert.rejects(app.approved("observe", { window }, { ...app.context, runId: randomUUID() }), /stale_target/);
  await assert.rejects(app.approved("observe", { window }, { ...app.context, actor: { kind: "messages", chatId: 24 } }), /stale_target/);
  const { descriptor, args, binding } = await app.prepare("observe", { window });
  app.state.epoch = "changed-epoch";
  assert.equal((await descriptor.run(args, { ...app.context, binding, approval: "owner-approved" })).reason, "stale_target");
  assert.ok(!app.requests.some(request => request.operation === "observe"));
});

test("input dispatch requires an exact consent and never retries an unconfirmed effect", async () => {
  const app = fixture();
  const window = await app.select();
  const { descriptor, args, binding } = await app.prepare("key", { window, key: "tab" });
  for (const approval of [undefined, "denied", "not-required"]) {
    assert.equal((await descriptor.run(args, { ...app.context, binding, approval })).status, "blocked");
  }
  const altered = await descriptor.run({ ...args, key: "escape" }, {
    ...app.context, binding, approval: "standing-approved",
  });
  assert.equal(altered.status, "blocked");
  assert.equal(app.requests.filter(item => item.operation === "key").length, 0);
  assert.deepEqual(await descriptor.run(args, { ...app.context, binding, approval: "session-approved" }), app.state.effect);
  assert.equal(app.requests.filter(item => item.operation === "key").length, 1);
  const issued = app.requests.find(item => item.operation === "key");
  assert.deepEqual(issued.target, target);
  app.state.epoch = "changed-epoch";
  assert.equal((await descriptor.run(args, { ...app.context, binding, approval: "owner-approved" })).status, "blocked");
  assert.equal(app.requests.filter(item => item.operation === "key").length, 1);
});

test("press requires the observed control and clicks require recent scoped pixels", async () => {
  const app = fixture();
  const window = await app.select();
  const otherWindow = await app.select();
  const controls = await app.approved("observe", { window });
  const capture = await app.approved("screenshot", { window });
  await assert.rejects(app.approved("press", { window, observation: controls.observation, control: [1] }), /stale_target/);
  await assert.rejects(app.approved("click", { window, observation: controls.observation, x: 25, y: 8 }), /stale_target/);
  await assert.rejects(app.approved("click", { window: otherWindow, observation: capture.observation, x: 25, y: 8 }), /stale_target/);
  const click = { window, observation: capture.observation, x: 25, y: 8 };
  const prepared = await app.prepare("click", click);
  assert.match(prepared.binding.pixelDigest, /^[a-f0-9]{64}$/);
  assert.deepEqual(await app.approved("press", { window, observation: controls.observation, control: [0] }), app.state.effect);
  assert.deepEqual(app.requests.find(item => item.operation === "press").control, control);
  app.state.now += 31_000;
  await assert.rejects(app.approved("click", click), /stale_target/);
  assert.ok(!app.requests.some(request => request.operation === "click"));
});

test("navigation binds the exact named bundle, installed identity, current process and destination", async () => {
  const app = fixture();
  const navigate = app.operation("navigate");
  for (const url of ["http://fixture.invalid/", "https://owner@fixture.invalid/", "file:///tmp/fixture", "https://a\\@b/"]) {
    assert.equal(navigate.schema.safeParse({ app: "Safari", url }).success, false);
  }
  assert.equal(navigate.schema.safeParse({ app: "org.example.Test", url: "https://fixture.invalid/" }).success, false);
  app.state.ambiguous = true;
  await assert.rejects(app.approved("navigate", { app: "Safari", url: "https://fixture.invalid/" }), /app_identity_ambiguous/);
  app.state.ambiguous = false;
  const { descriptor, args, binding } = await app.prepare("navigate", { app: "Safari", url: "https://fixture.invalid/" });
  assert.equal(binding.appIdentity, "a".repeat(64));
  assert.deepEqual(binding.appProcess, { pid: 420, started: 1234 });
  assert.ok(!JSON.stringify(binding).includes("fixture.invalid"));
  await descriptor.run(args, { ...app.context, binding, approval: "owner-approved" });
  const navigation = app.requests.find(request => request.operation === "navigate");
  assert.equal(navigation.app, safari);
  assert.equal(navigation.url, "https://fixture.invalid/");
  assert.equal(navigation.appIdentity, binding.appIdentity);
  assert.deepEqual(navigation.appProcess, binding.appProcess);
});

test("revocation, missing host revalidation and cancellation stop desktop dispatch", async () => {
  const app = fixture();
  const window = await app.select();
  const { descriptor, args, binding } = await app.prepare("key", { window, key: "tab" });
  const consent = { ...app.context, binding, approval: "owner-approved" };
  app.state.approved = false;
  assert.equal((await descriptor.run(args, consent)).reason, "desktop_approval_revoked_or_expired");
  app.state.approved = true;
  assert.equal((await descriptor.run(args, { ...consent, verifyAuthorization: undefined })).reason,
    "desktop_approval_revoked_or_expired");
  const controller = new AbortController();
  const verifyAuthorization = async () => {
    controller.abort();
    return true;
  };
  assert.equal((await descriptor.run(args, { ...consent, signal: controller.signal, verifyAuthorization })).reason,
    "desktop_operation_canceled");
  assert.ok(!app.requests.some(item => item.operation === "key"));
});

test("keyboard approval refuses ambiguous focus and changes within the same window", async () => {
  const app = fixture();
  const window = await app.select();
  for (const [method, input] of [["type", { text: "Fixture content" }], ["key", { key: "return" }]]) {
    const original = "a".repeat(64);
    app.state.focus = original;
    const { descriptor, args, binding } = await app.prepare(method, { window, ...input });
    assert.equal(binding.focusDigest, original);
    const consent = { ...app.context, binding, approval: "owner-approved" };
    app.state.focus = "b".repeat(64);
    const changed = await descriptor.run(args, consent);
    assert.deepEqual(changed, { status: "blocked", reason: "focused_control_changed" });
    assert.equal(app.requests.filter(request => request.operation === method).length, 0);
    app.state.focus = undefined;
    await assert.rejects(app.prepare(method, { window, ...input }), /focused_control_identity_ambiguous/);

    // Focus can also change after host readback and before the helper's final check.
    app.state.focus = original;
    const verifyAuthorization = async () => {
      app.state.focus = "c".repeat(64);
      return true;
    };
    assert.deepEqual(await descriptor.run(args, { ...consent, verifyAuthorization }),
      { status: "blocked", reason: "focused_control_changed" });
    const native = app.requests.find(request => request.operation === method);
    assert.equal(native.focusDigest, original);
    assert.deepEqual(native.target, target);
  }
});
