import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { setImmediate } from "node:timers/promises";
import { test } from "node:test";
import { createRemoteRuntime } from "./remote-runtime.mjs";

const runId = "0887f8a8-d462-43df-bcdf-ef2880f7db08";
const templateId = "h8m1qk7p4d0s6g2j9w3x";
const buildId = "10c9d2bf-22ec-45a4-b0f7-650364edd4ac";
const eventType = "sandbox.lifecycle.created";
const sandboxId = "sandbox-test";
const apiKey = "fixture-provider-key";
const privateValue = 'synthetic-credential \"\\ escaped';
const hash = value => createHash("sha256").update(value).digest("hex");
const frame = value => JSON.stringify(value) + "\n";
const read = (sequence = 1, name = "workspace.read") => ({
  kind: "operation", sequence, name, args: { key: "fixture" },
});
const result = value => ({ kind: "final", value });

function fixture({
  policy = () => true, script, remove = () => true, setup, beforeWrite, actualDomain = "e2b.app",
  launchEvents, sandboxInfo, override = {},
} = {}) {
  const trace = [];
  const inbound = [];
  const guestStdin = Promise.withResolvers();
  let startedAt;
  const client = {
    async create(template, opts) {
      trace.push(["create", template, opts]);
      await setup?.();
      startedAt = new Date();
      return {
        sandboxId,
        sandboxDomain: actualDomain,
        async getInfo(options) {
          trace.push(["sandbox-info", options]);
          return { sandboxId, templateId, startedAt, state: "running", ...sandboxInfo };
        },
        async kill(opts) {
          trace.push(["kill", opts]);
          return remove();
        },
        files: {
          async makeDir(directory, opts) {
            trace.push(["mkdir", directory, opts]);
            return true;
          },
          async write(path, data, opts) {
            trace.push(["write", path, data, opts]);
            await beforeWrite?.(path);
          },
        },
        commands: {
          async run(cmd, options) {
            trace.push(["run", cmd, options]);
            const handle = {
              async sendStdin(data, opts) {
                trace.push(["stdin", data, opts]);
                inbound.push(JSON.parse(data));
                guestStdin.resolve();
              },
              wait: () => done,
            };
            const execute = script ?? (async (stream) => {
              stream.onStderr("guest-only diagnostics");
              const operation = frame(read());
              await stream.onStdout(operation.slice(0, 15));
              await stream.onStdout(operation.slice(15));
              await guestStdin.promise;
              await stream.onStdout(frame(result({ answer: inbound[0].value })));
              return { exitCode: 0 };
            });
            // E2B can deliver a frame before the Promise for its handle resolves.
            const done = execute(options);
            void done.catch(() => {});
            return handle;
          },
        },
      };
    },
  };
  const runtime = createRemoteRuntime({
    apiKey, templateId, buildId,
    authorize: async (request, control) => {
      trace.push(["approve", request, control]);
      return policy(request, control);
    },
    scrub: value => value.replaceAll(privateValue, "[removed]"),
    loadClient: async () => {
      trace.push(["load"]);
      return client;
    },
    fetchProvider: async (url, options) => {
      trace.push(["event-readback", url, options]);
      const event = {
        type: eventType, id: "940c3007-a9ba-4310-8f4a-b1d2b2b7d5b7", timestamp: startedAt.toISOString(),
        sandboxId, sandboxTemplateId: templateId, sandboxBuildId: buildId, sandboxExecutionId: "fixture-execution-id",
      };
      return launchEvents ? launchEvents(event) : Response.json([event]);
    },
    ...override,
  });
  return { runtime, trace, inbound };
}

function request(overrides = {}) {
  return {
    runId,
    language: "typescript",
    source: 'const value: string = await callTool("workspace.read", {}); finish(value);',
    workspace: "/host/never-upload",
    input: { key: "sample" },
    tools: [{ name: "workspace.read" }, { name: "computer_use.click" }],
    onOperation: async ({ sequence }) => ({ kind: "result", sequence, ok: true, value: "approved fixture" }),
    ...overrides,
  };
}

