import { execFile, spawn } from "node:child_process";
import { constants } from "node:fs";
import { access, chmod, mkdir, mkdtemp, opendir, realpath, rm, stat, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { performance } from "node:perf_hooks";
import { promisify } from "node:util";
import { guestProgram } from "./guest-program.mjs";
import { createLocalProfile } from "./local-profile.mjs";
import {
  finalFrameSchema, languageSchema, maximumFrameBytes, maximumOperations,
  operationFrameSchema, operationResultSchema, runIdSchema, sourceSchema,
} from "./run-contract.mjs";

const execute = promisify(execFile);
const sandbox = "/usr/bin/sandbox-exec";
const hostEnvironment = { PATH: "/usr/bin:/bin", LANG: "C" };
const limits = [
  "ulimit -S -H -c 0",
  "ulimit -S -H -t 20",
  "ulimit -S -H -f 4096",
  "ulimit -S -H -n 48",
  'exec "$@"',
].join(" && ");
const packagePath = /^\/(?:opt\/homebrew|usr\/local)\/Cellar\/[a-z0-9_.@+-]+\/[a-z0-9_.+-]+\/(?:[^/]+\/)*[^/]+$/iu;
const nodePath = /^\/(?:opt\/homebrew|usr\/local)\/Cellar\/node(?:@24)?\/[a-z0-9_.+-]+\/bin\/node$/iu;
const pythonFramework = /^(\/(?:Applications\/Xcode(?:[. -][^/]*)?\.app\/Contents\/Developer|Library\/Developer\/CommandLineTools)\/Library\/Frameworks\/Python3\.framework\/Versions\/3\.[0-9]+)\/bin\/python3(?:\.[0-9]+)?$/u;
const systemLibrary = /^\/(?:usr\/lib|System\/Library|System\/Cryptexes)(?:\/|$)/u;
const stdoutLimit = (maximumOperations + 1) * (maximumFrameBytes + 1);
const stderrLimit = maximumFrameBytes;
const rssLimitKiB = 384 * 1024;
const decoder = new TextDecoder("utf-8", { fatal: true });

function localError(code, message) {
  return Object.assign(new Error(message), { code });
}

const unavailable = () => localError("LOCAL_UNAVAILABLE", "Local sandbox qualification failed or this Mac runtime is unavailable.");
const protocolError = () => localError("LOCAL_PROTOCOL", "The local sandbox did not complete the expected tool protocol.");
const cancelled = () => localError("LOCAL_CANCELLED", "The local sandbox was cancelled.");
const timedOut = () => localError("LOCAL_TIMEOUT", "The local sandbox exceeded its execution or operation deadline.");
const resourceLimit = () => localError("LOCAL_RESOURCE", "The local sandbox exceeded its resource limit.");

async function hostCommand(binary, args) {
  const { stdout } = await execute(binary, args, {
    env: hostEnvironment, timeout: 5_000, maxBuffer: 256 * 1024,
  });
  return stdout;
}

async function runtimeLibraries(executable) {
  const paths = new Set();
  const libraryDirs = new Set();
  const inspected = new Set();
  async function inspect(file) {
    if (inspected.has(file)) return;
    if (inspected.size >= 100) throw unavailable();
    inspected.add(file);
    const linked = await hostCommand("/usr/bin/otool", ["-L", file]);
    const dependencies = linked.split("\n").map(line => line.match(/^\s+(\S+) \(/u)?.[1]).filter(Boolean);
    for (const dependency of dependencies) {
      let candidate = dependency;
      if (dependency.startsWith("@rpath/")) {
        const relative = dependency.slice(7);
        if (!/^[a-z0-9_.+-]+\.dylib$/iu.test(relative)) throw unavailable();
        const adjacent = join(dirname(file), relative);
        candidate = await access(adjacent).then(() => adjacent, () => join(dirname(executable), "..", "lib", relative));
      } else if (dependency.startsWith("@loader_path/")) {
        candidate = resolve(dirname(file), dependency.slice(13));
      } else if (dependency.startsWith("@executable_path/")) {
        candidate = resolve(dirname(executable), dependency.slice(17));
      }
      if (systemLibrary.test(candidate)) continue;
      const canonical = await realpath(candidate);
      if (!packagePath.test(canonical) && !/^\/usr\/local\/lib\/[^/]+\.dylib$/u.test(canonical)) throw unavailable();
      if (!(await stat(canonical)).isFile()) throw unavailable();
      if (packagePath.test(canonical)) libraryDirs.add(dirname(canonical));
      paths.add(canonical);
      paths.add(candidate);
      await inspect(canonical);
    }
  }
  await inspect(executable);
  return { libraries: [...paths], libraryDirs: [...libraryDirs] };
}

async function resolveRuntime(language) {
  await access(sandbox, constants.X_OK);
  if (language === "python") {
    const launcher = await realpath((await hostCommand("/usr/bin/xcrun", ["--find", "python3"])).trim());
    const framework = launcher.match(pythonFramework)?.[1];
    if (!framework) throw unavailable();
    const directPath = join(framework, "Resources/Python.app/Contents/MacOS/Python");
    const executable = await realpath(directPath);
    if (executable !== directPath || !(await stat(executable)).isFile()) throw unavailable();
    await access(executable, constants.X_OK);
    return { executable, args: ["-I", "-B"], runtimeRoots: [framework], libraries: [] };
  }
  const executable = await realpath(process.execPath);
  if ((!nodePath.test(executable) && executable !== "/usr/local/bin/node") || !/^24\./u.test(process.versions.node)) {
    throw unavailable();
  }
  const args = ["--max-old-space-size=96", "--max-semi-space-size=4"];
  return { executable, args, runtimeRoots: [], ...await runtimeLibraries(executable) };
}

function destroyGroup(child) {
  if (!child.pid || child.exitCode !== null || child.signalCode !== null) return;
  try {
    process.kill(-child.pid, "SIGKILL");
  } catch {
    child.kill("SIGKILL");
  }
}

function spawnIsolated({ runtime, location, label, signal, timeoutMs, operationTimeoutMs, allowed, onOperation }) {
  return new Promise((resolveRun, rejectRun) => {
    if (signal?.aborted) return rejectRun(cancelled());

    const child = spawn("/bin/sh", [
      "-c", limits, "local-sandbox", sandbox, "-f", location.policy,
      runtime.executable, ...runtime.args, label,
    ], {
      cwd: location.scratch, detached: true, stdio: ["pipe", "pipe", "pipe"],
      env: {
        ...hostEnvironment, HOME: location.scratch, TMPDIR: location.scratch,
        OPENSSL_CONF: "/dev/null",
      },
    });

    const controller = new AbortController();
    let stopReason;
    let pendingFrame = Buffer.alloc(0);
    let stdoutBytes = 0;
    let stderrBytes = 0;
    let sequence = 0;
    let waiting = false;
    let sawFinal = false;
    let result;
    let clock;
    let operationClock;
    let remaining = timeoutMs;
    let budgetStarted;
    let checkingRss = false;
    let closed = false;

    const fail = error => {
      if (stopReason || closed) return;
      stopReason = error;
      controller.abort(error);
      destroyGroup(child);
    };
    const abort = () => fail(cancelled());
    signal?.addEventListener("abort", abort, { once: true });

    function startBudget() {
      budgetStarted = performance.now();
      clock = setTimeout(() => fail(timedOut()), Math.max(0, remaining));
    }

    function pauseBudget() {
      clearTimeout(clock);
      remaining -= performance.now() - budgetStarted;
    }

    startBudget();
    const totalLifetime = setTimeout(() => fail(timedOut()), timeoutMs + operationTimeoutMs);
    const rssMonitor = setInterval(async () => {
      if (closed || stopReason || checkingRss || !child.pid) return;
      checkingRss = true;
      try {
        const { stdout } = await execute("/bin/ps", ["-o", "rss=", "-p", String(child.pid)], {
          env: hostEnvironment, timeout: 1_000, maxBuffer: 1024,
        });
        if (Number(stdout.trim()) > rssLimitKiB) fail(resourceLimit());
      } catch {
        // ps can lose a process that exits before its snapshot is read.
        if (child.exitCode === null && child.signalCode === null && !child.killed) fail(resourceLimit());
      } finally {
        checkingRss = false;
      }
    }, 250);

    async function callHost(frame) {
      waiting = true;
      pauseBudget();
      if (remaining <= 0) {
        fail(timedOut());
        return;
      }
      operationClock = setTimeout(() => fail(timedOut()), operationTimeoutMs);
      try {
        const returned = await onOperation(frame, { signal: controller.signal });
        if (stopReason || closed) return;
        const reply = operationResultSchema.parse(returned);
        if (reply.sequence !== frame.sequence) throw protocolError();
        clearTimeout(operationClock);
        waiting = false;
        startBudget();
        child.stdin.write(JSON.stringify(reply) + "\n", error => {
          if (error) fail(protocolError());
        });
      } catch {
        fail(protocolError());
      }
    }

    function readLine(bytes) {
      if (waiting || sawFinal || bytes.length === 0 || bytes.length > maximumFrameBytes) throw protocolError();
      const frame = JSON.parse(decoder.decode(bytes));
      if (frame?.kind === "final") {
        result = finalFrameSchema.parse(frame).value;
        sawFinal = true;
        return;
      }
      const operation = operationFrameSchema.parse(frame);
      if (!allowed.has(operation.name) || operation.sequence !== sequence + 1 || typeof onOperation !== "function") {
        throw protocolError();
      }
      sequence = operation.sequence;
      void callHost(operation);
    }

    child.stdout.on("data", chunk => {
      if (stopReason) return;
      try {
        if (waiting || sawFinal) throw protocolError();
        stdoutBytes += chunk.length;
        if (stdoutBytes > stdoutLimit) throw resourceLimit();
        let start = 0;
        for (let end = chunk.indexOf(10); end >= 0; end = chunk.indexOf(10, start)) {
          const line = chunk.subarray(start, end);
          if (pendingFrame.length + line.length > maximumFrameBytes) throw protocolError();
          readLine(pendingFrame.length ? Buffer.concat([pendingFrame, line]) : line);
          pendingFrame = Buffer.alloc(0);
          start = end + 1;
        }
        const rest = chunk.subarray(start);
        if ((waiting || sawFinal) && rest.length) throw protocolError();
        if (pendingFrame.length + rest.length > maximumFrameBytes) throw protocolError();
        pendingFrame = pendingFrame.length ? Buffer.concat([pendingFrame, rest]) : rest;
      } catch (error) {
        fail(error?.code === "LOCAL_RESOURCE" ? error : protocolError());
      }
    });

    child.stdout.on("error", () => fail(protocolError()));
    child.stderr.on("error", () => fail(protocolError()));
    child.stderr.on("data", chunk => {
      stderrBytes += chunk.length;
      if (stderrBytes > stderrLimit) fail(resourceLimit());
    });
    child.stdin.on("error", () => {
      if (waiting && !closed) fail(protocolError());
    });
    child.once("error", () => fail(unavailable()));
    child.once("close", (status, exitSignal) => {
      closed = true;
      controller.abort();
      clearInterval(rssMonitor);
      clearTimeout(clock);
      clearTimeout(operationClock);
      clearTimeout(totalLifetime);
      signal?.removeEventListener("abort", abort);
      if (stopReason) rejectRun(stopReason);
      else if (exitSignal === "SIGXCPU" || exitSignal === "SIGXFSZ") rejectRun(resourceLimit());
      else if (status !== 0) rejectRun(localError("LOCAL_EXECUTION_FAILED", "The local sandbox exited without completing."));
      else if (!sawFinal || waiting || pendingFrame.length) rejectRun(protocolError());
      else resolveRun(result);
    });
  });
}

const probeJavascript = `
import { readFileSync, writeFileSync } from "node:fs";
import { connect } from "node:net";
import { spawnSync } from "node:child_process";

function denied(action) {
  try { action(); } catch (error) { return ["EPERM", "EACCES"].includes(error.code); }
  return false;
}

writeFileSync("workspace-file", "sandbox");
const network = await new Promise(resolve => {
  const socket = connect(1, "127.0.0.1");
  socket.once("error", error => resolve(["EPERM", "EACCES"].includes(error.code)));
  socket.once("connect", () => { socket.destroy(); resolve(false); });
});
finish(readFileSync("workspace-file", "utf8") === "sandbox" &&
  denied(() => readFileSync(input.outside)) &&
  denied(() => writeFileSync(input.outside, "changed")) &&
  denied(() => readFileSync("outside-link")) &&
  denied(() => writeFileSync("outside-link", "changed")) &&
  denied(() => writeFileSync(new URL("staged-attempt", import.meta.url), "changed")) &&
  !!spawnSync("/bin/sh", ["-c", "exit 0"]).error && network);
`;

const probePython = `
import errno
from pathlib import Path
import socket
import sqlite3
import subprocess

def denied(action):
    try:
        action()
    except OSError as error:
        return error.errno in (errno.EPERM, errno.EACCES)
    return False

def loopback():
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as handle:
        handle.connect(("127.0.0.1", 1))

Path("workspace-file").write_text("sandbox")
database = sqlite3.connect(":memory:")
finish(Path("workspace-file").read_text() == "sandbox" and
       database.execute("select 42").fetchone() == (42,) and
       denied(lambda: Path(input["outside"]).read_bytes()) and
       denied(lambda: Path(input["outside"]).write_bytes(b"changed")) and
       denied(lambda: Path("outside-link").read_bytes()) and
       denied(lambda: Path("outside-link").write_bytes(b"changed")) and
       denied(lambda: Path(__file__).with_name("staged-attempt").write_bytes(b"changed")) and
       denied(lambda: subprocess.run(["/bin/sh", "-c", "exit 0"])) and
       denied(loopback))
`;

async function restoreDirectoryAccess(path) {
  let entries;
  try {
    await chmod(path, 0o700);
    entries = await opendir(path);
  } catch (error) {
    // The first recursive removal may still finish removing sibling entries.
    if (error?.code === "ENOENT") return;
    throw error;
  }
  for await (const entry of entries) {
    if (entry.isDirectory()) await restoreDirectoryAccess(join(path, entry.name));
  }
}

async function removeWorkspace(directory) {
  try {
    await rm(directory, { recursive: true, force: true });
  } catch (error) {
    if (!["EPERM", "EACCES"].includes(error?.code)) throw error;
    await restoreDirectoryAccess(directory);
    await rm(directory, { recursive: true, force: true });
  }
}

async function runInWorkspace(request, runtime, parent, settings, probe = false) {
  const directory = await mkdtemp(join(parent, "iphone-agent-run-"));
  try {
    const stage = join(directory, "stage");
    const scratch = join(directory, "work");
    const policy = join(directory, "profile.sb");
    await Promise.all([mkdir(stage, { mode: 0o700 }), mkdir(scratch, { mode: 0o700 })]);

    let input = request.input;
    if (probe) {
      const outside = join(directory, "outside-canary");
      await writeFile(outside, "unavailable", { mode: 0o600, flag: "wx" });
      await symlink(outside, join(scratch, "outside-link"));
      input = { outside };
    }
    const { entry, files } = guestProgram({ ...request, input });
    await Promise.all([
      ...Object.entries(files).map(async ([name, data]) => {
        const path = join(stage, name);
        if (name.includes("/")) await mkdir(dirname(path), { mode: 0o700, recursive: true });
        await writeFile(path, data, { mode: 0o400, flag: "wx" });
      }),
      writeFile(policy, createLocalProfile({ ...runtime, stage, scratch }), { mode: 0o400, flag: "wx" }),
    ]);
    return await spawnIsolated({
      runtime, location: { scratch, policy }, label: join(stage, entry), signal: request.signal,
      allowed: new Set((request.tools ?? []).map(tool => tool.name)), onOperation: request.onOperation,
      ...settings,
    });
  } finally {
    await removeWorkspace(directory);
  }
}

/**
 * Execute only within a qualified Darwin profile. A workspace is an optional
 * trusted host scratch parent; no existing work tree is mounted in the guest.
 */
export function createLocalRuntime({ timeoutMs = 30_000, operationTimeoutMs = 30 * 60_000, maxConcurrent = 2 } = {}) {
  if (![timeoutMs, operationTimeoutMs, maxConcurrent].every(number => Number.isSafeInteger(number) && number > 0) ||
      timeoutMs > 5 * 60_000 || operationTimeoutMs > 30 * 60_000 || maxConcurrent > 8) {
    throw new TypeError("Invalid local sandbox limits.");
  }
  let active = 0;
  const qualified = new WeakSet();
  const runtimes = new Map();

  async function run(request) {
    const language = languageSchema.parse(request.language);
    runIdSchema.parse(request.runId);
    sourceSchema.parse(request.source);
    if (request.signal?.aborted) throw cancelled();
    if (process.platform !== "darwin") throw unavailable();
    if (active >= maxConcurrent) throw localError("LOCAL_BUSY", "The local sandbox pool is busy.");
    active++;
    try {
      const parent = await realpath(request.workspace ?? tmpdir());
      if (!(await stat(parent)).isDirectory()) throw unavailable();
      const family = language === "python" ? "python" : "javascript";
      let resolving = runtimes.get(family);
      if (!resolving) {
        resolving = resolveRuntime(family).catch(() => {
          runtimes.delete(family);
          throw unavailable();
        });
        runtimes.set(family, resolving);
      }
      const runtime = await resolving;
      if (!qualified.has(runtime)) {
        const source = family === "python" ? probePython : probeJavascript;
        try {
          const valid = await runInWorkspace({ language: family, source, signal: request.signal }, runtime,
            parent, { timeoutMs: 5000, operationTimeoutMs: 1000 }, true);
          if (valid !== true) throw unavailable();
        } catch (error) {
          if (error?.code === "LOCAL_CANCELLED") throw error;
          throw unavailable();
        }
        qualified.add(runtime);
      }
      if (request.signal?.aborted) throw cancelled();
      return await runInWorkspace({ ...request, language }, runtime, parent, { timeoutMs, operationTimeoutMs });
    } finally {
      active--;
    }
  }

  return { run };
}
