const maximumFrameBytes = 65_536;
const maximumOperations = 128;
const maximumErrorBytes = 768;
const operationName = /^[a-z][a-z0-9_]*(?:\.[a-z][a-z0-9_]*)*$/;

const limits = { maximumFrameBytes, maximumOperations, maximumErrorBytes };

function jsonValue(_key, value) {
  if (value === undefined || typeof value === "function" || typeof value === "symbol" ||
      (typeof value === "number" && !Number.isFinite(value))) {
    throw new TypeError("Only finite JSON values can cross the broker.");
  }
  return value;
}

const javascriptEntry = String.raw`import { readFileSync } from "node:fs";

const configuration = JSON.parse(readFileSync(new URL("guest-input.json", import.meta.url), "utf8"));
const { tools, input, program, limits, packaged } = configuration;
const allowedNames = new Set(tools.map(tool => tool.name));
const stdout = process.stdout.write.bind(process.stdout);
const outputDirectory = process.cwd();
let scriptOutput = "";
process.stdout.write = packaged ? (chunk, encoding, callback) => {
  if (scriptOutput.length < 1000) scriptOutput += Buffer.from(chunk).toString("utf8").slice(0, 1000 - scriptOutput.length);
  const done = typeof encoding === "function" ? encoding : callback;
  if (typeof done === "function") queueMicrotask(done);
  return true;
} : process.stderr.write.bind(process.stderr);
const incoming = process.stdin[Symbol.asyncIterator]();
const decoder = new TextDecoder("utf-8", { fatal: true });
let pending = Buffer.alloc(0);
let sequence = 0;
let waiting = false;
let failed = false;
let finalPacket;

` + jsonValue.toString() + String.raw`

function packet(frame) {
  const content = JSON.stringify(frame, jsonValue);
  if (Buffer.byteLength(content) > limits.maximumFrameBytes) {
    throw new Error("Guest frame exceeds the size limit.");
  }
  return content + "\n";
}

async function send(content) {
  await new Promise((resolve, reject) => stdout(content, error => error ? reject(error) : resolve()));
}

async function readFrame() {
  while (true) {
    const newline = pending.indexOf(10);
    if ((newline < 0 ? pending.length : newline) > limits.maximumFrameBytes) {
      throw new Error("Broker frame exceeds the size limit.");
    }
    if (newline >= 0) {
      const line = decoder.decode(pending.subarray(0, newline));
      pending = pending.subarray(newline + 1);
      return JSON.parse(line, jsonValue);
    }
    const next = await incoming.next();
    if (next.done) throw new Error("Broker closed before replying.");
    pending = Buffer.concat([pending, next.value]);
  }
}

function validResult(frame, expected) {
  if (frame === null || typeof frame !== "object" || Object.keys(frame).length !== 4 ||
      frame.kind !== "result" || frame.sequence !== expected) return false;
  if (frame.ok === true) return Object.hasOwn(frame, "value");
  return frame.ok === false && typeof frame.error === "string" &&
    Buffer.byteLength(frame.error) <= limits.maximumErrorBytes;
}

async function callTool(name, args = {}) {
  if (!allowedNames.has(name)) throw new Error("This operation is unavailable to the guest.");
  if (args === null || typeof args !== "object" || Array.isArray(args)) {
    throw new TypeError("Broker arguments must be a JSON object.");
  }
  if (failed || waiting || finalPacket !== undefined || sequence >= limits.maximumOperations) {
    throw new Error("The guest cannot start another broker operation.");
  }
  const next = sequence + 1;
  const request = packet({ kind: "operation", sequence: next, name, args });
  waiting = true;
  sequence = next;
  let response;
  try {
    await send(request);
    response = await readFrame();
    if (!validResult(response, next)) throw new Error("Broker returned an invalid result.");
  } catch (error) {
    failed = true;
    throw error;
  } finally {
    waiting = false;
  }
  if (response.ok === false) throw new Error(response.error);
  return response.value;
}

function finish(value) {
  if (finalPacket !== undefined) {
    failed = true;
    throw new Error("Only one final result is allowed.");
  }
  if (failed || waiting) throw new Error("Settle the pending broker operation before finishing.");
  finalPacket = packet({ kind: "final", value });
}

Object.defineProperties(globalThis, {
  input: { value: input },
  discoverTools: { value: () => structuredClone(tools) },
  callTool: { value: callTool },
  finish: { value: finish },
  outputDirectory: { value: outputDirectory },
});

try {
  const entry = new URL(program, import.meta.url);
  if (packaged) {
    process.argv = [process.execPath, decodeURIComponent(entry.pathname), ...input.args];
    process.chdir(decodeURIComponent(new URL("skill/", import.meta.url).pathname));
  }
  await import(entry);
  if (packaged && finalPacket === undefined) finish({ summary: scriptOutput.trim() || "Skill script completed." });
  if (failed || waiting || finalPacket === undefined) throw new Error("Guest did not settle.");
  await send(finalPacket);
} catch {
  process.stderr.write("Guest failed to produce a settled final result.\n");
  process.exitCode = 1;
} finally {
  process.stdin.destroy();
}
`;