test("an optional remote skill transfers the exact package only after one bundle approval", async () => {
  const template = Buffer.from("fixture template");
  const source = "print('fixture')";
  const options = request({ language: "python", source, input: { args: [] }, tools: [],
    skill: { entry: "check.py", files: new Map([
      ["scripts/check.py", Buffer.from(source)], ["templates/card.txt", template],
    ]) } });
  const denied = fixture({ policy: permit => permit.kind !== "remote.upload" });
  await assert.rejects(denied.runtime.run(options), { code: "remote_not_approved" });
  assert.ok(!denied.trace.some(([event]) => event === "write"));
  const { runtime, trace } = fixture({ script: async stream => {
    await stream.onStdout(frame(result({ summary: "fixture" })));
    return { exitCode: 0 };
  } });
  assert.deepEqual(await runtime.run(options), { summary: "fixture" });
  const uploads = trace.filter(([event, permit]) => event === "approve" && permit.kind === "remote.upload");
  assert.equal(uploads.length, 1);
  assert.match(uploads[0][1].digest, /^[a-f0-9]{64}$/u);
  const write = trace.find(([event, path]) => event === "write" && path.endsWith("/templates/card.txt"));
  assert.deepEqual(Buffer.from(write[2]), template);
  assert.ok(trace.indexOf(uploads[0]) < trace.indexOf(write));
});

test("createRemoteRuntime approves the exact E2B target, files and every reply, and tears down", async () => {
  const { runtime, trace, inbound } = fixture();
  const calls = [];
  const value = await runtime.run(request({
    onOperation: async (op, options) => {
      calls.push([op, options.signal.aborted]);
      return { kind: "result", sequence: op.sequence, ok: true, value: "approved fixture" };
    },
  }));
  assert.deepEqual(value, { answer: "approved fixture" });
  assert.deepEqual(calls, [[read(), false]]);
  assert.deepEqual(inbound, [{ kind: "result", sequence: 1, ok: true, value: "approved fixture" }]);

  assert.equal(trace[0][0], "approve");
  assert.deepEqual(trace[0][1], {
    kind: "remote.create", runId, destination: { provider: "e2b", apiUrl: "https://api.e2b.app", templateId, buildId },
  });
  const [, template, create] = trace.find(event => event[0] === "create");
  assert.equal(template, templateId);
  assert.equal(create.apiKey, apiKey);
  assert.equal(create.allowInternetAccess, false);
  assert.equal(create.debug, false);
  assert.equal(create.retries, 0);
  assert.equal(create.idempotencyKey, runId);
  assert.deepEqual(create.network, { allowPublicTraffic: false, exposeLocalhostPorts: false });
  assert.deepEqual(create.lifecycle, { onTimeout: "kill", autoResume: false });
  for (const disallowed of ["mcp", "envs", "iam", "volumeMounts", "headers", "metadata"]) {
    assert.equal(Object.hasOwn(create, disallowed), false);
  }

  assert.deepEqual(trace.slice(0, 6).map(([event]) => event), ["approve", "load", "create", "sandbox-info", "event-readback", "mkdir"]);
  const [, url, readbackOptions] = trace.find(([event]) => event === "event-readback");
  assert.equal(url, `https://api.e2b.app/events/sandboxes/${sandboxId}?types=${eventType}&limit=2`);
  assert.deepEqual(readbackOptions.headers, { Accept: "application/json", "X-API-Key": apiKey });
  assert.equal(readbackOptions.redirect, "error");
  assert.equal(readbackOptions.cache, "no-store");

  const writes = trace.filter(event => event[0] === "write");
  assert.equal(writes.length, 3);
  for (const item of writes) {
    const [, path, data] = item;
    const prior = trace[trace.indexOf(item) - 1][1];
    assert.equal(prior.kind, "remote.upload");
    assert.equal(prior.digest, hash(data));
    assert.equal(prior.bytes, Buffer.byteLength(data));
    assert.deepEqual(prior.destination, { provider: "e2b", apiUrl: "https://api.e2b.app", templateId, buildId, sandboxId, path });
    assert.ok(path.startsWith("/tmp/iphone-agent-harness/"));
    assert.ok(!data.includes("host/never-upload"));
    assert.ok(!data.includes(apiKey));
    assert.ok(!data.includes("computer_use.click"));
  }

  const stdin = trace.find(event => event[0] === "stdin");
  assert.deepEqual(trace[trace.indexOf(stdin) - 1][1], {
    kind: "remote.reply", runId, destination: { provider: "e2b", apiUrl: "https://api.e2b.app", templateId, buildId, sandboxId, sequence: 1 },
    digest: hash(stdin[1]), bytes: Buffer.byteLength(stdin[1]),
  });
  const [, cmd, command] = trace.find(event => event[0] === "run");
  assert.equal(cmd, "node guest-entry.mjs");
  assert.equal(command.stdin, true);
  assert.equal(command.background, true);
  assert.equal(command.user, "user");
  assert.equal(command.retainOutput, false);
  assert.equal(Object.hasOwn(command, "envs"), false);
  const [, cleanup] = trace.at(-1);
  assert.equal(trace.at(-1)[0], "kill");
  assert.equal(cleanup.signal.aborted, false);
});

