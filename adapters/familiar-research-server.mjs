import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { createInterface } from "node:readline";
import { z } from "zod";
import { createFamiliarChromePort } from "./familiar-chrome.mjs";
import { hotelSearchUrl, researchCalls } from "./familiar-research.mjs";
import { handshakeVersion } from "./mcp-client-info.mjs";

export function createResearchServer(port = createFamiliarChromePort()) {
  const run = randomUUID();
  let seed;
  const bounded = page => ({
    observation: page.observation,
    url: seed.href,
    title: page.title.slice(0, 180),
    stable: page.stable,
    text: Buffer.from(page.text).subarray(0, 6000).toString().replace(/\uFFFD$/u, ""),
    links: (page.actions ?? []).filter(action => action.role === "link").slice(0, 12)
      .map(({ id, label }) => ({ id, label: label.slice(0, 100) })),
  });
  const identity = { name: "familiar-chrome-research", version: "1.0.0" };
  return {
    close: () => port.close(),
    async reply(message) {
      const { id, method, params } = message;
      if (id === undefined) return;
      const fail = (code, message) => ({ id, error: { code, message } });
      const ok = result => ({ id, result });
      if (method === "initialize") return ok({ protocolVersion: handshakeVersion, capabilities: { tools: {} }, serverInfo: identity });
      if (method === "server/discover") return ok({ serverInfo: identity, capabilities: { tools: {} } });
      if (method === "ping") return ok({});
      if (method === "tools/list") return ok({ tools: Object.entries(researchCalls).map(([name, { description, schema }]) => ({
        name, description, inputSchema: z.toJSONSchema(schema, { io: "input" }), annotations: { readOnlyHint: true, openWorldHint: true },
      })) });
      if (method !== "tools/call") return fail(-32601, "Method unavailable.");
      const name = params?.name;
      if (!Object.hasOwn(researchCalls, name)) return fail(-32602, "Tool unavailable.");
      const args = researchCalls[name].schema.safeParse(params.arguments ?? {});
      if (!args.success) return fail(-32602, "Invalid tool arguments.");
      const request = name === "familiar_hotel_search" ? { operation: "open", url: hotelSearchUrl(args.data.source, args.data.trip) }
        : name === "familiar_research_follow" ? { operation: "follow", action: args.data.action } : { operation: "observe" };
      if (request.operation === "open") seed = new URL(request.url);
      const result = seed ? await port.request({ ...request, run }) : { error: "browser_tab_unavailable" };
      const page = result.observed;
      const data = result.error ? result : page && URL.parse(page.url)?.origin === seed.origin
        ? { observed: bounded(page) } : { error: "browser_source_redirected" };
      return ok({ content: [{ type: "text", text: JSON.stringify(data) }], structuredContent: data });
    },
  };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const server = createResearchServer();
  const input = createInterface({ input: process.stdin, crlfDelay: Infinity });
  process.once("SIGTERM", () => { server.close(); input.close(); process.exit(0); });
  try {
    for await (const line of input) {
      let response;
      try {
        response = line.length <= 8192 ? await server.reply(JSON.parse(line)) : null;
      } catch {
        response = { id: null, error: { code: -32700, message: "Invalid request." } };
      }
      if (response) process.stdout.write(JSON.stringify({ jsonrpc: "2.0", ...response }) + "\n");
    }
  } finally {
    server.close();
  }
}
