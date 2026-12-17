import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";
import { credentialNamePattern } from "./credentials.mjs";
import { clientInfo, handshakeVersion } from "./mcp-client-info.mjs";
import { connectStdioServer } from "./connect-stdio-server.mjs";
import { shortestHidableSecret } from "./hide-secrets.mjs";
import { findProgram } from "./find-program.mjs";
import { readToolResult } from "./read-tool-result.mjs";
import { quoteCommandLine } from "./quote-command-line.mjs";
import { refuseServerCommand } from "./refuse-server-command.mjs";
import { savedPluginSchema } from "./tool-plugin.mjs";
import { mcpCommand, mcpCommandArgs, mcpEnvironment, mcpHeaderName, mcpServerId, mcpServerName, mcpServerUrl, savedServerSchema } from "./saved-server-schema.mjs";

const newest = "2026-07-28";
const handshake = handshakeVersion;
const client = clientInfo;
const plain = name => String(name ?? "").replace(/([a-z0-9])([A-Z])/g, "$1_$2").toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
async function fromStream(response, wanted) {
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let pending = "";
  let read = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      read += value?.length ?? 0;
      pending += decoder.decode(value ?? new Uint8Array(), { stream: !done });
      const events = pending.split(/\r?\n\r?\n/);
      pending = done ? "" : events.pop();
      for (const event of events) {
        const data = event.split(/\r?\n/).filter(line => line.startsWith("data:")).map(line => line.slice(5).trimStart()).join("\n");
        if (!data) continue;
        let message;
        try { message = JSON.parse(data); } catch { continue; }
        if (message?.id === wanted) return message;
      }
      if (done || read > 8_000_000) return null;
    }
  } finally {
    reader.cancel().catch(() => {});
  }
}

export async function connectServer({ url, header, request = fetch }) {
  let id = 0;
  let version = newest;
  let session = null;
  let stateless = true;
  let instructions = null;

  async function send(method, params = {}, { timeoutMs = 24_000, opening = false, notify = false } = {}) {
    const requestId = notify ? undefined : ++id;
    const response = await request(url, {
      method: "POST", redirect: "error", signal: AbortSignal.timeout(timeoutMs),
      headers: {
        "content-type": "application/json", accept: "application/json, text/event-stream",
        ...(opening ? {} : { "mcp-protocol-version": version }),
        ...(stateless && !opening ? { "mcp-method": method, ...(params.name ? { "mcp-name": params.name } : {}) } : {}),
        ...(session ? { "mcp-session-id": session } : {}),
        ...(header ? { [header.name]: header.value } : {}),
      },
      body: JSON.stringify({ jsonrpc: "2.0", ...(notify ? {} : { id: requestId }), method,
        params: stateless && !opening ? { ...params, _meta: {
          "io.modelcontextprotocol/protocolVersion": version, "io.modelcontextprotocol/clientCapabilities": {}, "io.modelcontextprotocol/clientInfo": client,
        } } : params }),
    });
    if (notify) return null;
    if (!response.ok) throw Object.assign(new Error(`The server answered HTTP ${response.status}.`), { status: response.status });
    const envelope = String(response.headers.get("content-type") ?? "").includes("text/event-stream")
      ? await fromStream(response, requestId) : await response.json();
    if (!envelope || envelope.id !== requestId || envelope.error || !envelope.result) {
      const failure = new Error("The server did not answer the request.");
      if (typeof envelope?.error?.message === "string") failure.toolError = envelope.error.message.slice(0, 500);
      throw failure;
    }
    if (opening) session = response.headers.get("mcp-session-id") || null;
    return envelope.result;
  }

  async function open() {
    session = null;
    try {
      stateless = true;
      version = newest;
      const about = await send("server/discover", {}, { timeoutMs: 12_000 });
      if (typeof about.instructions === "string") instructions = about.instructions;
      return;
    } catch (error) {
      if (error?.status === 401 || error?.status === 403) throw error;
    }
    stateless = false;
    const opened = await send("initialize", { protocolVersion: handshake, capabilities: {}, clientInfo: client }, { timeoutMs: 12_000, opening: true });
    version = typeof opened.protocolVersion === "string" ? opened.protocolVersion : handshake;
    if (typeof opened.instructions === "string") instructions = opened.instructions;
    await send("notifications/initialized", {}, { timeoutMs: 12_000, notify: true }).catch(() => null);
  }

  async function again(work) {
    try { return await work(); } catch (error) {
      if (stateless || !session || error?.status !== 404) throw error;
      await open();
      return work();
    }
  }

  async function list() {
    const found = [];
    let cursor;
    for (let page = 0; page < 25; page++) {
      const result = await again(() => send("tools/list", cursor ? { cursor } : {}));
      if (!Array.isArray(result.tools)) throw new Error("The server did not list its tools.");
      found.push(...result.tools.filter(tool => tool && typeof tool.name === "string"));
      cursor = result.nextCursor;
      if (!cursor || found.length >= 400) break;
    }
    return found.slice(0, 400);
  }

  await open();
  const tools = await list();
  return {
    tools,
    instructions: instructions?.trim() ? instructions.trim().slice(0, 1500) : null,
    list,
    async call(name, args, timeoutMs = 120_000) {
      const result = await again(() => send("tools/call", { name, arguments: args }, { timeoutMs }));
      return readToolResult(result);
    },
  };
}

