import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { randomUUID } from "node:crypto";
import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { createLocalProfile } from "./local-profile.mjs";
import { createLocalRuntime } from "./local-runtime.mjs";

const mac = { skip: process.platform !== "darwin" };
const request = (source, rest) => ({ runId: randomUUID(), language: "javascript", source, ...rest });
const respond = (operation, value) => ({ kind: "result", sequence: operation.sequence, ok: true, value });

async function workspace(t) {
  const path = await mkdtemp(join(tmpdir(), "iphone-local-fixture-"));
  t.after(() => rm(path, { recursive: true, force: true }));
  return path;
}

test("createLocalProfile is default-deny with only the selected runtime and workspace writable", () => {
  const paths = {
    executable: "/opt/homebrew/Cellar/node@24/24.2.0/bin/node",
    stage: "/private/tmp/run/stage",
    scratch: "/private/tmp/run/work",
    libraries: ["/opt/homebrew/Cellar/libuv/1.53.0/lib/libuv.dylib"],
    libraryDirs: ["/opt/homebrew/Cellar/libuv/1.53.0/lib"],
  };
  const profile = createLocalProfile(paths);
  assert.match(profile, /\(deny default\)/u);
  assert.doesNotMatch(profile, /\(allow sysctl-read\)/u);
  assert.match(profile, /\(deny process-info\*\)/u);
  assert.match(profile, /\(allow process-info\* \(target self\)\)/u);
  assert.match(profile, /\(import "dyld-support.sb"\)/u);
  assert.doesNotMatch(profile, /"system.sb"|\(subpath "\/System"\)|\(subpath "\/opt\/homebrew"\)/u);
  for (const capability of ["process-fork", "mach-lookup", "mach-register", "appleevent-send", "network*"]) {
    assert.ok(profile.includes(`(deny ${capability})`), capability);
  }
  assert.ok(profile.includes(`(allow process-exec (literal "${paths.executable}"))`));
  assert.ok(profile.includes(`(allow file-write* (subpath "${paths.scratch}") (literal "/dev/null"))`));
  assert.throws(() => createLocalProfile({ ...paths, scratch: '/private/tmp/w"\n(allow default)' }), TypeError);
});

test("createLocalRuntime refuses unsupported platforms without executing code", { skip: process.platform === "darwin" }, async () => {
  await assert.rejects(createLocalRuntime().run(request("finish(42)")), { code: "LOCAL_UNAVAILABLE" });
});

test("local runtime returns bounded results for JS, TS and isolated Python with SQLite", mac, async t => {
  const root = await workspace(t);
  const runtime = createLocalRuntime();
  const scripts = [
    ["javascript", "finish({language:'javascript', answer:40 + 2})"],
    ["typescript", "const answer: number = 40 + 2; finish({language:'typescript', answer})"],
    ["python", 'import sqlite3\nwith sqlite3.connect(":memory:") as db:\n    finish({"language":"python", "answer":db.execute("select 42").fetchone()[0]})'],
  ];
  for (const [language, source] of scripts) {
    assert.deepEqual(await runtime.run(request(source, { language, workspace: root })), { language, answer: 42 });
  }
  assert.deepEqual(await readdir(root), []);
});

