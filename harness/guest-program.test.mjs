import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { createInterface } from "node:readline";
import { test } from "node:test";
import { guestProgram } from "./guest-program.mjs";

const tools = [
  { name: "workspace.read", description: "Read the fixture", inputSchema: { type: "object" } },
  { name: "workspace.rows" },
];

async function runGuest(t, settings, answer) {
  const workspace = await mkdtemp(join(tmpdir(), "guest-program-"));
  const { entry, files } = guestProgram(settings);
  t.after(() => rm(workspace, { recursive: true, force: true }));
  await Promise.all(Object.entries(files).map(async ([name, data]) => {
    const target = join(workspace, name);
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, data, { mode: 0o600 });
  }));
  const python = settings.language === "python";
  const child = spawn(python ? "python3" : process.execPath, python ? ["-I", "-B", entry] : [entry], {
    cwd: workspace, stdio: ["pipe", "pipe", "pipe"],
  });
  const timeout = setTimeout(() => child.kill("SIGKILL"), 5000);
  timeout.unref();
  t.after(() => clearTimeout(timeout));
  child.stdin.on("error", error => {
    if (error.code !== "EPIPE") throw error;
  });
  const frames = [];
  const diagnostics = [];
  child.stderr.on("data", chunk => diagnostics.push(chunk));
  const lines = createInterface({ input: child.stdout });
  lines.on("line", line => {
    const frame = JSON.parse(line);
    frames.push(frame);
    if (frame.kind === "operation") answer?.(child.stdin, frame);
  });
  const [exitCode, signal] = await once(child, "close");
  clearTimeout(timeout);
  return { exitCode, signal, frames, diagnostics: Buffer.concat(diagnostics).toString("utf8") };
}

function reply(stream, request, value) {
  stream.write(JSON.stringify({ kind: "result", sequence: request.sequence, ok: true, value }) + "\n");
}

for (const [language, source] of [
  ["javascript", `
    console.log("private diagnostic");
    const target = await callTool(discoverTools()[0].name, { key: input.key });
    const rows = await callTool("workspace.rows", { id: target.id });
    finish(rows.filter(row => row.keep).map(row => row.name));
  `],
  ["typescript", `
    type Row = { keep: boolean, name: string };
    console.log("private diagnostic");
    const target = await callTool(discoverTools()[0].name, { key: input.key });
    const rows: Row[] = await callTool("workspace.rows", { id: target.id });
    finish(rows.filter(row => row.keep).map(row => row.name));
  `],
  ["python", `
print("private diagnostic")
target = callTool(discoverTools()[0]["name"], {"key": input["key"]})
rows = callTool("workspace.rows", {"id": target["id"]})
finish([row["name"] for row in rows if row["keep"]])
  `.trim()],
]) {
  test(`guestProgram ${language} filters host data inside the guest and reserves stdout for frames`, async t => {
    const result = await runGuest(t, { language, source, tools, input: { key: "fixture" } }, (stream, frame) => {
      if (frame.sequence === 1) {
        const response = JSON.stringify({ kind: "result", sequence: 1, ok: true, value: { id: "scoped" } }) + "\n";
        stream.write(response.slice(0, 15));
        stream.write(response.slice(15));
      } else {
        reply(stream, frame, [
          { name: "private intermediate", keep: false, data: "long".repeat(4096) },
          { name: "retained é", keep: true },
        ]);
      }
    });
    assert.equal(result.exitCode, 0, result.diagnostics);
    assert.equal(result.signal, null, "the guest exits even if the host keeps stdin open");
    assert.deepEqual(result.frames, [
      { kind: "operation", sequence: 1, name: "workspace.read", args: { key: "fixture" } },
      { kind: "operation", sequence: 2, name: "workspace.rows", args: { id: "scoped" } },
      { kind: "final", value: ["retained é"] },
    ]);
    assert.match(result.diagnostics, /private diagnostic/);
  });
}