const pythonEntry = String.raw`import copy
import os
import json
import math
import sys
from pathlib import Path
from threading import Lock


root = Path(__file__).resolve().parent
configuration = json.loads((root / "guest-input.json").read_text(encoding="utf-8"))
tools = configuration["tools"]
limits = configuration["limits"]
allowed_names = {tool["name"] for tool in tools}
incoming = sys.stdin.buffer
outgoing = sys.stdout.buffer
packaged = configuration["packaged"]
output_directory = str(Path.cwd())

class ScriptOutput:
    def __init__(self):
        self.text = ""
    def write(self, value):
        self.text += value[:max(0, 1000 - len(self.text))]
        return len(value)
    def flush(self):
        pass

script_output = ScriptOutput()
sys.stdout = script_output if packaged else sys.stderr
sequence = 0
lock = Lock()
failed = False
final_packet = None
unprovided = object()


def packet(frame):
    content = json.dumps(
        frame, allow_nan=False, ensure_ascii=True, separators=(",", ":")
    ).encode("utf-8")
    if len(content) > limits["maximumFrameBytes"]:
        raise ValueError("Guest frame exceeds the size limit.")
    return content + b"\n"


def send(content):
    outgoing.write(content)
    outgoing.flush()


def finite_float(number):
    value = float(number)
    if not math.isfinite(value):
        raise ValueError("Only finite JSON values can cross the broker.")
    return value


def invalid_constant(_value):
    raise ValueError("Only finite JSON values can cross the broker.")


def read_frame():
    line = incoming.readline(limits["maximumFrameBytes"] + 1)
    if not line.endswith(b"\n"):
        raise ValueError("Broker response is missing, incomplete, or oversized.")
    return json.loads(line[:-1].decode("utf-8"), parse_float=finite_float,
                      parse_constant=invalid_constant)


def valid_result(frame, expected):
    if (not isinstance(frame, dict) or len(frame) != 4 or
            frame.get("kind") != "result" or type(frame.get("sequence")) is not int or
            frame["sequence"] != expected):
        return False
    if frame.get("ok") is True:
        return "value" in frame
    return (frame.get("ok") is False and isinstance(frame.get("error"), str) and
            len(frame["error"].encode("utf-8")) <= limits["maximumErrorBytes"])


def call_tool(name, args=unprovided):
    global sequence, failed
    if not isinstance(name, str) or name not in allowed_names:
        raise ValueError("This operation is unavailable to the guest.")
    if args is unprovided:
        args = {}
    if not isinstance(args, dict):
        raise TypeError("Broker arguments must be a JSON object.")
    if not lock.acquire(blocking=False):
        raise ValueError("The guest cannot start another broker operation.")
    try:
        if failed or final_packet is not None or sequence >= limits["maximumOperations"]:
            raise ValueError("The guest cannot start another broker operation.")
        next_sequence = sequence + 1
        request = packet({"kind": "operation", "sequence": next_sequence, "name": name, "args": args})
        sequence = next_sequence
        try:
            send(request)
            response = read_frame()
            if not valid_result(response, next_sequence):
                raise ValueError("Broker returned an invalid result.")
        except Exception:
            failed = True
            raise
        if response["ok"] is False:
            raise RuntimeError(response["error"])
        return response["value"]
    finally:
        lock.release()


def finish(value):
    global final_packet, failed
    if not lock.acquire(blocking=False):
        raise ValueError("Settle the pending broker operation before finishing.")
    try:
        if final_packet is not None:
            failed = True
            raise ValueError("Only one final result is allowed.")
        if failed:
            raise ValueError("Settle the pending broker operation before finishing.")
        final_packet = packet({"kind": "final", "value": value})
    finally:
        lock.release()


program = root / configuration["program"]
if packaged:
    sys.argv = [str(program), *configuration["input"]["args"]]
    sys.path.insert(0, str(program.parent))
    os.chdir(root / "skill")
namespace = {
    "__file__": str(program),
    "__name__": "__main__",
    "input": configuration["input"],
    "discoverTools": lambda: copy.deepcopy(tools),
    "callTool": call_tool,
    "finish": finish,
    "outputDirectory": output_directory,
}

try:
    exec(compile(program.read_bytes(), str(program), "exec"), namespace)
    if packaged and final_packet is None:
        finish({"summary": script_output.text.strip() or "Skill script completed."})
    if failed or lock.locked() or final_packet is None:
        raise ValueError("Guest did not settle.")
    send(final_packet)
except BaseException:
    sys.stderr.write("Guest failed to produce a settled final result.\n")
    sys.exit(1)
`;