test("missing E2B readiness or creation approval cannot select another backend", async () => {
  const unconfigured = createRemoteRuntime({
    loadClient() { assert.fail("must not contact a provider"); },
  });
  await assert.rejects(unconfigured.run(request()), { code: "remote_unavailable" });
  const unpinned = fixture({ override: { buildId: undefined } });
  await assert.rejects(unpinned.runtime.run(request()), { code: "remote_unavailable" });
  assert.deepEqual(unpinned.trace, []);

  for (const response of [false, { approved: true }]) {
    const { runtime, trace } = fixture({ policy: () => response });
    await assert.rejects(runtime.run(request()), { code: "remote_not_approved" });
    assert.deepEqual(trace.map(([event]) => event), ["approve"]);
  }
});

test("only fresh provider lifecycle evidence for the exact running build allows source staging", async () => {
  for (const launchEvents of [
    event => Response.json([{ ...event, sandboxBuildId: "b33bd20e-7ebb-470d-8e79-7caa9514ec96" }]),
    event => Response.json([{ ...event, sandboxId: "different-sandbox" }]),
    event => Response.json([{ ...event, sandboxTemplateId: "different-template" }]),
    event => Response.json([{ ...event, timestamp: "2020-11-30T03:00:00Z" }]),
    event => Response.json([{ ...event, sandboxExecutionId: "" }]),
    event => Response.json([{ ...event, type: "sandbox.lifecycle.resumed" }]),
    event => Response.json([event, event]),
    () => Response.json({ buildId }),
    () => new Response("x".repeat(32_769)),
    () => new Response(null, { status: 403 }),
    () => Response.json([]),
  ]) {
    const { runtime, trace } = fixture({ launchEvents, override: { requestTimeoutMs: 40 } });
    await assert.rejects(runtime.run(request()), { code: "remote_build_unverified" });
    assert.equal(trace.some(([event]) => ["mkdir", "write", "run"].includes(event)), false);
    assert.equal(trace.at(-1)[0], "kill");
  }

  const staleInstance = fixture({ sandboxInfo: { startedAt: new Date(0) } });
  await assert.rejects(staleInstance.runtime.run(request()), { code: "remote_build_unverified" });
  assert.deepEqual(staleInstance.trace.map(([event]) => event), ["approve", "load", "create", "sandbox-info", "kill"]);

  let providerReads = 0;
  const eventuallyIndexed = fixture({ launchEvents(event) {
    return Response.json(++providerReads === 1 ? [] : [event]);
  } });
  assert.deepEqual(await eventuallyIndexed.runtime.run(request()), { answer: "approved fixture" });
  assert.equal(providerReads, 2);
});

