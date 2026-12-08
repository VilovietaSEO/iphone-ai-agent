import { createHash } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { guestProgram } from "./guest-program.mjs";
import {
  finalFrameSchema, maximumFrameBytes, operationFrameSchema, operationResultSchema,
  runCodeSchema, runIdSchema,
} from "./run-contract.mjs";

const provider = "e2b";
const apiUrl = "https://api.e2b.app";
const sandboxDomain = "e2b.app";
const workingDirectory = "/tmp/iphone-agent-harness";
const protocolBudget = 2 * 1024 * 1024;
const diagnosticBudget = 32 * 1024;
const remoteTemplateId = /^[a-z0-9]{20}$/u;
const providerUuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/u;
const createdEventType = "sandbox.lifecycle.created";
const clockSkewMs = 15_000;
const javascriptEscape = /\\(?:\r\n|[\n\r\u2028\u2029]|u\{[0-9a-fA-F]+\}|u[0-9a-fA-F]{4}|x[0-9a-fA-F]{2}|[0-3][0-7]{1,2}|[0-7][0-7]?|[^])/gu;
const pythonEscape = /\\(?:\r\n|[\n\r]|u[0-9a-fA-F]{4}|U[0-9a-fA-F]{8}|x[0-9a-fA-F]{2}|[0-7]{1,3}|N\{[^}\r\n]+\}|[^])/gu;
const simpleEscape = { b: "\b", f: "\f", n: "\n", r: "\r", t: "\t", v: "\v" };
const interpreter = {
  javascript: ["node", "guest-entry.mjs"],
  typescript: ["node", "guest-entry.mjs"],
  python: ["python3", "-I", "-B", "guest-entry.py"],
};

class RemoteRuntimeError extends Error {
  constructor(code, message) {
    super(message);
    this.name = "RemoteRuntimeError";
    this.code = code;
  }
}

const failure = (code, message) => new RemoteRuntimeError(code, message);

const wasStopped = () => failure("remote_stopped", "The remote run was stopped or timed out.");
const badProtocol = () => failure("remote_protocol", "The remote guest sent an invalid or oversized protocol stream.");
const blocked = () => failure("remote_not_approved", "Remote execution or its outbound transfer was not approved.");
const credentialRejected = () => failure("remote_credential", "A credential may be present in the proposed transfer.");
const buildUnverified = () => failure("remote_build_unverified", "E2B did not verify that the running sandbox used the approved build.");
const digest = data => createHash("sha256").update(data).digest("hex");
const isDesktop = name => /^(?:computer(?:_use)?|desktop|macos|screen_capture|app_control)(?:[._]|$)/iu.test(name);

async function defaultClient() {
  if (process.env.E2B_SANDBOX_URL) {
    throw failure("remote_unavailable", "The E2B sandbox URL override must be cleared before using the configured provider.");
  }
  return (await import("e2b")).Sandbox;
}

function decodeSourceEscapes(source, language, octalLimit = Infinity) {
  const python = language === "python";
  return source.replace(python ? pythonEscape : javascriptEscape, match => {
    const escape = match.slice(1);
    if (/^[\n\r\u2028\u2029]/u.test(escape) && (!python || /^[\n\r]/u.test(escape))) return "";
    if (Object.hasOwn(simpleEscape, escape)) return simpleEscape[escape];
    if (/^[0-7]+$/u.test(escape)) return String.fromCodePoint(Number.parseInt(escape, 8) % octalLimit);
    if (/^[uxU]./u.test(escape)) {
      const codePoint = Number.parseInt(escape.startsWith("u{") ? escape.slice(2, -1) : escape.slice(1), 16);
      return codePoint <= 0x10ffff ? String.fromCodePoint(codePoint) : match;
    }
    if (!python || ["\\", "'", '"'].includes(escape)) return escape;
    if (escape === "a") return "\x07";
    if (escape.startsWith("N{")) {
      throw failure("remote_credential_uncheckable", "Named Unicode escapes cannot be checked for credentials before remote transfer.");
    }
    return match;
  });
}