for (const [language, source] of [
  ["javascript", `
    let denied = false;
    try { await callTool("workspace.write"); } catch { denied = true; }
    if (!denied) throw Error("Unavailable operation was accepted");
    denied = false;
    try { await callTool("workspace.read", { junk: "é".repeat(40_000) }); } catch { denied = true; }
    if (!denied) throw Error("Oversized operation was accepted");
    try { await callTool("workspace.read"); } catch (error) { finish({ denied: error.message }); }
  `],
  ["python", `
try:
    callTool("workspace.write")
except ValueError:
    pass
else:
    raise AssertionError("Unavailable operation was accepted")
try:
    callTool("workspace.read", {"junk": "é" * 40_000})
except ValueError:
    pass
else:
    raise AssertionError("Oversized operation was accepted")
try:
    callTool("workspace.read")
except RuntimeError as error:
    finish({"denied": str(error)})
  `.trim()],
]) {
  test(`guestProgram ${language} does not send unavailable or oversized requests and handles a valid denial`, async t => {
    const result = await runGuest(t, { language, source, tools }, (stream, frame) => {
      stream.write(JSON.stringify({ kind: "result", sequence: frame.sequence, ok: false, error: "declined" }) + "\n");
    });
    assert.equal(result.exitCode, 0, result.diagnostics);
    assert.deepEqual(result.frames, [
      { kind: "operation", sequence: 1, name: "workspace.read", args: {} },
      { kind: "final", value: { denied: "declined" } },
    ]);
  });
}

for (const [label, writeResponse] of [
  ["wrong sequence", stream => reply(stream, { sequence: 2 }, null)],
  ["oversized reply", stream => reply(stream, { sequence: 1 }, "too large ".repeat(7_000))],
  ["invalid UTF-8", stream => stream.write(Buffer.from([0xc3, 0x28, 0x0a]))],
  ["closed host transport", stream => stream.end()],
]) {
  test(`guestProgram cannot emit a final result after ${label}`, async t => {
    const result = await runGuest(t, {
      language: "javascript", source: `try { await callTool("workspace.read"); } catch {}
        try { finish("do not emit"); } catch {}`, tools,
    }, writeResponse);
    assert.equal(result.exitCode, 1);
    assert.deepEqual(result.frames, [{ kind: "operation", sequence: 1, name: "workspace.read", args: {} }]);
    assert.match(result.diagnostics, /failed to produce a settled final result/);
  });
}

test("guestProgram does not emit partial or repeated final results", async t => {
  await t.test("duplicate finish", async t => {
    const result = await runGuest(t, { language: "javascript", source: 'finish("first"); finish("second");' });
    assert.equal(result.exitCode, 1);
    assert.deepEqual(result.frames, []);
  });
  await t.test("throw after finish", async t => {
    const result = await runGuest(t, { language: "python", source: 'finish("partial")\nraise RuntimeError("private error")' });
    assert.equal(result.exitCode, 1);
    assert.deepEqual(result.frames, []);
    assert.doesNotMatch(result.diagnostics, /private error/);
  });
});

test("guestProgram keeps files and allowed operation definitions bounded", () => {
  assert.throws(() => guestProgram({ language: "bash", source: "echo bad" }), /guest source/);
  assert.throws(() => guestProgram({ language: "python", source: "", tools: [
    { name: "workspace.read" }, { name: "workspace.read" },
  ] }), /unique/);
  assert.throws(() => guestProgram({ language: "python", source: "", input: "é".repeat(40_000) }), /size limit/);
  assert.throws(() => guestProgram({ language: "python", source: "", input: { invalid: Infinity } }), /JSON values/);
  assert.deepEqual(Object.keys(guestProgram({ language: "typescript", source: "" }).files),
    ["guest-entry.mjs", "program.mts", "guest-input.json"]);
});