test("guest can use its work directory and cannot access sibling data, links, host state or raw sockets", mac, async t => {
  const root = await workspace(t);
  const outside = join(root, "synthetic-owner-data");
  await writeFile(outside, "disposable canary");
  const socketRoot = await workspace(t);
  const socketPath = join(socketRoot, "fixture.sock");
  let directConnections = 0;
  const server = createServer(connection => { directConnections++; connection.end(); });
  await new Promise((resolve, reject) => server.once("error", reject).listen(socketPath, resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));

  const key = "IPHONE_AGENT_LOCAL_SYNTHETIC_FIXTURE";
  const previous = process.env[key];
  process.env[key] = "unused synthetic value";
  t.after(() => {
    if (previous === undefined) delete process.env[key];
    else process.env[key] = previous;
  });
  const runtime = createLocalRuntime();
  const result = await runtime.run(request(`
    import { readFileSync, writeFileSync, symlinkSync } from "node:fs";
    import { connect } from "node:net";
    import { spawnSync } from "node:child_process";
    function denied(fn) {
      try { fn(); return false; }
      catch (error) { return ["EACCES", "EPERM"].includes(error.code); }
    }
    symlinkSync(input.outside, "link");
    writeFileSync("local", "ok");
    const socketDenied = await new Promise(resolve => {
      const socket = connect(input.socketPath);
      socket.on("error", error => resolve(["EACCES","EPERM"].includes(error.code)));
      socket.on("connect", () => { socket.destroy(); resolve(false); });
    });
    finish({
      local: readFileSync("local","utf8"),
      siblingRead: denied(() => readFileSync(input.outside)),
      siblingWrite: denied(() => writeFileSync(input.outside,"changed")),
      linkRead: denied(() => readFileSync("link")),
      linkWrite: denied(() => writeFileSync("link","changed")),
      editScript: denied(() => writeFileSync(new URL("program.mjs", import.meta.url), "changed")),
      child: !!spawnSync("/bin/sh",["-c","exit 0"]).error,
      osascript: !!spawnSync("/usr/bin/osascript",["-e","return 1"]).error,
      inherited: Object.hasOwn(process.env, input.key),
      socketDenied,
    });
  `, { workspace: root, input: { outside, socketPath, key } }));
  assert.deepEqual(result, {
    local: "ok", siblingRead: true, siblingWrite: true, linkRead: true, linkWrite: true,
    editScript: true, child: true, osascript: true, inherited: false, socketDenied: true,
  });
  assert.equal(directConnections, 0);
  assert.equal(await readFile(outside, "utf8"), "disposable canary");
  assert.deepEqual(await readdir(root), ["synthetic-owner-data"]);
});

test("checked host operations run in sequence and preserve broker error and result envelopes", mac, async t => {
  const root = await workspace(t);
  const runtime = createLocalRuntime();
  const received = [];
  const result = await runtime.run(request(`
    const first = await callTool("workspace.read", {id: input});
    let denied = false;
    try { await callTool("workspace.read", {id: first.next}); } catch { denied = true; }
    const third = await callTool("workspace.read", {id: "final"});
    finish({denied, value: third.value});
  `, {
    workspace: root, input: "start", tools: [{ name: "workspace.read" }],
    onOperation: async (operation, { signal }) => {
      assert.equal(signal.aborted, false);
      received.push(operation.args.id);
      if (operation.args.id === "blocked") {
        return { kind: "result", sequence: operation.sequence, ok: false, error: "Denied by the host." };
      }
      return respond(operation, { next: "blocked", value: 42 });
    },
  }));
  assert.deepEqual(received, ["start", "blocked", "final"]);
  assert.deepEqual(result, { denied: true, value: 42 });
});

test("forged identity, unknown names, mismatched replies and late frames stop the local broker", mac, async t => {
  const runtime = createLocalRuntime();
  const root = await workspace(t);
  let hostCalls = 0;
  const cases = [
    ['{"kind":"operation","sequence":1,"name":"workspace.read","args":{},"actor":"somebody-else"}', 0],
    ['{"kind":"operation","sequence":1,"name":"unknown","args":{}}', 0],
    ['{"kind":"operation","sequence":2,"name":"workspace.read","args":{}}', 0],
    ['{"kind":"final","value":1}\n{"kind":"operation","sequence":1,"name":"workspace.read","args":{}}', 0],
    ['{"kind":"operation","sequence":1,"name":"workspace.read","args":{}}', 1],
  ];
  for (const [packet, expectedCalls] of cases) {
    hostCalls = 0;
    const source = `import {writeSync} from "node:fs"; writeSync(1, ${JSON.stringify(packet + "\n")}); await new Promise(resolve => setTimeout(resolve, 500));`;
    await assert.rejects(runtime.run(request(source, {
      workspace: root, tools: [{ name: "workspace.read" }],
      onOperation: async operation => { hostCalls++; return { ...respond(operation, null), sequence: 2 }; },
    })), { code: "LOCAL_PROTOCOL" });
    assert.equal(hostCalls, expectedCalls);
  }
  assert.deepEqual(await readdir(root), []);
});

test("large raw output and incomplete runs leave no accepted final value", mac, async t => {
  const runtime = createLocalRuntime();
  const root = await workspace(t);
  for (const [source, code] of [
    ['process.stderr.write("x".repeat(70_000)); finish(42)', "LOCAL_RESOURCE"],
    ['import {writeSync} from "node:fs"; writeSync(1,"x".repeat(70_000)); finish(42)', "LOCAL_PROTOCOL"],
    ['finish(42); throw Error("private diagnostics")', "LOCAL_EXECUTION_FAILED"],
    ['import {writeSync} from "node:fs"; writeSync(1,\'{"kind":"final","value":42}\'); process.exit(0)', "LOCAL_PROTOCOL"],
  ]) {
    await assert.rejects(runtime.run(request(source, { workspace: root })), { code });
  }
  assert.deepEqual(await readdir(root), []);
});