function interruptible(promise, signal) {
  return new Promise((resolve, reject) => {
    const stop = () => reject(signal.reason);
    signal.addEventListener("abort", stop, { once: true });
    Promise.resolve(promise).then(resolve, reject).finally(() => signal.removeEventListener("abort", stop));
    if (signal.aborted) stop();
  });
}

async function readLaunchEvents(fetchProvider, sandboxId, apiKey, signal) {
  const query = new URLSearchParams({ types: createdEventType, limit: "2" });
  const url = `${apiUrl}/events/sandboxes/${sandboxId}?${query}`;
  const response = await fetchProvider(url, {
    headers: { Accept: "application/json", "X-API-Key": apiKey },
    cache: "no-store", redirect: "error", signal,
  });
  if (!response.ok || !response.body) {
    await response.body?.cancel();
    throw buildUnverified();
  }
  let bytes = 0;
  const chunks = [];
  const body = response.body.getReader();
  try {
    while (true) {
      const chunk = await body.read();
      if (chunk.done) break;
      bytes += chunk.value.byteLength;
      if (bytes > diagnosticBudget) throw buildUnverified();
      chunks.push(Buffer.from(chunk.value));
    }
    const events = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    if (!Array.isArray(events) || events.length > 1) throw buildUnverified();
    return events;
  } finally {
    // Do not wait for an unresponsive response stream to acknowledge cancellation.
    void body.cancel().catch(() => {});
  }
}

async function verifyLaunch({ sandbox, templateId, buildId, apiKey, fetchProvider, signal, requestTimeoutMs, launchRequestedAt }) {
  const request = { requestTimeoutMs, signal: AbortSignal.any([signal, AbortSignal.timeout(requestTimeoutMs)]) };
  try {
    const info = await interruptible(sandbox.getInfo(request), request.signal);
    const startedAt = info?.startedAt instanceof Date ? info.startedAt.getTime() : NaN;
    if (info?.sandboxId !== sandbox.sandboxId || info.templateId !== templateId || info.state !== "running" ||
        (info.sandboxDomain && info.sandboxDomain !== sandboxDomain) || !Number.isFinite(startedAt) ||
        startedAt < launchRequestedAt - clockSkewMs || startedAt > Date.now() + clockSkewMs) throw buildUnverified();

    // E2B lifecycle records the running VM's actual build ID. Sandbox.getInfo
    // identifies the sandbox instance, but has no image revision of its own.
    let event;
    while (!event) {
      const events = await interruptible(readLaunchEvents(fetchProvider, sandbox.sandboxId, apiKey, request.signal), request.signal);
      if (events.length) {
        event = events[0];
        break;
      }
      await delay(300, undefined, { signal: request.signal });
    }
    const recordedAt = typeof event?.timestamp === "string" ? Date.parse(event.timestamp) : NaN;
    if (event?.type !== createdEventType || !providerUuid.test(event.id ?? "") ||
        event.sandboxId !== sandbox.sandboxId || event.sandboxTemplateId !== templateId || event.sandboxBuildId !== buildId ||
        typeof event.sandboxExecutionId !== "string" || !event.sandboxExecutionId ||
        !Number.isFinite(recordedAt) || Math.abs(startedAt - recordedAt) > clockSkewMs ||
        recordedAt < launchRequestedAt - clockSkewMs || recordedAt > Date.now() + clockSkewMs) throw buildUnverified();
  } catch {
    signal.throwIfAborted();
    throw buildUnverified();
  }
}

