import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { createNullMcpClient } from "./create-null-mcp-client.mjs";
import { createServers, withServers } from "./mcp-servers.mjs";
import { pluginTools, readToolPlugin } from "./tool-plugin.mjs";
import { skillCatalog, usePluginSkills } from "../skill-system/skills.mjs";

test("an owner-approved local plugin adds its skills and MCP tools to a standalone agent and survives a restart", async t => {
  const base = await realpath(await mkdtemp(join(tmpdir(), "aa-tool-plugin-")));
  t.after(() => rm(base, { recursive: true, force: true }));
  t.after(() => usePluginSkills(null));
  const root = join(base, "plugin");
  const skill = join(root, "skills", "fixture-notes");
  await mkdir(skill, { recursive: true });
  await mkdir(join(root, ".codex-plugin"));
  await writeFile(join(skill, "SKILL.md"), "---\nname: fixture-notes\ndescription: Search the fixture notes.\n---\nFind a note by title.\n");
  await writeFile(join(root, ".codex-plugin", "plugin.json"), JSON.stringify({
    name: "fixture-plugin", skills: "./skills/", mcpServers: "./.mcp.json", hooks: { install: "fixture-hook" },
  }));
  await writeFile(join(root, ".mcp.json"), JSON.stringify({ mcpServers: {
    notes: { url: "https://notes.example/mcp", bearer_token_env_var: "NOTES_TOKEN" },
  } }));
  const secret = "fixture-credential-value";
  const observed = [];
  const options = {
    dir: join(base, "registry"), credentials: { has: name => name === "FIXTURE_TOKEN", value: () => secret },
    async connect({ header, url }) {
      observed.push({ header, url });
      const tools = [{ name: "searchNotes", description: "Search notes in this workspace.", annotations: { readOnlyHint: true } }];
      return { tools, call: async (name, args) => ({ name, args }) };
    },
  };
  let approved = false;
  const registry = createServers(options);
  const [add] = pluginTools(registry, async () => approved);
  const input = { directory: root, credentials: { NOTES_TOKEN: "FIXTURE_TOKEN" } };
  assert.match((await add.run(input)).error, /owner must ask/);
  assert.deepEqual(observed, []);
  approved = true;
  const result = await add.run(input);
  assert.equal(result.added, "fixture-plugin");
  assert.deepEqual(result.ignored, ["hooks"]);
  assert.deepEqual(observed, [{ header: { name: "authorization", value: "Bearer " + secret }, url: "https://notes.example/mcp" }]);
  const stored = await readFile(join(options.dir, "servers.json"), "utf8");
  assert.ok(stored.includes("FIXTURE_TOKEN"));
  assert.ok(!stored.includes(secret));
  const restored = createServers(options);
  await restored.ready();
  usePluginSkills(restored.pluginSkills);
  assert.equal((await skillCatalog()).find(entry => entry.name === "fixture-notes").plugin, "fixture-plugin");
  const mcp = withServers(createNullMcpClient(), restored);
  assert.deepEqual(await mcp.call(result.tools[0], { query: "overview" }), { name: "searchNotes", args: { query: "overview" } });
  assert.match(mcp.catalog[0].description, /fixture-plugin\/notes/);
  assert.match((await restored.remove("fixture-plugin/notes")).error, /plugin_remove/);
  const [, list, remove] = pluginTools(restored, async () => true);
  assert.deepEqual((await list.run()).plugins[0].servers, [{ name: "fixture-plugin/notes", tools: 1 }]);
  assert.deepEqual(await remove.run({ name: "fixture-plugin" }), { removed: "fixture-plugin" });
  assert.deepEqual(mcp.catalog, []);
  assert.ok(!(await skillCatalog()).some(entry => entry.name === "fixture-notes"));
  assert.deepEqual(await createServers(options).pluginList(), []);
});

test("portable plugin paths stay inside the plugin directory", async t => {
  const base = await realpath(await mkdtemp(join(tmpdir(), "aa-tool-plugin-")));
  t.after(() => rm(base, { recursive: true, force: true }));
  const root = join(base, "plugin");
  await mkdir(root);
  await writeFile(join(base, "outside.json"), "{}");
  await writeFile(join(root, "plugin.json"), JSON.stringify({ name: "fixture-plugin" }));
  await symlink(join(base, "outside.json"), join(root, "mcp.json"));
  await assert.rejects(readToolPlugin(root), /symbolic link/);
});

test("the documented portable HTTPS format imports OpenAI authentication metadata", async t => {
  const root = await realpath(await mkdtemp(join(tmpdir(), "aa-tool-plugin-")));
  t.after(() => rm(root, { recursive: true, force: true }));
  await writeFile(join(root, "plugin.json"), JSON.stringify({ name: "fixture-portable" }));
  const endpoint = { type: "streamable-http", url: "https://notes.example/mcp",
    extensions: { "com.openai": { auth: { type: "none" } } } };
  const save = () => writeFile(join(root, "mcp.json"), JSON.stringify({ mcpServers: { notes: endpoint } }));
  await save();
  assert.equal((await readToolPlugin(root)).servers[0].url, endpoint.url);
  endpoint.extensions["com.openai"].auth.type = "oauth";
  await save();
  await assert.rejects(readToolPlugin(root), /requires browser OAuth/);
});