test("a denied staging transfer sends no bytes for that destination and cleans up", async () => {
  const { runtime, trace } = fixture({ policy: ({ kind }) => kind !== "remote.upload" });
  await assert.rejects(runtime.run(request()), { code: "remote_not_approved" });
  assert.deepEqual(trace.map(([event]) => event), ["approve", "load", "create", "sandbox-info", "event-readback", "mkdir", "approve", "kill"]);
});

test("a denied broker transfer includes the reply digest but does not deliver it", async () => {
  const { runtime, trace, inbound } = fixture({ policy: ({ kind }) => kind !== "remote.reply" });
  await assert.rejects(runtime.run(request()), { code: "remote_not_approved" });
  assert.equal(trace.at(-1)[0], "kill");
  const denied = trace.find(([event, data]) => event === "approve" && data.kind === "remote.reply")[1];
  assert.equal(denied.digest, hash(frame({ kind: "result", sequence: 1, ok: true, value: "approved fixture" })));
  assert.deepEqual(inbound, []);
});

test("escaped known credential in source, inputs, broker replies or result is blocked and never emitted", async () => {
  const escaped = (value, toEscape) => Array.from(value, chr => toEscape(chr.codePointAt(0))).join("");
  const hex = value => escaped(value, code => `\\x${code.toString(16).padStart(2, "0")}`);
  const unicode = value => escaped(value, code => `\\u${code.toString(16).padStart(4, "0")}`);
  const octal = value => escaped(value, code => `\\${code.toString(8).padStart(3, "0")}`);
  for (const input of [
    { source: `finish(${apiKey});` },
    { source: `finish("${privateValue}");` },
    { language: "javascript", source: `finish("${hex(apiKey)}");` },
    { language: "javascript", source: "finish(`" + escaped(privateValue, code => `\\u{${code.toString(16)}}`) + "`);" },
    { language: "typescript", source: `const value: string = ${JSON.stringify(privateValue)}; finish(value);` },
    { language: "typescript", source: `const value: string = '${unicode(apiKey)}'; finish(value);` },
    { language: "python", source: `finish("${hex(privateValue)}")` },
    { language: "python", source: `finish('''${octal(apiKey)}''')` },
    { language: "python", source: `finish(b'${escaped(apiKey, code => `\\${(code + 256).toString(8)}`)}')` },
    { language: "python", source: `finish("${escaped(privateValue, code => `\\U${code.toString(16).padStart(8, "0")}`)}")` },
    { language: "python", source: `finish("${apiKey.slice(0, 4)}\\\n${apiKey.slice(4)}")` },
    { input: { [privateValue]: "sample" } },
  ]) {
    const { runtime, trace } = fixture();
    await assert.rejects(runtime.run(request(input)), { code: "remote_credential" });
    assert.equal(trace.length, 0);
  }

  const namedEscape = fixture();
  await assert.rejects(namedEscape.runtime.run(request({
    language: "python", source: 'finish("\\N{LATIN SMALL LETTER X}")',
  })), { code: "remote_credential_uncheckable" });
  assert.deepEqual(namedEscape.trace, []);

  const { runtime, trace, inbound } = fixture();
  await assert.rejects(runtime.run(request({
    onOperation: async ({ sequence }) => ({ kind: "result", sequence, ok: true, value: { details: [privateValue] } }),
  })), { code: "remote_credential" });
  assert.equal(trace.at(-1)[0], "kill");
  assert.deepEqual(inbound, []);

  const output = fixture({
    script: async options => {
      await options.onStdout(frame(result(privateValue)));
      return { exitCode: 0 };
    },
  });
  await assert.rejects(output.runtime.run(request()), { code: "remote_credential" });
  assert.equal(output.trace.at(-1)[0], "kill");
});