function receiveProtocol({ signal, allowedTools, reply, stop }) {
  let pending = "";
  let outputBytes = 0;
  let stderrBytes = 0;
  let expectedSequence = 1;
  let final;

  function fail(reason) {
    stop(reason);
    throw reason;
  }

  return {
    async stdout(chunk) {
      if (signal.aborted) return;
      if (typeof chunk !== "string") fail(badProtocol());
      outputBytes += Buffer.byteLength(chunk);
      if (outputBytes > protocolBudget) fail(badProtocol());

      let from = 0;
      while (from < chunk.length) {
        const end = chunk.indexOf("\n", from);
        const part = chunk.slice(from, end === -1 ? undefined : end);
        pending += part;
        if (Buffer.byteLength(pending) > maximumFrameBytes) fail(badProtocol());
        if (end === -1) return;

        let frame;
        try {
          frame = JSON.parse(pending);
        } catch {
          fail(badProtocol());
        }
        pending = "";
        if (final) fail(badProtocol());
        const complete = finalFrameSchema.safeParse(frame);
        if (complete.success) {
          final = complete.data;
        } else {
          const operation = operationFrameSchema.safeParse(frame);
          if (!operation.success || operation.data.sequence !== expectedSequence++) fail(badProtocol());
          if (isDesktop(operation.data.name) || !allowedTools.has(operation.data.name)) {
            fail(failure("remote_operation_not_allowed", "The operation is outside this remote run's tool scope."));
          }
          try {
            await reply(operation.data);
          } catch (error) {
            fail(error);
          }
        }
        from = end + 1;
      }
    },
    stderr(chunk) {
      if (signal.aborted) return;
      if (typeof chunk !== "string") fail(badProtocol());
      stderrBytes += Buffer.byteLength(chunk);
      if (stderrBytes > diagnosticBudget) fail(badProtocol());
    },
    result() {
      if (pending || !final) throw badProtocol();
      return final.value;
    },
  };
}

