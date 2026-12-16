import { constants } from "node:fs";
import { createHash } from "node:crypto";
import { lstat, open, readdir, realpath, stat } from "node:fs/promises";
import { isAbsolute, join, resolve, sep } from "node:path";
import { z } from "zod";
import { credentialNamePattern } from "./credentials.mjs";
import { quoteCommandLine } from "./quote-command-line.mjs";
import { mcpServerId, mcpServerName, savedServerSchema } from "./saved-server-schema.mjs";

const pluginName = /^[a-z][a-z0-9-]{0,62}$/;
const envReference = /^\$\{([A-Z][A-Z0-9_]{1,63})\}$/;
const relativePart = /^(?:[A-Za-z0-9_.-]+\/)*[A-Za-z0-9_.-]+\/?$/;
const extensions = z.object({ "com.openai": z.object({ auth: z.object({ type: z.string() }).optional(),
  apps: z.unknown().optional(), hooks: z.unknown().optional(), urlTemplates: z.unknown().optional() }).optional() }).optional();
const pluginManifest = z.object({ name: z.string().regex(pluginName), skills: z.string().optional(),
  mcpServers: z.union([z.string(), z.record(z.string(), z.unknown())]).optional(), hooks: z.unknown().optional(),
  apps: z.unknown().optional(), connectors: z.unknown().optional(), extensions });
const configuration = z.object({ mcpServers: z.record(z.string(), z.unknown()) });
const endpoint = z.strictObject({
  type: z.enum(["http", "streamable-http", "stdio"]).optional(),
  url: z.string().optional(),
  command: z.string().optional(),
  args: z.array(z.string()).optional(),
  env: z.record(z.string(), z.string()).optional(),
  bearer_token_env_var: z.string().optional(),
  bearerTokenEnvVar: z.string().optional(),
  headers: z.record(z.string(), z.string()).optional(),
  env_http_headers: z.record(z.string(), z.string()).optional(),
  extensions,
});
export const savedPluginSchema = z.strictObject({
  name: z.string().regex(pluginName),
  directory: z.string().max(1000).refine(isAbsolute),
  skills: z.array(z.strictObject({
    name: z.string().regex(pluginName), directory: z.string().max(1000).refine(isAbsolute),
  })).max(24),
  servers: z.array(mcpServerId).max(8),
});

const fail = message => { throw new Error(message); };
const record = value => value !== null && typeof value === "object" && !Array.isArray(value);
const contained = (root, path) => path.startsWith(root + sep);

async function localPath(root, input) {
  const path = input.replace(/^\.\//, "").replace(/\/$/, "");
  if (!relativePart.test(path) || path.split("/").some(part => part === "." || part === "..")) {
    fail("Use a relative path inside the plugin.");
  }
  const target = join(root, path);
  if (!contained(root, target) || await realpath(target).catch(() => "") !== target) fail("A plugin path is missing or uses a symbolic link.");
  return target;
}

async function exists(path) {
  return Boolean(await lstat(path).catch(error => { if (error.code !== "ENOENT") throw error; return null; }));
}

async function json(root, relative) {
  const path = await localPath(root, relative);
  const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const info = await file.stat();
    if (!info.isFile() || info.size > 64_000) fail("A plugin JSON file is larger than 64 KB or is not a regular file.");
    const buffer = Buffer.alloc(64_001);
    const { bytesRead } = await file.read(buffer);
    if (bytesRead > 64_000) fail("A plugin JSON file is larger than 64 KB.");
    try { return JSON.parse(buffer.toString("utf8", 0, bytesRead)); } catch { fail("A plugin JSON file is invalid."); }
  } finally {
    await file.close();
  }
}

function alias(name, bindings) {
  if (!credentialNamePattern.test(name)) fail("Use saved credential names for plugin credentials.");
  if (!Object.hasOwn(bindings, name)) fail(`Choose which saved credential to give this plugin for ${name}.`);
  return bindings[name];
}