test("remote guest cannot invoke desktop or undisclosed operations", async () => {
  for (const name of ["computer_use.click", "desktop.click", "macos.inspect", "workspace.unknown"]) {
    const { runtime, trace } = fixture({
      script: async options => {
        await options.onStdout(frame(read(1, name)));
        return { exitCode: 0 };
      },
    });
    await assert.rejects(runtime.run(request({
      onOperation() { assert.fail("operation must not reach the broker"); },
    })), { code: "remote_operation_not_allowed" });
    assert.equal(trace.at(-1)[0], "kill");
  }
});

test("an eligible public-browser operation remains a typed broker call without guest egress", async () => {
  const { runtime, trace, inbound } = fixture({
    script: async options => {
      await options.onStdout(frame({
        kind: "operation", sequence: 1, name: "browser.public_page", args: { url: "https://example.com/" },
      }));
      await options.onStdout(frame(result("public result")));
      return { exitCode: 0 };
    },
  });
  const value = await runtime.run(request({
    tools: [{ name: "browser.public_page" }],
    async onOperation({ name, args, sequence }) {
      assert.equal(name, "browser.public_page");
      assert.deepEqual(args, { url: "https://example.com/" });
      return { kind: "result", sequence, ok: true, value: { title: "Fixture" } };
    },
  }));
  assert.equal(value, "public result");
  assert.equal(inbound[0].value.title, "Fixture");
  assert.equal(trace.find(event => event[0] === "create")[2].allowInternetAccess, false);
});

test("invalid frames, sequence mismatches, stderr overflow and missing exit proof never yield a final value", async () => {
  for (const invalid of [
    stream => stream.onStdout("not JSON\n"),
    stream => stream.onStdout(frame(read(2))),
    stream => stream.onStdout(frame({ ...read(), runId })),
    stream => stream.onStdout(frame(result("ok")) + frame(result("extra"))),
    stream => stream.onStdout(frame(result("unterminated")).trimEnd()),
    stream => stream.onStdout("x".repeat(65_537)),
    stream => stream.onStderr("x".repeat(32_769)),
  ]) {
    const { runtime, trace } = fixture({
      script: async options => {
        await invalid(options);
        return { exitCode: 0 };
      },
    });
    await assert.rejects(runtime.run(request()), { code: "remote_protocol" });
    assert.equal(trace.at(-1)[0], "kill");
  }

  for (const exit of [{ exitCode: 1 }, { exitCode: undefined }]) {
    const { runtime } = fixture({
      script: async options => {
        await options.onStdout(frame(result("must not escape")));
        return exit;
      },
    });
    await assert.rejects(runtime.run(request()), { code: "remote_execution" });
  }

  const { runtime, inbound } = fixture();
  await assert.rejects(runtime.run(request({
    onOperation: async () => ({ kind: "result", sequence: 2, ok: true, value: "wrong sequence" }),
  })), { code: "remote_protocol" });
  assert.deepEqual(inbound, []);
});

test("provider failure cannot expose its raw message or return success without cleanup", async () => {
  const unavailable = fixture({ actualDomain: "unexpected.example" });
  await assert.rejects(unavailable.runtime.run(request()), { code: "remote_unavailable" });
  assert.deepEqual(unavailable.trace.map(item => item[0]), ["approve", "load", "create", "kill"]);

  const broken = fixture({ beforeWrite() {
    const error = new Error(apiKey);
    error.name = "RemoteRuntimeError";
    throw error;
  } });
  await assert.rejects(broken.runtime.run(request()), error =>
    error.code === "remote_execution" && !error.message.includes(apiKey));
  assert.equal(broken.trace.at(-1)[0], "kill");

  const cleanupLost = fixture({ remove: () => { throw new Error(apiKey); } });
  await assert.rejects(cleanupLost.runtime.run(request()), error =>
    error.code === "remote_cleanup_unconfirmed" && !error.message.includes(apiKey));

  const alreadyGone = fixture({ remove: () => false });
  assert.deepEqual(await alreadyGone.runtime.run(request()), { answer: "approved fixture" });
});

