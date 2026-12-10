import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";
import test from "node:test";
import { distillInstructions } from "../durable-memory/distill-durable-facts.mjs";
import { oneTimeLocationUse } from "../privacy/location-use.mjs";
import { skillCatalog } from "../skill-system/skills.mjs";
import { buildContextMessages, contextMessageRole } from "./build-context-messages.mjs";
import { buildSkillToolMessages } from "./build-skill-tool-messages.mjs";
import { filterAvailablePlaybooks } from "./filter-available-playbooks.mjs";
import { keepSupportedItems } from "./keep-supported-items.mjs";
import { learnedItemsSchema } from "./learned-items-schema.mjs";
import { learnPackets, learningInstructions } from "./learn-packets.mjs";
import { contextPacketSpecs, packetNames, packetSkillName } from "./packet-registry.mjs";
import { plainSystemText } from "./plain-prompt.mjs";
import { renderPackets } from "./render-packets.mjs";
import { dependencyRule, locationEvidenceRule, recallRule, reservationRule, systemText, verificationRule } from "./system-text.mjs";

test("systemText is a non-empty string with no date, time or year in it", () => {
  assert.equal(typeof systemText, "string");
  assert.ok(systemText.length > 0);
  assert.doesNotMatch(systemText, /\b\d{4}-\d{2}-\d{2}\b/);
  assert.doesNotMatch(systemText, /\b\d{1,2}:\d{2}\b/);
  assert.doesNotMatch(systemText, /\b(?:19|20)\d{2}\b/);
  assert.doesNotMatch(systemText, /\b(?:Mon|Tues|Wednes|Thurs|Fri|Satur|Sun)day\b|\b(?:January|February|March|April|June|July|August|September|October|November|December)\s+\d/);
});

test("systemText holds no packet, playbook or connection wording", () => {
  for (const banned of ["Reviewed context", "Tool playbooks", "MCP Scraper"]) assert.ok(!systemText.includes(banned), banned);
});

test("both system prompts use the unified recall rule exactly once with scoped search and fallback", () => {
  assert.match(recallRule, /check saved context before answering or acting, even if you think you remember/);
  assert.match(recallRule, /Use recall_search for durable facts, saved chats and local work/);
  assert.match(recallRule, /If the first search misses, try the name, project or another phrase/);
  assert.match(recallRule, /In recall_search, include a connected source only when Alex asks to search it in his current text/);
  assert.match(recallRule, /Copy the topic phrase in order from the part of the request that names that source/);
  assert.match(recallRule, /When recall_search is unavailable, use memory_recall or conversation_search if offered/);
  for (const prompt of [systemText, plainSystemText]) {
    assert.equal(prompt.split(recallRule).length - 1, 1);
    assert.equal(prompt.split(verificationRule).length - 1, 1);
  }
  assert.match(verificationRule, /narrowest relevant read that the current request and its permissions allow, even when Alex did not name an app/);
  assert.match(verificationRule, /Once you have enough to identify it, go to the live source for the missing fact/);
  assert.match(verificationRule, /fully grounded in what Alex supplied or in settled facts already available, use that material directly/);
});

test("both system prompts tell the agent to make verified dependency fixes reproducible", () => {
  for (const prompt of [systemText, plainSystemText]) {
    assert.equal(prompt.split(dependencyRule).length, 2);
  }
  assert.match(dependencyRule, /versioned setup so a fresh machine downloads them automatically/);
  assert.match(dependencyRule, /pin Python packages.+installed Playwright package to download the browsers/);
  assert.match(dependencyRule, /check whether it already took effect/);
});

test("both prompts keep a temporary hold separate from an actionable provider confirmation", () => {
  for (const prompt of [systemText, plainSystemText]) {
    assert.equal(prompt.split(reservationRule).length - 1, 1);
  }
  assert.match(reservationRule, /OpenTable automation requires provider-approved access/u);
  assert.match(reservationRule, /eligible direct venue route/u);
  assert.match(reservationRule, /open the venue’s current reservation or contact page/u);
  assert.match(reservationRule, /verified direct phone number or official booking link/u);
  assert.match(reservationRule, /temporary hold does not confirm a booking/u);
  assert.match(reservationRule, /check the original reservation before trying again/u);
});

