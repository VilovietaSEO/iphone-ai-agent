import { spawn } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { isAbsolute } from "node:path";
import { z } from "zod";
import { canUseConsole } from "../imessage/desktop-session.mjs";
import { HarnessOperationBlocked } from "./broker.mjs";
import { actorSchema, maximumArtifactBytes, runIdSchema } from "./run-contract.mjs";

const browsers = new Map([
  ["safari", "com.apple.Safari"],
  ["chrome", "com.google.Chrome"],
  ["opera", "com.operasoftware.Opera"],
  ["opera gx", "com.operasoftware.OperaGX"],
]);
export const browserAliases = Object.freeze([...browsers.keys()]);
const browserBundleIds = new Set(browsers.values());
export const browserBundle = name => typeof name === "string"
  ? browsers.get(name.trim().toLowerCase()) ?? (browserBundleIds.has(name) ? name : undefined) : undefined;
const browserControlDepth = 16;
const bundleIdSchema = z.string().max(180).regex(/^[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+$/u);
const appSchema = z.string().trim().transform(value => browsers.get(value.toLowerCase()) ?? value)
  .pipe(bundleIdSchema);
const browserSchema = appSchema.refine(value => browserBundleIds.has(value), "Choose a named browser");
const httpsSchema = z.string().max(2048).refine(value => {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password && !/[\s\\]/u.test(value);
  } catch {
    return false;
  }
}, "Choose an HTTPS URL without user information");
const selectionSchema = z.strictObject({ window: z.uuid() });
const element = z.array(z.number().int().min(0).max(15)).max(browserControlDepth);
const targetSchema = z.strictObject({
  bundle: bundleIdSchema,
  pid: z.number().int().positive(),
  started: z.number().positive(),
  window: z.number().int().positive().max(0xffffffff),
  bounds: z.tuple([z.number(), z.number(), z.number().positive(), z.number().positive()]),
});
const controlSchema = z.strictObject({
  path: element, role: z.string().max(100), press: z.boolean(),
  title: z.string().max(200).optional(), label: z.string().max(200).optional(),
  bounds: targetSchema.shape.bounds.optional(),
});
const inventorySchema = z.strictObject({
  bundle: bundleIdSchema, installed: z.boolean(), runningInSession: z.boolean(), usableInSession: z.boolean(),
  frontmost: z.boolean(), ambiguous: z.boolean(),
  identity: z.string().regex(/^[a-f0-9]{64}$/u).optional(),
  process: z.strictObject({ pid: z.number().int().positive(), started: z.number().positive() }).nullable(),
});
const sessionSchema = z.strictObject({ epoch: z.string().min(1).max(150), ax: z.boolean(), capture: z.boolean() });
const nativeResultSchema = z.discriminatedUnion("status", [
  z.object({ status: z.literal("confirmed"), value: z.unknown() }),
  z.object({ status: z.literal("blocked"), reason: z.string().min(1).max(150) }),
  z.object({ status: z.literal("unknown"), reason: z.string().min(1).max(150) }),
]);
const desktopOperations = [
  ["inventory", "Check installation and session availability for named apps.", z.strictObject({
    apps: z.array(appSchema).min(1).max(12),
  }), "read"],
  ["windows", "Find currently visible windows in one named application.", z.strictObject({ app: appSchema }), "read"],
  ["observe", "Read bounded accessibility metadata in a selected window. If pageAccessibilityExposed is false, this observation did not reach the browser page. Use another eligible read if needed.", selectionSchema, "read", "ax"],
  ["screenshot", "Capture a selected window as a private local artifact.", selectionSchema, "artifact", "capture"],
  ["open", "Open or activate a named app.", z.strictObject({ app: appSchema }), "desktop"],
  ["navigate", "Open a specific HTTPS URL in a named browser.", z.strictObject({
    app: browserSchema, url: httpsSchema,
  }), "desktop", "ax"],
  ["press", "Press an accessible control from a fresh window observation.", selectionSchema.extend({
    observation: z.uuid(), control: element,
  }), "desktop", "ax"],
  ["click", "Click window-relative points from a fresh screenshot.", selectionSchema.extend({
    observation: z.uuid(), x: z.number().int().min(0).max(16384), y: z.number().int().min(0).max(16384),
  }), "desktop", "click"],
  ["key", "Press one supported key in a selected focused window.", selectionSchema.extend({
    key: z.enum(["return", "tab", "escape", "left", "right", "up", "down", "delete"]),
  }), "desktop", "ax"],
  ["type", "Type bounded text into the current editable control in a selected focused window.",
    selectionSchema.extend({ text: z.string().min(1).max(512).regex(/^[^\u0000-\u001f\u007f]+$/u) }), "desktop", "ax"],
];

