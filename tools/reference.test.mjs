import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { homedir, tmpdir, userInfo } from "node:os";
import { test } from "node:test";
import { actionTools } from "../assistant/build-action-tools.mjs";
import { createCodingAgents } from "../adapters/coding-agents.mjs";
import { createCredentials } from "../adapters/credentials.mjs";
import { createImageTools } from "../adapters/fal-images.mjs";
import { createFileTools } from "../adapters/local-files.mjs";
import { createServers, serverTools } from "../adapters/mcp-servers.mjs";
import { thorbitPresets } from "../adapters/thorbit-servers.mjs";
import { createSites } from "../cloud/sites.mjs";
import { scheduleTools } from "../autonomy/schedules.mjs";
import { loadSkill, skillCatalog, skillTools, useSkillHome } from "../skill-system/skills.mjs";
import { todoTools } from "../autonomy/todos.mjs";
import { buildReference, referenceFacts } from "./make-reference.mjs";

const nowhere = "/nonexistent/aa-reference";
const written = readFile(new URL("../docs/reference.md", import.meta.url), "utf8");
const built = buildReference();
const listsTool = (page, name) => page.includes(`| \`${name}\` |`);
const keyLike = /\b(?:sk-[A-Za-z0-9_-]{16,}|gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|AKIA[0-9A-Z]{16}|xox[abprs]-[A-Za-z0-9-]{10,}|AIza[0-9A-Za-z_-]{30,})|\b(?=[A-Za-z0-9_-]*[0-9])(?=[A-Za-z0-9_-]*[a-z])(?=[A-Za-z0-9_-]*[A-Z])[A-Za-z0-9_-]{32,}\b/;

test("the reference in docs is byte for byte what the generator builds from the code", async () => {
  assert.ok(await written === await built, "docs/reference.md is out of date: run `node tools/make-reference.mjs`");
});

test("every built-in skill and every tool family appears in the reference", async () => {
  const page = await written;
  const { skills, families, tools } = await referenceFacts();
  const builtIn = await skillCatalog();
  assert.deepEqual(skills.map(skill => skill.name), builtIn.map(skill => skill.name));
  for (const skill of builtIn) assert.ok(listsTool(page, skill.name), `the skill ${skill.name} is missing from the reference`);
  assert.ok(families.length >= 10 && tools.size >= 90, "the generator gathered far fewer tools than the assistant has");
  for (const family of families) {
    assert.ok(page.includes(`\n### ${family.title}\n`), `the tool family ${family.title} has no section in the reference`);
    for (const tool of family.tools) assert.ok(listsTool(page, tool.name), `the tool ${tool.name} is missing from the reference`);
  }
  useSkillHome(`${nowhere}/skills`);
  const builtApart = {
    "site tools": createSites({ roots: { artifact: `${nowhere}/artifacts`, site: `${nowhere}/sites` } }).tools({ state: {}, run: "conversation", ask: async () => false }),
    "image tools": createImageTools({ key: "" }),
    "file tools": createFileTools({ home: nowhere }),
    "MCP server tools": serverTools(createServers({ presets: thorbitPresets })),
    "skill tools": [loadSkill, ...skillTools()],
    "key and password tools": createCredentials({ secureEntry: true }).tools({ run: "conversation" }),
    "Codex and Claude Code tools": createCodingAgents({}).tools({ state: {}, run: "conversation", ask: async () => false }),
    "schedule tools": scheduleTools({ tasks: [] }, Date.now),
    "to-do tools": todoTools({ todos: [] }, Date.now, true),
    "mail, calendar, Zoom and Slack actions": actionTools({ mcp: { has: () => true } }),
  };
  useSkillHome(null);
  for (const [family, members] of Object.entries(builtApart)) {
    assert.ok(members.length, `the ${family} could not be built`);
    for (const tool of members) assert.ok(listsTool(page, tool.name), `${tool.name}, one of the ${family}, is missing from the reference`);
  }
});

test("the reference names no folder of one particular computer and holds nothing that looks like a key", async () => {
  const page = await written;
  for (const place of [homedir(), tmpdir(), nowhere, `/${userInfo().username}/`]) assert.ok(!page.includes(place), `the reference names ${place}`);
  assert.doesNotMatch(page, /\/Users\/|\/home\/|\/private\/|\/var\/folders\/|[A-Z]:\\/);
  assert.doesNotMatch(page, keyLike);
  const secretSettings = page.split("\n").filter(line => /^\| `(?:[A-Z0-9]+_)*(?:KEY|TOKEN|SECRET)(?:_[A-Z0-9]+)*` \|/.test(line));
  assert.ok(secretSettings.length >= 4, "the settings that hold keys are missing from the reference");
  for (const line of secretSettings) assert.match(line, /\| Empty \|$/, "a setting that holds a key shows a value");
});

test("the reference speaks to the reader as you or the owner and never by the placeholder name", async () => {
  assert.doesNotMatch(await written, /\bAlex\b/);
});
