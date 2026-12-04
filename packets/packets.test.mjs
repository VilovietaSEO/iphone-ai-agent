import assert from "node:assert/strict";
import test from "node:test";
import { packetNames, packetSkillName } from "./packet-registry.mjs";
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