function nativeHelper(helperPath, request) {
  return new Promise((resolve, reject) => {
    if (!helperPath || !isAbsolute(helperPath)) {
      reject(new Error("Desktop helper is unavailable"));
      return;
    }
    const child = spawn(helperPath, [], { shell: false, env: {}, stdio: ["pipe", "pipe", "ignore"] });
    const chunks = [];
    let bytes = 0;
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      reject(new Error("Desktop helper timed out"));
    }, 8000);
    child.stdin.on("error", () => {});
    child.on("error", error => {
      clearTimeout(timer);
      reject(error);
    });
    child.stdout.on("data", chunk => {
      bytes += chunk.length;
      if (bytes > Math.ceil(maximumArtifactBytes * 4 / 3) + 16384) {
        child.kill("SIGKILL");
        reject(new Error("Desktop helper response exceeded its bound"));
      } else {
        chunks.push(chunk);
      }
    });
    child.on("close", code => {
      clearTimeout(timer);
      try {
        if (code !== 0) throw new Error("Desktop helper did not return a result");
        resolve(JSON.parse(Buffer.concat(chunks).toString("utf8")));
      } catch (error) {
        reject(error);
      }
    });
    child.stdin.end(JSON.stringify(request));
  });
}

function failure(reason, status = "blocked") {
  return { status, reason };
}

const lifetime = 120_000;
const observationLifetime = 30_000;
const consent = new Set(["owner-approved", "session-approved"]);
const digest = value => createHash("sha256").update(value).digest("hex");