const reason = error => (error?.status === 401 || error?.status === 403
  ? "it asked for a sign-in. A server with an API key or token can be added; one that signs in through a browser cannot yet."
  : typeof error?.toolError === "string" ? error.toolError
    : error?.status ? `it answered HTTP ${error.status}.`
      : error?.name === "TimeoutError" ? "it did not answer in time." : "it could not be reached or did not speak MCP at that address.");

const refusal = error => (error?.status === 401 || error?.status === 403 ? "the server refused the key." : reason(error));

export function createServers({ dir, request = fetch, connect = connectServer, connectStdio = connectStdioServer, workbench, credentials, findExecutable = findProgram, now = Date.now, log = () => {}, most = 8, freshMs = 3_600_000, presets = [], stdio = process.env.EA_STDIO_SERVERS !== "0" }) {
  const file = dir ? join(dir, "servers.json") : null;
  const saved = [];
  const fixed = [];
  const plugins = [];
  const keyed = presets.filter(preset => preset.needsKey);
  let waiting = [];
  const live = new Map();
  let merged = null;
  let opening = null;
  let relisting = null;
  let forcedRelisting = null;
  let writing = Promise.resolve();

  const entries = (server, tools) => {
    const seen = new Set();
    return tools.flatMap(tool => {
      const local = plain(tool.name);
      const name = `${server.id}__${local}`;
      if (!local || name.length > 64 || seen.has(name)) return [];
      seen.add(name);
      return [{ name, kind: tool.annotations?.readOnlyHint === true || (server.readOnly && tool.annotations?.readOnlyHint === undefined) ? "read" : "write", title: tool.title ?? tool.annotations?.title,
        description: `${server.name}: ${String(tool.description ?? tool.name)}`.slice(0, 6000),
        inputSchema: tool.inputSchema && typeof tool.inputSchema === "object" ? tool.inputSchema : { type: "object", properties: {} },
        server: server.id, remote: tool.name, explicitReadOnly: tool.annotations?.readOnlyHint === true }];
    });
  };
  const refuseProgram = message => Object.assign(new Error(message), { toolError: message });
  async function openProgram(server) {
    if (!stdio) throw refuseProgram("command servers are switched off (EA_STDIO_SERVERS=0).");
    const missing = Object.values(server.envCredentials ?? {}).find(name => !credentials?.has(name));
    if (missing) throw refuseProgram(`the key saved under ${missing} is gone, so the program was not started. Save it again or remove this server.`);
    if (workbench) await mkdir(workbench, { recursive: true, mode: 0o700 });
    const env = Object.fromEntries(Object.entries(server.envCredentials ?? {}).map(([name, saved]) => [name, credentials.value(saved)]));
    const tooShort = Object.keys(env).find(name => env[name].length < shortestHidableSecret);
    if (tooShort) throw Object.assign(new Error("A saved key is too short."), { toolError: `The key saved under ${server.envCredentials[tooShort]} is shorter than ${shortestHidableSecret} characters, so it cannot be kept out of error messages. Use a longer key.` });
    return connectStdio({ command: server.command, args: server.args, env, cwd: workbench, log });
  }
  async function open(server) {
    let header = server.header;
    if (server.credential) {
      const { name, alias, bearer } = server.credential;
      if (!credentials?.has(alias)) throw refuseProgram(`the saved credential ${alias} is unavailable.`);
      const value = credentials.value(alias);
      if (!value || /[\r\n\0]/.test(value)) throw refuseProgram("the saved HTTP credential is invalid.");
      header = { name, value: bearer ? `Bearer ${value}` : value };
    }
    const link = server.command ? await openProgram(server) : await connect({ url: server.url, header, request });
    return { link, tools: entries(server, link.tools), instructions: link.instructions, listedAt: now() };
  }
  const hasEnded = state => state?.link?.isOpen?.() === false;
  async function reconnect(id) {
    const state = live.get(id);
    const server = [...saved, ...fixed].find(item => item.id === id);
    if (!server || !hasEnded(state)) return state;
    try {
      const next = await open(server);
      if (![...saved, ...fixed].includes(server) || live.get(id) !== state) {
        next.link?.close?.();
        return live.get(id);
      }
      live.set(id, next);
      merged = null;
      return next;
    } catch {
      return state;
    }
  }
  async function writeRegistry(servers, installedPlugins) {
    if (!file) return;
    await mkdir(dir, { recursive: true, mode: 0o700 });
    await writeFile(file + ".tmp", JSON.stringify({ version: 1, servers, ...(installedPlugins.length ? { plugins: installedPlugins } : {}) }), { mode: 0o600 });
    await rename(file + ".tmp", file);
  }
  function serializeWrite(write) {
    const next = writing.then(write);
    writing = next.catch(() => {});
    return next;
  }
  const persist = () => serializeWrite(() => writeRegistry(saved, plugins));
  const managedBy = id => plugins.find(plugin => plugin.servers.includes(id));
  function pluginConflict(plugin) {
    if (plugins.some(item => item.name === plugin.name || item.directory === plugin.directory)) return "That plugin is already added.";
    if (plugins.length >= most) return `At most ${most} plugins can be added at once.`;
    if (saved.length + plugin.servers.length > most) return `There is room for ${most - saved.length} more MCP servers.`;
    if (plugin.servers.some(id => isSaved(id) || fixed.some(item => item.id === id))) return "A plugin server name is already in use.";
  }
  const find = name => {
    const wanted = plain(name).replaceAll("_", "");
    return saved.find(server => server.id === wanted || plain(server.name).replaceAll("_", "") === wanted);
  };
  const isSaved = id => saved.some(server => server.id === id);
  const settle = () => { waiting = keyed.filter(preset => !isSaved(preset.id)); };
  const fromKey = server => keyed.some(preset => preset.id === server.id && preset.url === server.url);
  const named = (state, kind) => state.tools.filter(tool => tool.kind === kind).map(tool => tool.name);

  let loading;
  function restore() {
    loading ??= (async () => {
      let stored = null;
      if (file) try { stored = JSON.parse(await readFile(file, "utf8")); } catch { stored = null; }
      for (const server of Array.isArray(stored?.servers) ? stored.servers.slice(0, most) : []) {
        const checked = savedServerSchema.safeParse(server);
        if (!checked.success) {
          log("Skipped a saved MCP connector with invalid settings.");
          continue;
        }
        if (!isSaved(checked.data.id) && !presets.some(preset => !preset.needsKey && preset.id === checked.data.id)) saved.push(checked.data);
      }
      for (const row of Array.isArray(stored?.plugins) ? stored.plugins.slice(0, most) : []) {
        const checked = savedPluginSchema.safeParse(row);
        if (checked.success && !plugins.some(plugin => plugin.name === checked.data.name) &&
            checked.data.servers.every(isSaved)) plugins.push(checked.data);
      }
      settle();
    })();
    return loading;
  }

  const registry = {
    ready() {
      opening ??= (async () => {
        await restore();
        const [, keyless] = await Promise.all([
          Promise.all(saved.map(async server => {
            try { live.set(server.id, await open(server)); } catch (error) {
              live.set(server.id, { link: null, tools: [], instructions: null, listedAt: 0, problem: managedBy(server.id) && !error?.status ? "the plugin endpoint could not be reached or needs a saved credential." : reason(error) });
              log("An added MCP server could not be reached.");
            } finally { merged = null; }
          })),
          Promise.all(presets.filter(preset => !preset.needsKey && !isSaved(preset.id)).map(async preset => {
            try { return [preset, await open(preset)]; } catch { return null; }
          })),
        ]);
        for (const [preset, state] of keyless.filter(Boolean)) {
          live.set(preset.id, state);
          fixed.push(preset);
        }
        merged = null;
      })();
      return opening;
    },
    catalog() {
      merged ??= [...live.values()].flatMap(item => item.tools);
      return merged;
    },
    has: name => [...live.values()].some(item => item.tools.some(tool => tool.name === name)),
    notes() {
      return [...saved, ...fixed].map(server => {
        const said = live.get(server.id)?.instructions;
        return said ? `How the ${server.name} server says to use its tools, in that server's own words. Their names here begin with ${server.id}__.\n${said}`
          : `Tools from the ${server.name} server begin with ${server.id}__.`;
      });
    },
    list: () => [...[...saved, ...fixed].map(server => {
      const state = live.get(server.id);
      const where = server.command ? { kind: "command", command: server.command } : { kind: "remote", address: server.url };
      return { name: server.name, ...where, prefix: `${server.id}__`, tools: state?.tools.length ?? 0, usesKey: Boolean(server.header || server.credential) || Object.keys(server.envCredentials ?? {}).length > 0, ...(server.readOnly ? { readOnly: true } : {}),
        ...(state?.problem ? { problem: `Not connected: ${state.problem}` } : {}) };
    }), ...waiting.map(preset => ({ name: preset.name, kind: "remote", address: preset.url, prefix: `${preset.id}__`, tools: 0, needsKey: true }))],
    hasKeyedPresets: () => keyed.length > 0,
    pluginSkills: async () => {
      await restore();
      return plugins.flatMap(plugin => plugin.skills.map(skill => ({ ...skill, root: plugin.directory, plugin: plugin.name })));
    },
    pluginList: async () => {
      await restore();
      return plugins.map(plugin => ({ name: plugin.name, directory: plugin.directory, skills: plugin.skills.map(skill => skill.name),
        servers: saved.filter(server => plugin.servers.includes(server.id)).map(server => ({ name: server.name, tools: live.get(server.id)?.tools.length ?? 0 })) }));
    },
    async addPlugin({ plugin, servers, ignored }) {
      await registry.ready();
      const conflict = pluginConflict(plugin);
      if (conflict) return { error: conflict };
      const entries = await Promise.all(servers.map(async server => {
        try {
          if (server.command && !await findExecutable(server.command)) return { server, problem: "the executable was not found" };
          const state = await open(server);
          if (state.tools.length) return { server, state };
          state.link?.close?.();
          return { server, problem: "the endpoint offers no tools" };
        } catch (error) {
          return { server, problem: error?.status === 401 || error?.status === 403 ? reason(error) : "the endpoint was unavailable or needs a saved credential" };
        }
      }));
      const failed = entries.find(entry => entry.problem);
      try {
        return await serializeWrite(async () => {
          const problem = pluginConflict(plugin);
          if (problem) return { error: problem };
          if (failed) return { error: `${failed.server.name}: ${failed.problem}.` };
          await writeRegistry([...saved, ...servers], [...plugins, plugin]);
          for (const entry of entries) {
            saved.push(entry.server);
            live.set(entry.server.id, entry.state);
          }
          plugins.push(plugin);
          merged = null;
          return { added: plugin.name, skills: plugin.skills.map(skill => skill.name),
            tools: entries.flatMap(entry => entry.state.tools.map(tool => tool.name)).slice(0, 60), ...(ignored.length ? { ignored } : {}) };
        });
      } catch {
        return { error: "The plugin could not be saved." };
      } finally {
        if (!plugins.includes(plugin)) for (const entry of entries) entry.state?.link?.close?.();
      }
    },
    async removePlugin(name) {
      await registry.ready();
      return serializeWrite(async () => {
        const plugin = plugins.find(item => item.name === name);
        if (!plugin) return { error: "That plugin is not added." };
        try {
          await writeRegistry(saved.filter(server => !plugin.servers.includes(server.id)), plugins.filter(item => item !== plugin));
        } catch { return { error: "The plugin could not be removed." }; }
        for (const id of plugin.servers) {
          const index = saved.findIndex(server => server.id === id);
          if (index >= 0) saved.splice(index, 1);
          live.get(id)?.link?.close?.();
          live.delete(id);
        }
        plugins.splice(plugins.indexOf(plugin), 1);
        merged = null;
        return { removed: plugin.name };
      });
    },
    refresh({ force = false } = {}) {
      if (force && forcedRelisting) return forcedRelisting;
      if (!force && relisting) return relisting;
      const before = relisting;
      relisting = (async () => {
        await before;
        await registry.ready();
        await Promise.all([...saved, ...fixed].map(async server => {
          const state = live.get(server.id);
          if (!force && state?.link && !hasEnded(state) && !state.link.toolsChanged?.() && now() - state.listedAt < freshMs) return;
          try {
            const next = state?.link && !hasEnded(state)
              ? { ...state, tools: entries(server, await state.link.list()), listedAt: now(), problem: undefined }
              : await open(server);
            if (![...saved, ...fixed].includes(server) || live.get(server.id) !== state) {
              if (state?.link !== next.link) next.link?.close?.();
              return;
            }
            live.set(server.id, next);
            merged = null;
          } catch {
            if (state) {
              state.listedAt = now();
              state.problem ??= "the tool list could not be refreshed.";
            }
          }
        }));
        return registry.list();
      })();
      const running = relisting.finally(() => {
        if (relisting === running) relisting = null;
        if (forcedRelisting === running) forcedRelisting = null;
      });
      relisting = running;
      if (force) forcedRelisting = running;
      return running;
    },
    async call(name, args, timeoutMs, selected) {
      const id = name.split("__")[0];
      const state = await reconnect(id);
      const tool = state?.tools.find(item => item.name === name);
      if (!tool || !state.link) throw new Error("MCP tool unavailable.");
      if (selected && (tool.remote !== selected.remote || tool.kind !== selected.kind)) {
        throw Object.assign(new Error("The MCP tool changed."), { toolError: "The tool changed. Search for it again to see its current permissions." });
      }
      return state.link.call(tool.remote, args, timeoutMs);
    },
    async callRead(name, args, { timeoutMs, signal } = {}) {
      signal?.throwIfAborted();
      await this.ready();
      signal?.throwIfAborted();
      const id = name.split("__")[0];
      const server = [...saved, ...fixed].find(candidate => candidate.id === id);
      const state = await reconnect(id);
      const tool = state?.tools.find(item => item.name === name && item.explicitReadOnly);
      signal?.throwIfAborted();
      if (!server || ![...saved, ...fixed].includes(server) || !tool || !state.link || live.get(id) !== state) {
        throw new Error("Configured MCP read tool is unavailable.");
      }
      return state.link.call(tool.remote, args, timeoutMs);
    },
    readToolAt(url, remote) {
      const server = [...saved, ...fixed].find(item => item.url === url && !item.header && !item.credential &&
        live.get(item.id)?.tools.some(tool => tool.remote === remote && tool.explicitReadOnly));
      if (!server) return null;
      return async (args, timeoutMs) => {
        const state = await reconnect(server.id);
        if (![...saved, ...fixed].includes(server) ||
            !state?.tools.some(tool => tool.remote === remote && tool.explicitReadOnly) || !state.link) {
          throw new Error("The configured read-only connector changed.");
        }
        return state.link.call(remote, args, timeoutMs);
      };
    },
    async add({ name, url, key, keyHeader, readOnly, command, args, envCredentials }) {
      await this.ready();
      if (url !== undefined && command !== undefined) return { error: "Give either an address or a command, not both." };
      if (url === undefined && command === undefined) return { error: "Give an address or a command." };
      if (url !== undefined && (args !== undefined || envCredentials !== undefined)) return { error: "Arguments and environment credentials require a command connector." };
      if (keyHeader !== undefined && typeof key !== "string") return { error: "A credential is required when choosing its header." };
      let address;
      if (command === undefined) {
        try { address = new URL(url); } catch { return { error: "That is not a web address." }; }
        if (!mcpServerUrl.safeParse(address.href).success) return { error: "The address must start with https:// and carry no sign-in details in it." };
      } else {
        if (key !== undefined || keyHeader !== undefined) return { error: "A command takes its keys through env, not key." };
        const refused = refuseServerCommand(command);
        if (refused) return { error: refused };
        if (!await findExecutable(command)) return { error: "That program is not installed." };
        const unsaved = Object.values(envCredentials ?? {}).find(saved => !credentials?.has(saved));
        if (unsaved) return { error: `No key is saved under ${unsaved}. See credential_list.` };
      }
      const id = plain(name).replaceAll("_", "").slice(0, 12);
      if (!mcpServerId.safeParse(id).success) return { error: "Give it a short name that starts with a letter." };
      if (isSaved(id)) return { error: "A server with that name is already connected. Remove it first to replace it." };
      if (fixed.some(preset => preset.id === id)) return { error: "That name belongs to a server that is built in. Choose another name." };
      if (saved.length >= most) return { error: `${most} servers is the most that can be connected. Remove one first.` };
      const base = { id, name: String(name).trim().slice(0, 60), addedAt: now(), ...(readOnly ? { readOnly: true } : {}) };
      const proposedServer = command !== undefined
        ? { ...base, command, args: args ?? [], ...(Object.keys(envCredentials ?? {}).length ? { envCredentials } : {}) }
        : { ...base, url: address.href, ...(key ? { header: keyHeader ? { name: keyHeader.toLowerCase(), value: key } : { name: "authorization", value: `Bearer ${key}` } } : {}) };
      const checked = savedServerSchema.safeParse(proposedServer);
      if (!checked.success) return { error: "The connector settings are invalid for that connection type." };
      const server = checked.data;
      let state;
      try { state = await open(server); } catch (error) { return { error: `It was not connected: ${reason(error)}` }; }
      if (!state.tools.length) {
        state.link?.close?.();
        return { error: "It connected but offers no tools, so it was not kept." };
      }
      if (isSaved(id) || saved.length >= most) {
        state.link?.close?.();
        return { error: "The connector list changed. Check the available name and capacity before adding this server." };
      }
      saved.push(server);
      live.set(id, state);
      settle();
      merged = null;
      try { await persist(); } catch {
        return { connected: server.name, kept: false, note: "It is connected now, but it could not be saved, so it will be gone after a restart." };
      }
      return { connected: server.name, tools: state.tools.length, reads: named(state, "read").slice(0, 60), changes: named(state, "write").slice(0, 60),
        note: "These are in search_tools now. Load one with select: and its name. The ones under changes run only when Alex asks for that exact change." };
    },
    async remove(name) {
      await this.ready();
      const server = find(name);
      if (!server) return { error: "No connected server has that name." };
      const plugin = managedBy(server.id);
      if (plugin) return { error: `This server is part of ${plugin.name}. Use plugin_remove to remove that plugin.` };
      saved.splice(saved.indexOf(server), 1);
      live.get(server.id)?.link?.close?.();
      live.delete(server.id);
      settle();
      merged = null;
      try { await persist(); } catch { return { error: "It was disconnected for now, but the change could not be saved." }; }
      return { removed: server.name };
    },
    async connectKey(key) {
      await this.ready();
      if (!keyed.length) return { error: "Thorbit is switched off on this assistant." };
      if (!waiting.length) return { error: "Thorbit is already connected. To use a different key, run thorbit_disconnect first." };
      if (saved.length + waiting.length > most) return { error: `${most} servers is the most that can be connected. Remove one first.` };
      const header = { name: "authorization", value: `Bearer ${key}` };
      const tried = await Promise.all(waiting.map(async preset => {
        const server = { id: preset.id, name: preset.name, url: preset.url, addedAt: now(), header };
        if (!savedServerSchema.safeParse(server).success) return { server, problem: "the connector settings are invalid." };
        try {
          const state = await open(server);
          if (preset.check) await state.link.call(preset.check, {}, 30_000);
          return { server, state };
        } catch (error) {
          return { server, problem: (error?.toolError ? "the server refused the key." : refusal(error)).split(key).join("the key") };
        }
      }));
      const opened = tried.filter(item => item.state);
      const failed = tried.filter(item => !item.state);
      if (!opened.length) return { error: `The key was not accepted. Check it with Thorbit. ${failed[0].server.name}: ${failed[0].problem}` };
      for (const { server, state } of opened) {
        saved.push(server);
        live.set(server.id, state);
      }
      settle();
      merged = null;
      const result = { connected: opened.map(item => item.server.name), notConnected: failed.map(item => ({ name: item.server.name, reason: item.problem })),
        reads: opened.flatMap(item => named(item.state, "read")).slice(0, 60), changes: opened.flatMap(item => named(item.state, "write")).slice(0, 60) };
      try { await persist(); } catch {
        return { ...result, kept: false, note: "They are connected now, but the key could not be saved, so they will be gone after a restart." };
      }
      return result;
    },
    async forgetKey() {
      await this.ready();
      const gone = saved.filter(fromKey);
      for (const server of gone) {
        saved.splice(saved.indexOf(server), 1);
        live.delete(server.id);
      }
      settle();
      merged = null;
      if (gone.length) try { await persist(); } catch { return { error: "Thorbit was disconnected for now, but the change could not be saved." }; }
      return { removed: gone.map(server => server.name) };
    },
  };
  return registry;
}