test("the Local Browser skill keeps observation, one exact press and readback in one guest", async t => {
  const script = "open-page.mjs";
  const bytes = await readFile(new URL("../skill-packages/local-browser/scripts/" + script, import.meta.url));
  const settings = {
    language: "javascript",
    source: bytes.toString(),
    tools: ["computer.windows", "computer.observe", "computer.open", "computer.press"].map(name => ({ name })),
    input: { args: ["chrome", "Cedar Desk booking test", "Check booking eligibility"] },
    skill: { entry: script, files: new Map([["scripts/" + script, bytes]]) },
  };
  const window = "fixture-window";
  const title = { role: "AXHeading", title: settings.input.args[1] };
  const button = { role: "AXButton", title: settings.input.args[2], press: true, path: [1, 4] };
  const found = { pageAccessibilityExposed: true, observation: "before", controls: [title, button] };
  const result = await runGuest(t, settings, (stream, frame) => {
    switch (frame.sequence) {
      case 1: reply(stream, frame, { windows: [{ window }] }); break;
      case 2: reply(stream, frame, found); break;
      case 3: reply(stream, frame, { frontmost: true }); break;
      case 4: reply(stream, frame, { ...found, observation: "focused" }); break;
      case 5:
        stream.write(JSON.stringify({ kind: "result", sequence: frame.sequence, ok: false,
          error: "The effect could not be confirmed. Check the source before retrying." }) + "\n");
        break;
      case 6:
        reply(stream, frame, { ...found, observation: "after", controls: [title,
          { role: "AXStaticText", label: "A local number is required. Reference CEDAR-TEST." }] });
        break;
      default: assert.fail("The skill retried an uncertain press.");
    }
  });
  assert.equal(result.exitCode, 0, result.diagnostics);
  assert.deepEqual(result.frames.slice(0, -1).map(({ name, args }) => [name, args]), [
    ["computer.windows", { app: "chrome" }],
    ["computer.observe", { window }],
    ["computer.open", { app: "chrome" }],
    ["computer.observe", { window }],
    ["computer.press", { window, observation: "focused", control: [1, 4] }],
    ["computer.observe", { window }],
  ]);
  assert.match(result.frames.at(-1).value.summary, /No repeat press was attempted/);
  assert.match(result.frames.at(-1).value.summary, /Fresh page text:[\s\S]*CEDAR-TEST/);

  const mismatch = await runGuest(t, settings, (stream, frame) => {
    if (frame.sequence === 1) return reply(stream, frame, { windows: [{ window }] });
    assert.equal(frame.sequence, 2, "a different title must stop before input");
    reply(stream, frame, { ...found, controls: [{ ...title, title: "Other page" }, button] });
  });
  assert.equal(mismatch.exitCode, 0, mismatch.diagnostics);
  assert.match(mismatch.frames.at(-1).value.summary, /title did not match/);

  const expectedTitle = "Cedar Desk confirmation";
  const expected = {
    ...settings,
    input: { args: [...settings.input.args, expectedTitle] },
  };
  for (const scenario of ["matching window", "unrelated window", "matching heading", "matching iframe"]) {
    const matched = scenario === "matching window";
    const navigated = await runGuest(t, expected, (stream, frame) => {
      switch (frame.sequence) {
        case 1: reply(stream, frame, { windows: [{ window }] }); break;
        case 2: reply(stream, frame, found); break;
        case 3: reply(stream, frame, { frontmost: true }); break;
        case 4: reply(stream, frame, { ...found, observation: "focused" }); break;
        case 5:
          stream.write(JSON.stringify({ kind: "result", sequence: frame.sequence, ok: false,
            error: "The effect could not be confirmed. Check the source before retrying." }) + "\n");
          break;
        case 6:
          reply(stream, frame, found);
          break;
        case 7:
        case 8:
          assert.equal(frame.name, "computer.observe");
          assert.deepEqual(frame.args, { window });
          reply(stream, frame, { ...found, controls: [
            { role: "AXWindow", path: [], title: matched ? expectedTitle : "Unrelated page" },
            ...(scenario === "matching heading" ? [{ role: "AXHeading", title: expectedTitle }] : []),
            ...(scenario === "matching iframe" ? [
              { role: "AXWebArea", path: [0], title: "Unrelated page" },
              { role: "AXWebArea", path: [0, 1], title: expectedTitle },
            ] : []),
            { role: "AXStaticText", label: matched ? "Reference CEDAR-CONFIRMED" : "UNRELATED PRIVATE TEXT" },
          ] });
          break;
        default: assert.fail("The skill repeated input or exceeded its readback limit.");
      }
    });
    assert.equal(navigated.exitCode, 0, navigated.diagnostics);
    assert.equal(navigated.frames.filter(frame => frame.name === "computer.press").length, 1);
    const { summary } = navigated.frames.at(-1).value;
    assert.match(summary, /No repeat press was attempted/);
    if (matched) assert.match(summary, /Fresh page text:[\s\S]*CEDAR-CONFIRMED/);
    else {
      assert.match(summary, /did not show the expected result page/);
      assert.doesNotMatch(summary, /UNRELATED PRIVATE TEXT|Fresh page text/);
      assert.equal(navigated.frames.filter(frame => frame.name === "computer.observe").length, 5);
    }
  }
});
