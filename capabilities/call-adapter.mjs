import { execFile } from "node:child_process";
import { adapterTransport } from "./adapter-settings.mjs";

const maxAdapterBytes = 2 * 1024 * 1024;

function adapterArguments(adapter, input) {
  if (!adapter.parameters) return { ...adapter.arguments, ...input };
  return { ...adapter.arguments, ...Object.fromEntries(Object.entries(adapter.parameters)
    .filter(([field]) => Object.hasOwn(input, field) && input[field] !== undefined)
    .map(([field, name]) => [name, input[field]])) };
}

async function readAdapterJson(response) {
  if (!response.ok || !response.body) throw new Error("Adapter request failed.");
  const reader = response.body.getReader();
  const chunks = [];
  let bytes = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > maxAdapterBytes) throw new Error("Adapter response exceeds its size limit.");
      chunks.push(value);
    }
  } finally {
    void reader.cancel().catch(() => {});
    reader.releaseLock();
  }
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

function readEnvironmentValue(environment, name) {
  const value = Object.hasOwn(environment, name) ? environment[name] : undefined;
  if (typeof value !== "string" || !value) throw new Error("An adapter environment variable is unavailable.");
  return value;
}

async function callHttpAdapter(adapter, input, { request, environment, signal }) {
  const url = new URL(adapter.url);
  const headers = { accept: "application/json" };
  if (adapter.bearerEnv) headers.authorization = `Bearer ${readEnvironmentValue(environment, adapter.bearerEnv)}`;
  const args = adapterArguments(adapter, input);
  if (adapter.method === "GET") {
    for (const [name, value] of Object.entries(args)) if (value != null) url.searchParams.set(name, String(value));
  } else headers["content-type"] = "application/json";
  const response = await request(url, { method: adapter.method, headers, redirect: "error", signal,
    ...(adapter.method === "POST" ? { body: JSON.stringify(args) } : {}) });
  return readAdapterJson(response);
}

function callCliAdapter(adapter, input, { environment, signal }) {
  const env = Object.fromEntries(Object.entries(adapter.environment ?? {})
    .map(([name, reference]) => [name, readEnvironmentValue(environment, reference)]));
  return new Promise((resolve, reject) => {
    const child = execFile(adapter.command, adapter.args, { env, signal, maxBuffer: maxAdapterBytes }, (error, stdout) => {
      if (error) reject(new Error("Adapter command did not complete."));
      else {
        try { resolve(JSON.parse(stdout)); } catch (error) { reject(error); }
      }
    });
    child.stdin.on("error", () => reject(new Error("Adapter command could not read its request.")));
    child.stdin.end(JSON.stringify(input) + "\n");
  });
}

export function callAdapter(adapter, input, context) {
  switch (adapter.transport) {
    case adapterTransport.http: return callHttpAdapter(adapter, input, context);
    case adapterTransport.mcp: return context.callMcpRead(adapter.tool, adapterArguments(adapter, input), context);
    case adapterTransport.cli: return callCliAdapter(adapter, input, context);
    default: throw new Error("Unsupported adapter transport.");
  }
}