test("both prompts distinguish a shared place from an authorized current observation", () => {
  for (const prompt of [systemText, plainSystemText]) {
    assert.equal(prompt.split(locationEvidenceRule).length, 2);
  }
  assert.match(locationEvidenceRule, /A pin can point anywhere/u);
  assert.match(locationEvidenceRule, /observation time and sufficient accuracy/u);
  assert.match(locationEvidenceRule, /approximate city or region and when the draft was prepared/u);
  for (const prompt of [systemText, plainSystemText, learningInstructions, distillInstructions]) {
    assert.equal(prompt.split(oneTimeLocationUse).length - 1, 1);
  }
  assert.match(oneTimeLocationUse, /standing memory, learned interests, background reviews/u);
  assert.match(oneTimeLocationUse, /explicitly states it as lasting/u);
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

test("an empty or unavailable durable store adds no section", () => {
  assert.doesNotMatch(renderPackets({ durableMemory: { count: 0, oldest: null } }), /Durable memory/);
  assert.doesNotMatch(renderPackets({}), /Durable memory/);
});

test("the durable memory section rounds its count and gives an absolute date", () => {
  const oldest = Date.parse("2026-12-01T04:15:00Z");
  const text = renderPackets({ durableMemory: { count: 27, oldest } });
  assert.match(text, /About 20 durable facts, the oldest from 2026-12-01\. Search them with memory_recall/);
  assert.equal(text, renderPackets({ durableMemory: { count: 29, oldest } }));
});

test("the durable memory section comes after playbooks and before the checkpoint", () => {
  const text = renderPackets({
    playbooks: { mail: "Read mail." },
    durableMemory: { count: 10, oldest: Date.parse("2026-12-01") },
    checkpoint: "## Earlier in this conversation\n\nSummary.",
  });
  assert.deepEqual(text.split("\n").filter(line => line.startsWith("## ")),
    ["## Tool playbooks", "## Durable memory", "## Earlier in this conversation"]);
});

const skillsDir = new URL("../skills/system/", import.meta.url);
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

const digest = text => createHash("sha256").update(text).digest("hex");

test("the first context message keeps the exact bytes of the system text however the packets change", async () => {
  renderPackets({ packetTexts: { user: "# USER\n\n## Facts\n- Born 1990-01-01 at 10:30." }, skills: [{ name: "x", description: "Today is Monday." }], playbooks: { a: "b" }, checkpoint: "Checkpoint 2026-12-04" });
  const fresh = await import(`./system-text.mjs?snapshot=${Date.now()}`);
  const snapshot = digest(fresh.systemText);
  for (const packetsText of ["one", "two", renderPackets({ packetTexts: texts() })]) {
    assert.equal(digest(buildContextMessages({ systemText, packetsText })[0].content), snapshot);
  }
  assert.equal(digest(systemText), snapshot);
});

const loaded = (skill, resource = "SKILL.md") => ({ skill, resource, guidance: `Guidance for ${skill}.` });

test("no loaded skills give no messages", () => {
  assert.deepEqual(buildSkillToolMessages([]), []);
});

test("one loaded skill gives one assistant call and one tool message with the same id", () => {
  const messages = buildSkillToolMessages([loaded("meeting-prep")]);
  assert.equal(messages.length, 2);
  assert.equal(messages[0].role, "assistant");
  assert.equal(messages[0].content, null);
  assert.equal(messages[0].tool_calls.length, 1);
  assert.equal(messages[0].tool_calls[0].function.name, "load_skill");
  assert.equal(messages[1].role, "tool");
  assert.equal(messages[1].tool_call_id, messages[0].tool_calls[0].id);
  assert.equal(messages[1].content, JSON.stringify(loaded("meeting-prep")));
});

test("two loaded skills are sorted by name", () => {
  const messages = buildSkillToolMessages([loaded("zeta"), loaded("alpha", "references/a.md")]);
  assert.deepEqual(messages[0].tool_calls.map(call => call.id), ["skill-alpha-references/a.md", "skill-zeta"]);
  assert.deepEqual(messages.slice(1).map(message => message.tool_call_id), ["skill-alpha-references/a.md", "skill-zeta"]);
});

test("equal input gives equal bytes", () => {
  const input = [loaded("zeta"), loaded("alpha")];
  assert.equal(JSON.stringify(buildSkillToolMessages(input)), JSON.stringify(buildSkillToolMessages([...input].reverse())));
});

const exchanges = [{ at: 1, user: "I always want Neon over a script for databases.", assistant: "Noted." }];
const item = (section, quote = "Neon over a script") => ({ action: "add", section, line: "He prefers Neon.", quote });
const keep = (packetName, items) => keepSupportedItems({ packetName, parsedReply: { items }, exchanges });

test("an item whose quote is not in his words is dropped", () => {
  assert.equal(keep("tools", [item("Prefer", "something he never said")]).items.length, 0);
  assert.equal(keep("tools", [item("Prefer")]).items.length, 1);
});

test("a preferences item with a section outside the four is dropped", () => {
  assert.equal(keep("preferences", [item("Prefer")]).items.length, 0);
  assert.equal(keep("preferences", [item("Never tell me about")]).items.length, 1);
});

test("a tools item with an unknown section is dropped", () => {
  assert.equal(keep("tools", [item("Tell me about")]).items.length, 0);
  assert.equal(keep("tools", [item("Accounts and programs")]).items.length, 1);
});

test("the code stamps note on every kept item", () => {
  assert.deepEqual(keep("memory", [item("Facts")]).items.map(kept => kept.note), ["memory"]);
  assert.equal("quote" in keep("memory", [item("Facts")]).items[0], false);
});

const idlePackets = packetNames.filter(name => contextPacketSpecs[name].review.idle);
const reply = items => ({ tool_calls: [{ function: { name: "save_learned", arguments: JSON.stringify({ items }) } }] });
const supported = (section, line = "He prefers Neon.") => ({ action: "add", section, line, quote: "Neon over a script" });
const fakeSkill = async name => loaded(packetSkillName(name));
const recorder = answer => {
  const calls = [];
  return { calls, complete: async (messages, tools, options) => { calls.push({ messages, tools, options }); return answer(messages, calls.length); } };
};
const learn = (complete, extra = {}) => learnPackets({ complete, exchanges, packetTexts: {}, loadSkillFor: fakeSkill, ...extra });

test("learning makes one call per idle-reviewed packet and none without exchanges", async () => {
  const { calls, complete } = recorder(() => reply([]));
  await learn(complete);
  assert.equal(calls.length, idlePackets.length);
  assert.equal((await learn(complete, { exchanges: [] })).items.length, 0);
  assert.equal(calls.length, idlePackets.length);
});

test("learning counts the packet calls that failed", async () => {
  const { complete } = recorder((messages, count) => count === 1 ? Promise.reject(new Error("timeout")) : reply([]));
  assert.equal((await learn(complete)).failed, 1);
  assert.equal((await learn(recorder(() => reply([])).complete)).failed, 0);
  assert.equal((await learn(complete, { exchanges: [] })).failed, 0);
});

test("the learning system message is constant and the skill arrives as a tool result before the last message", async () => {
  const { calls, complete } = recorder(() => reply([]));
  await learn(complete);
  assert.ok(calls.every(call => call.messages[0].content === learningInstructions));
  for (const { messages } of calls) {
    const toolAt = messages.findIndex(message => message.role === "tool");
    assert.ok(toolAt > 0 && toolAt < messages.length - 1);
    assert.equal(messages.filter(message => message.content?.includes?.("Guidance for packet-")).length, 1);
    assert.equal(messages.at(-1).role, "user");
  }
  assert.equal(new Set(calls.map(call => call.messages[1].content)).size, idlePackets.length);
});

test("a failing call for one packet does not drop the others", async () => {
  const logs = [];
  const { complete } = recorder((messages, count) => {
    if (count === 1) throw new Error("model unavailable");
    return reply([supported(count === 2 ? "Prefer" : "Facts")]);
  });
  const result = await learn(complete, { log: line => logs.push(line) });
  assert.equal(result.items.length, idlePackets.length - 1);
  assert.ok(logs.some(line => line.includes("skipped")));
});

test("interests are requested only in the user call", async () => {
  const { calls, complete } = recorder(() => reply([]));
  await learn(complete, { interests: [{ id: "8a1f8d0e-62f1-4c8e-9d0e-0d8f3f1f9a11", title: "Neon", quote: "Neon", status: "noted" }] });
  for (const { messages, tools } of calls) {
    const isUser = JSON.parse(messages.at(-1).content).packet === "user";
    assert.equal("interests" in JSON.parse(messages.at(-1).content), isUser);
    assert.equal("interests" in tools[0].function.parameters.properties, isUser);
  }
});

test("the combined items never exceed eight", async () => {
  const many = Array.from({ length: 8 }, (_, at) => supported("Facts", `He prefers option number ${at}.`));
  const { complete } = recorder(() => reply(many));
  assert.equal((await learn(complete)).items.length, 8);
});

const everyPlaybook = { mail: "m", crm: "c", research: "r", documents: "d", cloud: "k", chart: "h", tasks: "t" };

test("playbooks: with every tool present nothing is removed", () => {
  assert.deepEqual(filterAvailablePlaybooks(everyPlaybook, () => true), everyPlaybook);
});

test("playbooks: without search_serp the research playbook is removed and only that one", () => {
  const { research, ...rest } = everyPlaybook;
  assert.deepEqual(filterAvailablePlaybooks(everyPlaybook, name => name !== "search_serp"), rest);
});

test("playbooks: without gmail_search_messages the mail playbook is removed", () => {
  assert.equal("mail" in filterAvailablePlaybooks(everyPlaybook, name => name !== "gmail_search_messages"), false);
});

test("playbooks: cloud and the other playbooks with no requirement are always kept", () => {
  const kept = filterAvailablePlaybooks(everyPlaybook, () => false);
  assert.deepEqual(Object.keys(kept), ["documents", "cloud", "chart", "tasks"]);
});

test("systemText tells the assistant to explain earlier work from the original exchange, once", () => {
  const sentence = "When you explain earlier work, use the original exchange, and do not present an inference as what happened.";
  assert.equal(systemText.split(sentence).length - 1, 1);
});

test("a learned quote needs at least twelve characters for an item and eight for a motion", () => {
  const item = quote => ({ items: [{ action: "add", section: "Facts", line: "He likes Neon.", quote }] });
  assert.equal(learnedItemsSchema.safeParse(item("a".repeat(11))).success, false);
  assert.equal(learnedItemsSchema.safeParse(item("a".repeat(12))).success, true);
  const motion = quote => ({ items: [], motions: [{ id: "6f1f0c1e-3c6e-4c53-8f27-0a3f1f0c1e3c", kind: "followed_up", quote }] });
  assert.equal(learnedItemsSchema.safeParse(motion("a".repeat(7))).success, false);
  assert.equal(learnedItemsSchema.safeParse(motion("a".repeat(8))).success, true);
});