export function withServers(mcp, servers) {
  let main = null;
  let added = null;
  let both = null;
  return Object.create(mcp, {
    catalog: { get() {
      const first = mcp.catalog ?? [];
      const second = servers.catalog();
      if (first !== main || second !== added) {
        main = first;
        added = second;
        both = second.length ? [...first, ...second] : first;
      }
      return both;
    } },
    call: { value: (name, args, timeoutMs, signal, selected) => (name.includes("__") ? servers.call(name, args, timeoutMs, selected) : mcp.call(name, args, timeoutMs, signal)) },
    ...(mcp.has ? { has: { value: name => mcp.has(name) || servers.has(name) } } : {}),
    refresh: { value: maxAgeMs => {
      void servers.refresh().catch(() => {});
      return mcp.refresh ? mcp.refresh(maxAgeMs) : Promise.resolve(false);
    } },
    refreshAddedTools: { value: () => servers.refresh() },
    readToolAt: { value: (url, name) => servers.readToolAt(url, name) },
    added: { value: () => servers.notes() },
  });
}

const serverName = mcpServerName;
const thorbitKey = /^[A-Za-z0-9_-]{43,128}$/;

const stdioFields = {
  command: mcpCommand.optional().describe("A program on this Mac that speaks MCP over standard input and output, such as npx or uvx or an absolute path. Give this instead of url, never both. Shells, env, sudo and osascript are refused."),
  args: mcpCommandArgs.optional().describe("The arguments to pass to the program, one string each."),
  env: mcpEnvironment.optional()
    .describe("Environment variables the program needs: each name maps to the name of a saved key, never the key itself. See credential_list."),
};