const entrypoints = new Map([
  ["javascript", { entry: "guest-entry.mjs", program: "program.mjs", wrapper: javascriptEntry }],
  ["typescript", { entry: "guest-entry.mjs", program: "program.mts", wrapper: javascriptEntry }],
  ["python", { entry: "guest-entry.py", program: "program.py", wrapper: pythonEntry }],
]);

function operationDescriptions(tools) {
  if (!Array.isArray(tools) || tools.length > maximumOperations) {
    throw new TypeError("Expected a bounded list of allowed guest tools.");
  }
  const names = new Set();
  return tools.map(tool => {
    const { name, description, inputSchema } = tool ?? {};
    if (typeof name !== "string" || name.length > 72 || !operationName.test(name) || names.has(name)) {
      throw new TypeError("Expected unique, typed guest tool names.");
    }
    if (description !== undefined && typeof description !== "string") {
      throw new TypeError("Expected a guest tool description.");
    }
    if (inputSchema !== undefined && (inputSchema === null || typeof inputSchema !== "object" ||
        Array.isArray(inputSchema))) {
      throw new TypeError("Expected a guest tool input schema.");
    }
    names.add(name);
    return {
      name,
      ...(description === undefined ? {} : { description }),
      ...(inputSchema === undefined ? {} : { inputSchema }),
    };
  });
}

/**
 * Build the files shared by the local and remote guest transports.
 * Runtimes stage these in a fresh workspace and launch the returned entry with
 * their fixed interpreter, feeding newline-delimited broker replies to stdin.
 * Authentication, tool authorization, timeouts, and audit stay with the host.
 */
export function guestProgram({ language, source, tools = [], input = null, skill }) {
  const target = entrypoints.get(language);
  if (!target || typeof source !== "string") {
    throw new TypeError("Expected Python, JavaScript, or TypeScript guest source.");
  }
  const { entry, wrapper } = target;
  const files = {};
  let program = target.program;
  if (skill) {
    if (!(skill.files instanceof Map) || !/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}\.(?:py|js|mjs|ts|mts)$/u.test(skill.entry) ||
        !skill.files.has("scripts/" + skill.entry)) throw new TypeError("Expected a verified skill snapshot.");
    program = "skill/scripts/" + skill.entry;
    for (const [path, bytes] of skill.files) {
      if (!path.split("/").every(part => /^[A-Za-z0-9_][A-Za-z0-9_.-]*$/u.test(part)) || !Buffer.isBuffer(bytes)) {
        throw new TypeError("Invalid staged skill file.");
      }
      files["skill/" + path] = bytes;
    }
  } else files[program] = source;
  const configuration = JSON.stringify({
    tools: operationDescriptions(tools),
    input,
    program,
    packaged: Boolean(skill),
    limits,
  }, jsonValue);
  if (Buffer.byteLength(configuration) > maximumFrameBytes) {
    throw new RangeError("Guest input exceeds the size limit.");
  }
  return {
    entry,
    files: {
      [entry]: wrapper,
      ...files,
      "guest-input.json": configuration + "\n",
    },
  };
}