export function createRemoteRuntime({
  apiKey, templateId, buildId, authorize, scrub, loadClient = defaultClient, fetchProvider = globalThis.fetch,
  timeoutMs = 120_000, sessionTimeoutMs = 2_100_000, requestTimeoutMs = 15_000,
} = {}) {
  return {
    async run({ runId, language, source, signal, onOperation, tools = [], input = null, skill }) {
      if (typeof apiKey !== "string" || !apiKey.trim() || !remoteTemplateId.test(templateId ?? "") ||
          !providerUuid.test(buildId ?? "") || typeof fetchProvider !== "function" ||
          typeof authorize !== "function" || typeof scrub !== "function") {
        throw failure("remote_unavailable", "Remote execution needs an E2B credential, an exact template and build, and an approval policy.");
      }
      if (!Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 1_800_000 ||
          !Number.isInteger(sessionTimeoutMs) || sessionTimeoutMs < 1 || sessionTimeoutMs > 3_500_000 ||
          !Number.isInteger(requestTimeoutMs) || requestTimeoutMs < 1 || requestTimeoutMs > 60_000) {
        throw failure("remote_unavailable", "The configured remote execution timeout is invalid.");
      }
      const runIdentity = runIdSchema.parse(runId);
      runCodeSchema.parse({ language, code: source, backend: "remote" });
      const allowed = tools.filter(tool => !isDesktop(tool.name));
      const staged = guestProgram({ language, source, tools: allowed, input, skill });
      const runAbort = new AbortController();
      const sessionTimer = setTimeout(() => runAbort.abort(wasStopped()), sessionTimeoutMs);
      let computeTimer;
      let computeStarted;
      let computeRemaining = timeoutMs;

      function startCompute() {
        if (runAbort.signal.aborted) return;
        computeStarted = performance.now();
        computeTimer = setTimeout(() => runAbort.abort(wasStopped()), computeRemaining);
      }

      function pauseCompute() {
        clearTimeout(computeTimer);
        computeRemaining = Math.max(0, computeRemaining - (performance.now() - computeStarted));
      }
      const stop = () => runAbort.abort(wasStopped());
      const currentSignal = runAbort.signal;
      signal?.addEventListener("abort", stop, { once: true });
      if (signal?.aborted) stop();

      let sandbox;
      const destination = location => ({ provider, apiUrl, templateId, buildId, ...location });
      const allowedTools = new Set(allowed.map(tool => tool.name));

      function assertSafe(value) {
        if (typeof value === "string") {
          if (value.includes(apiKey) || scrub(value) !== value) throw credentialRejected();
        } else if (value && typeof value === "object") {
          for (const [key, child] of Object.entries(value)) {
            assertSafe(key);
            assertSafe(child);
          }
        }
      }

      async function requireApproval(kind, location, data, size = data === undefined ? 0 : Buffer.byteLength(data)) {
        currentSignal.throwIfAborted();
        const approval = await interruptible(authorize({
          kind,
          runId: runIdentity,
          destination: destination(location),
          ...(data === undefined ? {} : { digest: digest(data), bytes: size }),
        }, { signal: currentSignal }), currentSignal);
        currentSignal.throwIfAborted();
        if (approval !== true) throw blocked();
      }

      try {
        currentSignal.throwIfAborted();
        // Check decoded values as well as the exact bytes being staged.
        assertSafe(JSON.parse(staged.files["guest-input.json"]));
        for (const [file, bytes] of Object.entries(staged.files)) {
          assertSafe(file);
          const text = Buffer.isBuffer(bytes) ? bytes.toString("utf8") : bytes;
          assertSafe(text);
          if (/\.py$/u.test(file)) {
            assertSafe(decodeSourceEscapes(text, "python"));
            assertSafe(decodeSourceEscapes(text, "python", 256));
          } else if (/\.[cm]?[jt]s$/u.test(file)) {
            assertSafe(decodeSourceEscapes(text, "javascript"));
          }
        }
        assertSafe(decodeSourceEscapes(source, language));
        if (language === "python" && /\\[4-7][0-7]{2}/u.test(source)) {
          // Python bytes literals retain the low eight bits of wide octal escapes.
          assertSafe(decodeSourceEscapes(source, language, 256));
        }

        await requireApproval("remote.create");
        const client = await interruptible(loadClient(), currentSignal).catch(error => {
          currentSignal.throwIfAborted();
          if (error instanceof RemoteRuntimeError) throw error;
          throw failure("remote_unavailable", "The E2B client could not be loaded.");
        });
        currentSignal.throwIfAborted();
        const launchRequestedAt = Date.now();
        try {
          // Let this bounded creation request return its sandbox ID even if the owner
          // cancels while it is in flight, so the host can still tear that sandbox down.
          sandbox = await client.create(templateId, {
            apiKey, apiUrl, domain: sandboxDomain, debug: false, retries: 0, requestTimeoutMs,
            idempotencyKey: runIdentity,
            timeoutMs: Math.ceil((sessionTimeoutMs + requestTimeoutMs + 30_000) / 1000) * 1000,
            allowInternetAccess: false,
            network: { allowPublicTraffic: false, exposeLocalhostPorts: false },
            lifecycle: { onTimeout: "kill", autoResume: false },
          });
        } catch {
          currentSignal.throwIfAborted();
          throw failure("remote_create_unconfirmed", "E2B did not confirm sandbox creation. Any sandbox it started expires automatically.");
        }

        currentSignal.throwIfAborted();
        if (!/^[a-zA-Z0-9-]{1,128}$/u.test(sandbox?.sandboxId ?? "") || sandbox?.sandboxDomain !== sandboxDomain) {
          throw failure("remote_unavailable", "E2B returned an unexpected sandbox destination.");
        }
        const { sandboxId } = sandbox;
        const activeRequest = { requestTimeoutMs, signal: currentSignal };
        const filesystemRequest = { ...activeRequest, user: "user" };
        await verifyLaunch({ sandbox, templateId, buildId, apiKey, fetchProvider, ...activeRequest, launchRequestedAt });

        const made = await interruptible(sandbox.files.makeDir(workingDirectory, filesystemRequest), currentSignal);
        if (made !== true) throw failure("remote_workspace", "The disposable remote workspace could not be created.");

        const entries = Object.entries(staged.files);
        const directories = new Set([workingDirectory]);
        if (skill) {
          const manifest = entries.map(([name, bytes]) => [name, Buffer.byteLength(bytes), digest(bytes)]);
          const size = manifest.reduce((total, [, bytes]) => total + bytes, 0);
          await requireApproval("remote.upload", { sandboxId, path: workingDirectory }, JSON.stringify(manifest), size);
        }
        async function createDirectory(path) {
          if (directories.has(path)) return;
          const created = await interruptible(sandbox.files.makeDir(path, filesystemRequest), currentSignal);
          if (created !== true) throw failure("remote_workspace", "The disposable remote workspace could not be created.");
          directories.add(path);
        }
        for (const [file, bytes] of entries) {
          const path = `${workingDirectory}/${file}`;
          if (!skill) await requireApproval("remote.upload", { sandboxId, path }, bytes);
          const parts = file.split("/").slice(0, -1);
          let parent = workingDirectory;
          for (const part of parts) {
            parent += "/" + part;
            await createDirectory(parent);
          }
          await interruptible(sandbox.files.write(path, Buffer.isBuffer(bytes) ? Uint8Array.from(bytes).buffer : bytes,
            filesystemRequest), currentSignal);
        }
        const scratch = skill ? `${workingDirectory}/output` : workingDirectory;
        await createDirectory(scratch);

        const commandReady = Promise.withResolvers();
        let replyBytes = 0;
        const protocol = receiveProtocol({
          signal: currentSignal,
          allowedTools,
          stop: error => runAbort.abort(error),
          async reply(frame) {
            currentSignal.throwIfAborted();
            // The guest cannot extend the absolute session. A trusted host call can
            // wait for the owner while this one protocol operation remains held.
            pauseCompute();
            try {
              if (typeof onOperation !== "function") throw badProtocol();
              let result;
              try {
                result = await interruptible(onOperation(frame, { signal: currentSignal }), currentSignal);
              } catch {
                currentSignal.throwIfAborted();
                throw failure("remote_broker", "The host could not complete the remote guest's operation.");
              }

              const parsed = operationResultSchema.safeParse(result);
              if (!parsed.success || parsed.data.sequence !== frame.sequence) throw badProtocol();
              assertSafe(parsed.data);
              const data = JSON.stringify(parsed.data) + "\n";
              assertSafe(data);
              replyBytes += Buffer.byteLength(data);
              if (replyBytes > protocolBudget) throw badProtocol();

              const command = await interruptible(commandReady.promise, currentSignal);
              await requireApproval("remote.reply", { sandboxId, sequence: frame.sequence }, data);
              await interruptible(command.sendStdin(data, activeRequest), currentSignal);
            } finally {
              startCompute();
            }
          },
        });
        startCompute();
        const commandLine = [...interpreter[language].slice(0, -1),
          skill ? `${workingDirectory}/${staged.entry}` : staged.entry];
        const command = await interruptible(sandbox.commands.run(commandLine.join(" "), {
          cwd: scratch,
          shell: ["/bin/sh", "-c"],
          user: "user",
          stdin: true,
          background: true,
          retainOutput: false,
          timeoutMs: sessionTimeoutMs,
          signal: currentSignal,
          onStdout: protocol.stdout,
          onStderr: protocol.stderr,
        }), currentSignal);
        commandReady.resolve(command);
        const exit = await interruptible(command.wait(), currentSignal);
        currentSignal.throwIfAborted();
        if (exit?.exitCode !== 0 || exit?.error) {
          throw failure("remote_execution", "The remote program did not exit successfully.");
        }
        const result = protocol.result();
        assertSafe(result);
        return result;
      } catch (error) {
        currentSignal.throwIfAborted();
        if (error instanceof RemoteRuntimeError) throw error;
        throw failure("remote_execution", "The remote run failed before a final result was confirmed.");
      } finally {
        clearTimeout(computeTimer);
        clearTimeout(sessionTimer);
        signal?.removeEventListener("abort", stop);
        // Stop servicing guest frames before attempting provider-side teardown.
        stop();
        if (sandbox) {
          const cleanup = new AbortController();
          const cleanupTimer = setTimeout(() => cleanup.abort(), requestTimeoutMs);
          try {
            const removed = await interruptible(sandbox.kill({
              requestTimeoutMs, signal: cleanup.signal, retries: 0,
            }), cleanup.signal);
            if (removed !== true && removed !== false) throw Error();
          } catch {
            throw failure("remote_cleanup_unconfirmed", "E2B did not confirm teardown. The sandbox was configured to expire automatically.");
          } finally {
            clearTimeout(cleanupTimer);
          }
        }
      }
    },
  };
}