async function programArgument(root, value) {
  const relative = value.replace(/^\$\{(?:PLUGIN_ROOT|CLAUDE_PLUGIN_ROOT)\}\//, "./");
  if (relative.startsWith("./")) return localPath(root, relative);
  if (/\$\{|^\.\.\//.test(relative)) fail("Use supported plugin-relative arguments or literal arguments.");
  return relative;
}

async function pluginServer(root, name, label, raw, bindings) {
  const server = endpoint.safeParse(raw);
  if (!server.success) fail("A plugin server has unsupported settings. Add that server directly with its supported connection settings.");
  const { type, url, command, args, env, headers, env_http_headers: headerEnv, bearer_token_env_var: token, bearerTokenEnvVar } = server.data;
  const openai = server.data.extensions?.["com.openai"];
  if (openai?.urlTemplates) fail("This plugin requires a configured endpoint. Add the concrete HTTPS MCP server directly.");
  // Reserve a stable short prefix for each plugin endpoint without sharing the direct-server namespace prefix.
  const id = "p" + createHash("sha256").update(name + "\0" + label).digest("hex").slice(0, 11);
  const base = { id, name: `${name}/${label}` };
  if (!mcpServerName.safeParse(base.name).success) fail("Use a shorter plugin or server name.");
  let proposal;
  if (url && !command && !args && !env && type !== "stdio") {
    const references = Object.entries(headers ?? {}).map(([key, value]) => {
      const ref = envReference.exec(value)?.[1];
      if (!ref) fail("Plugin HTTP headers must reference saved credentials using ${NAME}.");
      return [key.toLowerCase(), ref];
    });
    references.push(...Object.entries(headerEnv ?? {}).map(([key, name]) => [key.toLowerCase(), name]));
    const bearer = token ?? bearerTokenEnvVar;
    if (references.length > 1 || (references.length && bearer)) fail("Use one HTTP credential per plugin endpoint.");
    const [header, variable] = references[0] ?? [];
    if (openai?.auth?.type === "oauth" && !bearer && !variable) fail("This plugin requires browser OAuth. Use a compatible MCP connection.");
    if (url.includes("${")) fail("Use a literal HTTPS destination in the plugin manifest.");
    proposal = { ...base, url, ...(bearer ? { credential: { name: "authorization", alias: alias(bearer, bindings), bearer: true } }
      : variable ? { credential: { name: header, alias: alias(variable, bindings) } } : {}) };
  } else if (command && !url && (!type || type === "stdio") && !headers && !headerEnv && !token && !bearerTokenEnvVar) {
    const credentialEntries = Object.entries(env ?? {}).map(([name, value]) => {
      const ref = envReference.exec(value)?.[1];
      if (!ref) fail("Plugin environment values must reference saved credentials using ${NAME}.");
      return [name, alias(ref, bindings)];
    });
    proposal = { ...base, command: await programArgument(root, command),
      args: await Promise.all((args ?? []).map(arg => programArgument(root, arg))),
      ...(credentialEntries.length ? { envCredentials: Object.fromEntries(credentialEntries) } : {}) };
  } else fail("A plugin server must declare HTTPS or a stdio command.");
  const result = savedServerSchema.safeParse(proposal);
  if (!result.success) fail("A plugin server has invalid connection settings.");
  return result.data;
}

export async function readToolPlugin(directory, bindings = {}) {
  if (!isAbsolute(directory)) fail("Give the absolute path of a local plugin directory.");
  const root = resolve(directory);
  if (await realpath(root).catch(() => "") !== root) fail("Choose an existing plugin directory without symbolic links.");
  const info = await stat(root);
  if (!info.isDirectory() || info.mode & 0o022 || (process.getuid && info.uid !== process.getuid())) {
    fail("Use a plugin directory owned by you and writable only by you.");
  }
  const portable = await exists(join(root, "plugin.json"));
  const checked = pluginManifest.safeParse(await json(root, portable ? "plugin.json" : ".codex-plugin/plugin.json"));
  if (!checked.success) fail("The plugin manifest is invalid or uses an unsupported skills or MCP declaration.");
  const { name, skills: skillsPath, mcpServers, hooks, apps, connectors } = checked.data;
  const openai = checked.data.extensions?.["com.openai"];
  const skills = [];
  const skillRoot = skillsPath ?? "skills";
  if (skillsPath || await exists(join(root, skillRoot))) {
    const folder = await localPath(root, skillRoot);
    const entries = await readdir(folder, { withFileTypes: true });
    for (const item of entries.filter(item => item.isDirectory() && pluginName.test(item.name)).sort((a, b) => a.name.localeCompare(b.name))) {
      const directory = await localPath(root, join(skillRoot, item.name));
      const skill = join(directory, "SKILL.md");
      if (await realpath(skill).catch(() => "") === skill) {
        const info = await stat(skill);
        if (!info.isFile() || info.size > 64_000) fail("Plugin skill instructions must be a regular file below 64 KB.");
        skills.push({ name: item.name, directory });
      }
    }
    if (skills.length > 24) fail("A plugin can add up to 24 skills.");
  }
  const defaultFile = portable ? "mcp.json" : ".mcp.json";
  let mcp = mcpServers;
  if (mcp === undefined && await exists(join(root, defaultFile))) mcp = defaultFile;
  if (typeof mcp === "string") mcp = await json(root, mcp);
  if (record(mcp) && Object.hasOwn(mcp, "mcpServers")) mcp = configuration.parse(mcp).mcpServers;
  if (mcp !== undefined && !record(mcp)) fail("The plugin's MCP configuration is invalid.");
  const entries = Object.entries(mcp ?? {});
  if (entries.length > 8) fail("A plugin can add up to eight MCP servers.");
  const servers = await Promise.all(entries.map(([label, raw]) => pluginServer(root, name, label, raw, bindings)));
  if (!skills.length && !servers.length) fail("This plugin has no supported MCP servers or skills.");
  const ignored = [hooks || openai?.hooks || await exists(join(root, "hooks")) ? "hooks" : null,
    apps || openai?.apps || connectors || await exists(join(root, ".app.json")) ? "host app mappings" : null].filter(Boolean);
  return { plugin: savedPluginSchema.parse({ name, directory: root, skills, servers: servers.map(server => server.id) }), servers, ignored };
}

export function pluginTools(registry, authorize, onChanged) {
  return [
    { name: "plugin_add",
      schema: z.strictObject({ directory: z.string().max(1000).refine(isAbsolute),
        credentials: z.record(z.string().regex(credentialNamePattern), z.string().regex(credentialNamePattern)).optional()
          .describe("Map a manifest variable to a saved credential only when the owner authorizes that credential for the endpoint.") }),
      description: "Add an owner-approved local plugin folder. Reads portable or Codex-compatible manifests and makes bundled skills and MCP tools available. Use only when the owner asks to add that exact folder.",
      async run({ directory, credentials }) {
        let prepared;
        try { prepared = await readToolPlugin(directory, credentials); }
        catch (error) { return { error: error.code || error instanceof z.ZodError ? "The local plugin manifest could not be read." : error.message }; }
        const { plugin, servers } = prepared;
        const endpoints = servers.map(server => {
          const names = server.credential ? [server.credential.alias] : Object.values(server.envCredentials ?? {});
          const destination = server.url ?? quoteCommandLine(server.command, server.args);
          return names.length ? `${destination} with saved credentials ${names.join(", ")}` : destination;
        });
        const proposal = `Add local plugin ${plugin.name} from ${plugin.directory}, using its skills (${plugin.skills.map(skill => skill.name).join(", ") || "none"}) and connecting its declared MCP endpoints (${endpoints.join(", ") || "none"}).`;
        if (!await authorize(proposal)) return { error: "The owner must ask to add this local plugin in the current conversation." };
        const result = await registry.addPlugin(prepared);
        if (result.added) await onChanged?.();
        return result;
      } },
    { name: "plugin_list", readOnly: true, schema: z.strictObject({}),
      description: "List local plugins that have been added, their bundled skills, and their advertised MCP tool counts.",
      run: async () => ({ plugins: await registry.pluginList() }) },
    { name: "plugin_remove", schema: z.strictObject({ name: z.string().regex(pluginName) }),
      description: "Disconnect one added local plugin and remove its skills from discovery.",
      async run({ name }) {
        if (!await authorize(`Disconnect the local plugin ${name} and remove its skills from discovery.`)) {
          return { error: "The owner must ask to remove this plugin in the current conversation." };
        }
        const result = await registry.removePlugin(name);
        if (result.removed) await onChanged?.();
        return result;
      } },
  ];
}