export const serverTools = (servers, credentials, { stdio = process.env.EA_STDIO_SERVERS !== "0" } = {}) => [
  { name: "mcp_server_add", write: true, outward: true,
    schema: z.strictObject({
      name: serverName.describe("A short name for the server, such as notion. Its tools are listed under this name."),
      url: mcpServerUrl.optional().describe("The server's MCP address, starting with https://. Give this or a command."),
      key: z.string().trim().min(1).max(4000).optional().describe("The API key or token Alex gave for this server. Leave it out when the server needs none."),
      credential: z.string().regex(credentialNamePattern).optional().describe("The name of a saved key to use as this server's key, in place of key. See credential_list."),
      keyHeader: mcpHeaderName.optional()
        .describe("The header the key goes in, when the server's instructions name one, such as x-api-key. Left out, the key is sent as a bearer token."),
      readOnly: z.boolean().optional().describe("True only when Alex says this server just looks things up. Many servers do not mark which of their tools are read-only, and an unmarked tool otherwise counts as one that changes something and waits for him to ask."),
      ...(stdio ? stdioFields : {}),
    }),
    description: `Connect another MCP server so that its tools join your list in search_tools and load the same way as the rest.${stdio ? " It is either a remote server at an address or a program on this Mac given as a command." : ""} Use it only when Alex gives you the address or the command and asks you to connect it. It works for a server that needs no sign-in or takes an API key or token. One that signs in through a browser cannot be added this way yet; tell him so.`,
    describe: change => `Connect the MCP server "${change.name}" ${change.command !== undefined ? `by running ${quoteCommandLine(change.command, change.args)}${Object.values(change.env ?? {}).length ? `, giving it the saved keys ${Object.values(change.env).join(", ")}` : ""}` : `at ${change.url}`}${change.credential ? `, using the saved key ${change.credential}` : change.key ? ", using the key he gave" : ""}${change.readOnly ? ", treating its unmarked tools as read-only" : ""}`,
    run: ({ credential, env, ...rest }) => {
      const args = env === undefined ? rest : { ...rest, envCredentials: env };
      if (credential === undefined) return servers.add(args);
      if (args.key !== undefined) return { error: "Give the key itself or the name of a saved one, not both." };
      if (!credentials?.has(credential)) return { error: `No key is saved under ${credential}. See credential_list.` };
      return servers.add({ ...args, key: credentials.value(credential) });
    } },
  { name: "mcp_server_remove", write: true, outward: true,
    schema: z.strictObject({ name: serverName.describe("The name the server was connected under.") }),
    description: "Disconnect an MCP server Alex had you add. Its tools leave your list and its key is forgotten.",
    describe: change => `Disconnect the MCP server "${change.name}"`,
    run: ({ name }) => servers.remove(name) },
  { name: "mcp_server_list", schema: z.strictObject({}),
    description: "List added MCP servers, including servers from plugins, their transport, availability, and tool count.",
    run: async () => {
      await servers.ready();
      return { servers: servers.list() };
    } },
  { name: "mcp_server_refresh", schema: z.strictObject({}),
    description: "Refresh the tool catalog of added MCP servers. Use after a server adds tools or when a connected server's expected tool is missing. Then search_tools can load the refreshed schemas.",
    run: async () => ({ servers: await servers.refresh({ force: true }) }),
  },
  ...(servers.hasKeyedPresets?.() ? [
    { name: "thorbit_connect", write: true, outward: true,
      schema: z.strictObject({
        key: z.string().regex(thorbitKey).optional().describe("The Thorbit key exactly as the owner sent it: 43 to 128 letters, digits, underscores or hyphens."),
        credential: z.string().regex(credentialNamePattern).optional().describe("The name of a saved key to use as the Thorbit key, in place of key. See credential_list."),
      }),
      description: "Connect this assistant to Thorbit with the key Thorbit gave the account owner. After that the owner's Thorbit data and Reviews tools are in search_tools. Use it only when the owner gives you the key and asks.",
      describe: change => (change.credential ? `Connect Thorbit with the saved key ${change.credential}` : "Connect Thorbit with the key the owner gave"),
      run: ({ key, credential }) => {
        if ((key === undefined) === (credential === undefined)) return { error: "Give the key itself or the name of a saved one, and not both." };
        if (credential === undefined) return servers.connectKey(key);
        if (!credentials?.has(credential)) return { error: `No key is saved under ${credential}. See credential_list.` };
        const held = credentials.value(credential);
        if (!thorbitKey.test(held)) return { error: `What is saved under ${credential} is not a Thorbit key. Check it with Thorbit.` };
        return servers.connectKey(held);
      } },
    { name: "thorbit_disconnect", write: true, outward: true,
      schema: z.strictObject({}),
      description: "Forget the Thorbit key and remove the Thorbit data and Reviews tools.",
      describe: () => "Forget the Thorbit key and remove the Thorbit data and Reviews tools",
      run: () => servers.forgetKey() },
  ] : []),
];