test("protected host wait pauses compute budget but cancels when its own deadline elapses", mac, async t => {
  const root = await workspace(t);
  const source = 'finish(await callTool("workspace.read", {}))';
  const options = { workspace: root, tools: [{ name: "workspace.read" }] };
  const runtime = createLocalRuntime({ timeoutMs: 220, operationTimeoutMs: 1500 });
  const result = await runtime.run(request(source, { ...options,
    onOperation: async operation => { await delay(320); return respond(operation, 42); },
  }));
  assert.equal(result, 42);

  let signalled = false;
  const expires = createLocalRuntime({ timeoutMs: 1000, operationTimeoutMs: 100 });
  await assert.rejects(expires.run(request(source, { ...options,
    onOperation: (_operation, { signal }) => new Promise(resolve => {
      signal.addEventListener("abort", () => { signalled = true; resolve(null); }, { once: true });
    }),
  })), { code: "LOCAL_TIMEOUT" });
  assert.equal(signalled, true);
  assert.deepEqual(await readdir(root), []);
});

test("timeout and abort terminate the run and drain its workspace before resolving", mac, async t => {
  const root = await workspace(t);
  const runtime = createLocalRuntime({ timeoutMs: 500, maxConcurrent: 1 });
  await assert.rejects(runtime.run(request("while (true) {}", { workspace: root })), { code: "LOCAL_TIMEOUT" });
  assert.deepEqual(await readdir(root), []);

  const abort = new AbortController();
  const started = Promise.withResolvers();
  const job = runtime.run(request('finish(await callTool("workspace.read", {}))', {
    workspace: root, signal: abort.signal, tools: [{ name: "workspace.read" }],
    onOperation: (_operation, { signal }) => new Promise(resolve => {
      signal.addEventListener("abort", () => resolve(null), { once: true });
      started.resolve();
    }),
  }));
  await started.promise;
  await assert.rejects(runtime.run(request("finish(42)", { workspace: root })), { code: "LOCAL_BUSY" });
  abort.abort();
  await assert.rejects(job, { code: "LOCAL_CANCELLED" });
  assert.deepEqual(await readdir(root), []);
});

test("cleanup removes restricted guest directories without following symlinks", mac, async t => {
  const root = await workspace(t);
  const canary = join(root, "outside");
  await writeFile(canary, "unchanged", { mode: 0o600 });
  const result = await createLocalRuntime().run(request(`
    import { mkdirSync, writeFileSync, chmodSync, symlinkSync } from "node:fs";
    mkdirSync("sealed");
    writeFileSync("sealed/file", "scratch");
    symlinkSync(input, "sealed/outside");
    chmodSync("sealed", 0);
    finish(true);
  `, { workspace: root, input: canary }));
  assert.equal(result, true);
  assert.deepEqual(await readdir(root), ["outside"]);
  assert.equal(await readFile(canary, "utf8"), "unchanged");
});


test("local sandbox cannot inspect another process's synthetic arguments or environment", mac, async t => {
  const companion = spawn(process.execPath, ["-e", "setTimeout(() => {}, 8000)", "disposable-synthetic-argument"], {
    env: { HARNESS_SYNTHETIC_CANARY: "disposable-fixture" }, stdio: "ignore",
  });
  const exited = once(companion, "close");
  t.after(async () => { companion.kill(); await exited; });
  await once(companion, "spawn");
  const source = `
import ctypes
import errno

libc = ctypes.CDLL(None, use_errno=True)
# CTL_KERN, KERN_PROCARGS2, and the fixture process.
mib = (ctypes.c_int * 3)(1, 49, input["pid"])
buffer = ctypes.create_string_buffer(32768)
size = ctypes.c_size_t(len(buffer))
status = libc.sysctl(mib, len(mib), buffer, ctypes.byref(size), None, 0)
finish(status != 0 and ctypes.get_errno() in (errno.EPERM, errno.EACCES))
`;
  assert.equal(await createLocalRuntime().run(request(source, {
    language: "python", input: { pid: companion.pid },
  })), true);
});
