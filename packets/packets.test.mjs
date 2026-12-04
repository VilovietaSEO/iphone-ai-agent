import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import test from "node:test";
import { skillCatalog } from "../skills.mjs";
import { buildContextMessages, contextMessageRole } from "./build-context-messages.mjs";
import { contextPacketSpecs, packetNames, packetSkillName } from "./packet-registry.mjs";
import { renderPackets } from "./render-packets.mjs";
import { systemText } from "./system-text.mjs";

test("systemText is a non-empty string", () => {
  assert.equal(typeof systemText, "string");
  assert.ok(systemText.length > 0);
});

test("systemText holds no packet, playbook or connection wording", () => {
  for (const banned of ["Reviewed context", "Tool playbooks", "MCP Scraper"]) assert.ok(!systemText.includes(banned), banned);
});

test("systemText names every packet skill", () => {
  for (const name of packetNames) assert.ok(systemText.includes(packetSkillName(name)), name);
});

const texts = () => Object.fromEntries(packetNames.map(name => [name, contextPacketSpecs[name].template]));
const sectionOf = (text, heading) => text.split("\n## ").find(part => part.startsWith(heading));

test("headings appear in packetNames order", () => {
  const text = renderPackets({ packetTexts: texts() });
  const positions = packetNames.map(name => text.indexOf(`## ${contextPacketSpecs[name].heading}\n`));
  assert.ok(positions.every(at => at >= 0));
  assert.deepEqual([...positions].sort((a, b) => a - b), positions);
});

test("identical inputs give identical output and one changed packet changes only its section", () => {
  const packetTexts = texts();
  const text = renderPackets({ packetTexts });
  assert.equal(text, renderPackets({ packetTexts }));
  const changed = renderPackets({ packetTexts: { ...packetTexts, memory: "# MEMORY\n\n## Facts\n- Sam is COO.\n" } });
  assert.notEqual(text, changed);
  for (const name of packetNames.filter(other => other !== "memory")) {
    const heading = contextPacketSpecs[name].heading;
    assert.equal(sectionOf(text, heading), sectionOf(changed, heading), name);
  }
  assert.match(changed, /- Sam is COO\./);
});

test("an empty packet renders as nothing saved yet", () => {
  assert.match(renderPackets({ packetTexts: { user: "# USER\n\n## Basics\n" } }), /## Alex\n\n_Nothing saved yet\._/);
});

test("with no packet texts only the three trailing sections render", () => {
  const text = renderPackets({ skills: [{ name: "meeting-prep", description: "Prepares a meeting." }], playbooks: { mail: "Read mail." }, checkpoint: "## Earlier in this conversation\n\nSummary." });
  const headings = text.split("\n").filter(line => /^## /.test(line));
  assert.deepEqual(headings, ["## Skills", "## Tool playbooks", "## Earlier in this conversation"]);
  assert.match(text, /- \*\*meeting-prep\*\*: Prepares a meeting\./);
});

test("a checkpoint with the compaction note is rendered last and unchanged", () => {
  const checkpoint = "## Earlier in this conversation\n\n_Older turns were compacted. Nothing was deleted. Use conversation_search and conversation_open to read them._\n\nSummary.";
  const text = renderPackets({ packetTexts: texts(), playbooks: { mail: "Read mail." }, checkpoint });
  assert.ok(text.trimEnd().endsWith(checkpoint));
  assert.equal(text.split("## Earlier in this conversation").length - 1, 1);
});

const skillsDir = new URL("../skills/", import.meta.url);
const nineHeadings = ["Purpose", "What belongs here", "What does not belong", "Evidence", "When Alex asks for a change", "When reviewing automatically", "Output", "Limits"];

test("the skill catalog lists a skill for every packet", async () => {
  const names = (await skillCatalog()).map(skill => skill.name);
  for (const name of packetNames) assert.ok(names.includes(packetSkillName(name)), name);
});

test("every packet skill has the nine headings in order", async () => {
  for (const name of packetNames) {
    const text = await readFile(new URL(`${packetSkillName(name)}/SKILL.md`, skillsDir), "utf8");
    const headings = text.split("\n").filter(line => /^#{1,2} /.test(line));
    assert.match(headings[0], new RegExp(`^# Packet: ${contextPacketSpecs[name].title}$`));
    assert.deepEqual(headings.slice(1), nineHeadings.map(heading => `## ${heading}`), name);
  }
});

test("the packet names and the packet skill folders match", async () => {
  const folders = (await readdir(skillsDir)).filter(name => name.startsWith("packet-")).sort();
  assert.deepEqual(folders, packetNames.map(packetSkillName).sort());
});

test("self-upkeep names every packet skill", async () => {
  const text = await readFile(new URL("self-upkeep/SKILL.md", skillsDir), "utf8");
  for (const name of packetNames) assert.ok(text.includes(packetSkillName(name)), name);
});

test("the context messages have the given roles and contents", () => {
  const messages = buildContextMessages({ systemText: "rules", packetsText: "packets" });
  assert.deepEqual(messages, [{ role: "system", content: "rules" }, { role: contextMessageRole, content: "packets" }]);
});

test("the first context message is the same for two different packets texts", () => {
  const first = buildContextMessages({ systemText, packetsText: "one" })[0];
  assert.deepEqual(first, buildContextMessages({ systemText, packetsText: "two" })[0]);
});