test("cancel during setup or command wait kills an owned sandbox with a fresh signal", async () => {
  const controller = new AbortController();
  const creation = fixture({
    setup() {
      controller.abort();
    },
  });
  await assert.rejects(creation.runtime.run(request({ signal: controller.signal })), { code: "remote_stopped" });
  assert.deepEqual(creation.trace.map(item => item[0]), ["approve", "load", "create", "kill"]);

  const cancellation = new AbortController();
  const started = Promise.withResolvers();
  const running = fixture({
    script(options) {
      started.resolve(options);
      return new Promise(() => {});
    },
  });
  const outcome = running.runtime.run(request({ signal: cancellation.signal }));
  const { signal } = await started.promise;
  cancellation.abort();
  await assert.rejects(outcome, { code: "remote_stopped" });
  assert.equal(signal.aborted, true);
  const [, cleanup] = running.trace.at(-1);
  assert.equal(running.trace.at(-1)[0], "kill");
  assert.equal(cleanup.signal.aborted, false);
});

test("abort during stalled approval does not leak a reply or start another effect", async () => {
  const requested = Promise.withResolvers();
  const controller = new AbortController();
  const { runtime, trace, inbound } = fixture({
    policy({ kind }, { signal }) {
      if (kind === "remote.reply") {
        requested.resolve(signal);
        return new Promise(() => {});
      }
      return true;
    },
  });
  const outcome = runtime.run(request({ signal: controller.signal }));
  const signal = await requested.promise;
  controller.abort();
  await assert.rejects(outcome, { code: "remote_stopped" });
  assert.equal(signal.aborted, true);
  await setImmediate();
  assert.deepEqual(inbound, []);
  assert.equal(trace.at(-1)[0], "kill");
});

test("an owner decision can outlive the compute window and resume the exact pending remote operation", async () => {
  const decision = Promise.withResolvers();
  const reachedDecision = Promise.withResolvers();
  const { runtime, trace, inbound } = fixture({
    policy({ kind }) {
      if (kind !== "remote.reply") return true;
      reachedDecision.resolve();
      return decision.promise;
    },
    override: { timeoutMs: 50, sessionTimeoutMs: 2_000 },
  });
  const outcome = runtime.run(request());
  void outcome.catch(() => {});
  await reachedDecision.promise;
  await new Promise(resolve => setTimeout(resolve, 100));
  assert.equal(trace.some(([event]) => event === "kill" || event === "stdin"), false);
  decision.resolve(true);
  assert.deepEqual(await outcome, { answer: "approved fixture" });
  assert.deepEqual(inbound.map(item => item.sequence), [1]);
  assert.equal(trace.find(event => event[0] === "run")[2].timeoutMs, 2_000);
  assert.equal(trace.at(-1)[0], "kill");
});

test("the absolute owned session still expires during an outstanding approval", async () => {
  const { runtime, trace, inbound } = fixture({
    override: { timeoutMs: 15, sessionTimeoutMs: 90 },
    policy({ kind }) {
      return kind === "remote.reply" ? new Promise(() => {}) : true;
    },
  });
  await assert.rejects(runtime.run(request()), { code: "remote_stopped" });
  assert.deepEqual(inbound, []);
  assert.equal(trace.at(-1)[0], "kill");
});

test("a provider cleanup that never resolves is bounded and cannot yield a successful result", async () => {
  const { runtime, trace } = fixture({
    override: { requestTimeoutMs: 20 },
    remove: () => new Promise(() => {}),
  });
  await assert.rejects(runtime.run(request()), { code: "remote_cleanup_unconfirmed" });
  assert.equal(trace.at(-1)[0], "kill");
  assert.equal(trace.at(-1)[1].signal.aborted, true);
});