export function createComputerUse({
  helperPath, helper = request => nativeHelper(helperPath, request), checkConsole = canUseConsole,
  effectiveUid = () => process.geteuid?.(),
  writeArtifact, now = Date.now,
} = {}) {
  const handles = new Map();
  let queue = Promise.resolve();

  async function invoke(request) {
    return nativeResultSchema.parse(await helper(request));
  }

  async function session(capability) {
    const uid = effectiveUid();
    try {
      if (!Number.isSafeInteger(uid) || uid <= 0 || !await checkConsole({ uid })) {
        return failure("owner_console_unavailable");
      }
      const status = await invoke({ operation: "status" });
      if (status.status !== "confirmed") return status;
      const current = sessionSchema.parse(status.value);
      if ((capability === "ax" || capability === "click") && !current.ax) return failure("accessibility_required");
      if ((capability === "capture" || capability === "click") && !current.capture) return failure("screen_recording_required");
      return current;
    } catch {
      return failure("desktop_helper_unavailable");
    }
  }

  function identity(context) {
    if (context.backend !== "local") throw new Error("Desktop operations require the local backend");
    const actor = actorSchema.parse(context.actor);
    return { actor, runId: runIdSchema.parse(context.runId), owner: JSON.stringify(actor) };
  }

  function remember(record, ttl = lifetime) {
    const time = now();
    for (const [id, handle] of handles) {
      if (handle.until <= time) handles.delete(id);
    }
    if (handles.size >= 512) handles.delete(handles.keys().next().value);
    const id = randomUUID();
    handles.set(id, { ...record, until: time + ttl });
    return id;
  }

  function readHandle(id, identity, epoch, kind) {
    const handle = handles.get(id);
    if (handle?.kind !== kind || handle.until <= now() || handle.epoch !== epoch ||
        handle.owner !== identity.owner || handle.runId !== identity.runId) return undefined;
    return handle;
  }

  function serial(work) {
    const turn = queue.then(work);
    queue = turn.catch(() => {});
    return turn;
  }

  function desktopBinding(method, args, id, current) {
    const binding = {
      epoch: current.epoch, actor: id.actor, runId: id.runId, argumentsDigest: digest(JSON.stringify([method, args])),
    };
    if (args.app) binding.app = args.app;
    if (!args.window) return binding;
    const handle = readHandle(args.window, id, current.epoch, "window");
    if (!handle) return undefined;
    binding.target = handle.target;
    if (!args.observation) return binding;
    const kind = method === "press" ? "controls" : "pixels";
    const observed = readHandle(args.observation, id, current.epoch, kind);
    if (!observed || observed.window !== args.window) return undefined;
    if (method === "press") {
      const control = observed.controls.find(item => JSON.stringify(item.path) === JSON.stringify(args.control));
      if (!control?.press) return undefined;
      binding.controlDigest = digest(JSON.stringify(control));
    } else {
      binding.pixelDigest = observed.digest;
    }
    return binding;
  }

  async function keyboardFocus(method, binding) {
    try {
      const result = await invoke({
        operation: "keyboard_focus", epoch: binding.epoch, target: binding.target, editable: method === "type",
      });
      if (result.status !== "confirmed") return result;
      if (typeof result.value !== "string" || !/^[a-f0-9]{64}$/u.test(result.value)) {
        return failure("focused_control_identity_ambiguous");
      }
      return result;
    } catch {
      return failure("focused_control_unavailable");
    }
  }

  return {
    async preflight() {
      const current = await session("ax");
      return current.status ? current : { status: "ready" };
    },
    operations: desktopOperations.map(([method, description, schema, effect, capability]) => ({
      name: `computer.${method}`,
      description,
      schema,
      effect: effect === "desktop" ? "write" : "read",
      approval: "required",
      backends: ["local"],
      allowProceed: false,
      reportsOutcome: true,
      async prepare(args, context) {
        const id = identity(context);
        const current = await session(capability);
        if (current.status) throw new HarnessOperationBlocked(current.reason);
        const binding = desktopBinding(method, args, id, current);
        if (!binding) throw new HarnessOperationBlocked("stale_target");
        if (effect === "desktop" && args.app) {
          const inventory = await invoke({
            operation: "inventory", epoch: current.epoch, apps: [args.app],
          });
          if (inventory.status !== "confirmed") throw new HarnessOperationBlocked(inventory.reason);
          const [app] = z.array(inventorySchema).length(1).parse(inventory.value);
          if (!app.installed) throw new HarnessOperationBlocked("app_not_installed");
          if (app.ambiguous) throw new HarnessOperationBlocked("app_identity_ambiguous");
          if (!app.identity || (app.runningInSession && !app.process)) throw new HarnessOperationBlocked("app_identity_unavailable");
          binding.appIdentity = app.identity;
          binding.appProcess = app.process ?? null;
        }
        if (method === "key" || method === "type") {
          const focus = await keyboardFocus(method, binding);
          if (focus.status !== "confirmed") throw new HarnessOperationBlocked(focus.reason);
          binding.focusDigest = focus.value;
        }
        return binding;
      },
      async run(args, context) {
        const id = identity(context);
        const run = async () => {
          if (context.signal?.aborted) return failure("desktop_operation_canceled");
          const current = await session(capability);
          if (current.status) return current;
          const binding = desktopBinding(method, args, id, current);
          if (!binding) return failure("stale_target");
          let request = { ...args, operation: method, epoch: current.epoch };
          delete request.observation;
          delete request.window;
          if (binding.target) request.target = binding.target;
          if (binding.controlDigest) {
            const observed = readHandle(args.observation, id, current.epoch, "controls");
            request.control = observed?.controls.find(item => digest(JSON.stringify(item)) === binding.controlDigest);
            if (!request.control) return failure("stale_target");
          }
          // Durable receipts canonicalize object key order. Parse the exact actor and
          // target back into the same schema order used for the live observation.
          const approvedActor = actorSchema.safeParse(context.binding?.actor);
          const approvedTarget = targetSchema.optional().safeParse(context.binding?.target);
          const app = binding.app ?? binding.target?.bundle ?? (args.apps?.length === 1 ? args.apps[0] : undefined);
          const approved = consent.has(context.approval) || context.approval === "standing-approved" && browserBundle(app);
          if (!approved || context.binding?.epoch !== current.epoch ||
              !approvedActor.success || JSON.stringify(approvedActor.data) !== id.owner || context.binding.runId !== id.runId ||
              context.binding.argumentsDigest !== binding.argumentsDigest ||
              context.binding.app !== args.app ||
              !approvedTarget.success || JSON.stringify(approvedTarget.data) !== JSON.stringify(binding.target) ||
              context.binding.controlDigest !== binding.controlDigest ||
              context.binding.pixelDigest !== binding.pixelDigest) {
            return failure("desktop_approval_or_target_stale");
          }
          if (effect === "desktop" && args.app) {
            request.appIdentity = context.binding.appIdentity;
            request.appProcess = context.binding.appProcess;
          }
          if (binding.pixelDigest) request.pixelDigest = binding.pixelDigest;
          if (method === "key" || method === "type") {
            const focus = await keyboardFocus(method, binding);
            if (focus.status !== "confirmed") return focus;
            if (focus.value !== context.binding.focusDigest) return failure("focused_control_changed");
            request.focusDigest = context.binding.focusDigest;
          }
          if (method === "screenshot" && !writeArtifact) return failure("desktop_artifact_store_unavailable");
          try {
            if (await context.verifyAuthorization?.() !== true) return failure("desktop_approval_revoked_or_expired");
          } catch {
            return failure("desktop_approval_revoked_or_expired");
          }
          if (context.signal?.aborted) return failure("desktop_operation_canceled");
          try {
            const result = await invoke(request);
            if (result.status !== "confirmed") return result;
            const { value } = result;
            const scope = { runId: id.runId, owner: id.owner, epoch: current.epoch };
            if (method === "windows") {
              return { status: "confirmed", windows: z.array(targetSchema).max(20).parse(value).map(target => {
                return { window: remember({ ...scope, kind: "window", target }), bounds: target.bounds };
              }) };
            }
            if (method === "observe") {
              const browser = browserBundleIds.has(binding.target.bundle);
              const controls = z.array(controlSchema).max(browser ? 48 : 24).parse(value);
              if (!browser && controls.some(control => control.path.length > 4)) return failure("desktop_observation_failed");
              const observation = remember({ ...scope, kind: "controls", window: args.window, controls }, observationLifetime);
              return { status: "confirmed", observation, controls,
                ...(browser ? { pageAccessibilityExposed: controls.some(control => control.role === "AXWebArea") } : {}) };
            }
            if (method === "screenshot") {
              const bytes = Buffer.from(value, "base64");
              if (bytes.length < 24 || bytes.length > maximumArtifactBytes ||
                  bytes.subarray(0, 16).toString("hex") !== "89504e470d0a1a0a0000000d49484452") {
                return failure("invalid_window_capture");
              }
              const width = bytes.readUInt32BE(16);
              const height = bytes.readUInt32BE(20);
              if (!width || width > 1600 || !height || height > 1600) return failure("invalid_window_capture");
              const artifact = await writeArtifact({ actor: id.actor, runId: id.runId, mediaType: "image/png", bytes });
              const observation = remember({
                ...scope, kind: "pixels", window: args.window, digest: digest(bytes),
              }, observationLifetime);
              return { status: "confirmed", artifact, observation, bounds: binding.target.bounds, width, height };
            }
            // App fingerprints are host-only, including paths.
            if (method === "inventory") {
              return { status: "confirmed", apps: z.array(inventorySchema).max(12).parse(value)
                .map(({ identity: _identity, process: _process, ...app }) => app) };
            }
            return result;
          } catch {
            return effect === "desktop" ? failure("desktop_effect_unconfirmed_do_not_retry", "unknown")
              : failure("desktop_observation_failed");
          }
        };
        return effect === "desktop" ? serial(run) : run();
      },
    })),
  };
}
