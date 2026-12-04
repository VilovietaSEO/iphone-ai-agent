import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { createAutonomy } from "../autonomy/create-autonomy.mjs";
import { createDurableStore } from "../durable-memory/create-durable-store.mjs";
import { createTranscript } from "../history/create-transcript.mjs";
import { openMemoryDatabase } from "../memory/open-memory-database.mjs";
import { createAssistant } from "./create-assistant.mjs";

const now = Date.parse("2026-12-04T17:00:00Z");
const zone = "UTC";
const state = () => ({ zone, tasks: [], history: [] });
const event = { title: "Acme renewal call", who: ["Morgan Chen"], start: now + 60_000, end: now + 600_000 };
const prepare = { category: "upkeep", instruction: "Prepare Alex for a meeting", nextAt: now, focus: { kind: "prep", event } };
const call = (name, args, id = name) => ({ id, type: "function", function: { name, arguments: JSON.stringify(args) } });
const reply = (...tool_calls) => ({ tool_calls });

function resultById(messages, id) {
  const message = messages.find(item => item.role === "tool" && item.tool_call_id === id);
  return JSON.parse(message.content);
}

test("meeting prep recalls the latest Acme decision and checks the sent quote before briefing", async t => {
  const dir = await mkdtemp(join(tmpdir(), "meeting-prep-memory-"));
  const database = openMemoryDatabase({ file: join(dir, "memory.db") });
  t.after(async () => { database.close(); await rm(dir, { recursive: true, force: true }); });
  const durableStore = createDurableStore({ database });
  const transcript = createTranscript({ dir });
  const oldWords = "Hold firm on Acme’s price.";
  const newWords = "I approved a 5% exception for the Acme renewal.";
  const oldDate = now - 30 * 86_400_000;
  await transcript.append({ user: oldWords, assistant: "Understood.", at: oldDate });
  await transcript.append({ user: newWords, assistant: "Understood.", at: now - 1000 });
  await transcript.append({ user: "Unrelated private exchange.", assistant: "Noted.", at: now });
  await transcript.append({ user: "Another acme note.", assistant: "Noted.", at: oldDate });
  durableStore.add({ fact: oldWords, kind: "decision", source: "chat", quote: oldWords,
    firstTurn: 1, lastTurn: 4, observedAt: oldDate });
  durableStore.add({ fact: "Morgan Chen prefers a written agenda.", kind: "preference", source: "packet", observedAt: now - 1500 });
  durableStore.add({ fact: "The Globex renewal call has been postponed.", kind: "decision", source: "packet", observedAt: now });

  const mcp = {
    reads: [{ name: "gmail_get_thread", description: "Read the latest connected thread.", inputSchema: { type: "object" } }],
    async call(name) {
      if (name === "memory_get") return { ok: false, error: "note not found" };
      assert.equal(name, "gmail_get_thread");
      return { latest: "The revised quote with the 5% exception was sent to Acme yesterday.", sent: true };
    },
  };
  const autonomy = createAutonomy({ mcp, zone, now: () => now });
  await autonomy.start();
  let round = 0;
  const assistant = createAssistant({ mcp, autonomy, transcript, durableStore, statePath: "state", now: () => now,
    async complete(messages, tools) {
      const offered = tools.map(tool => tool.function.name);
      if (round++ === 0) {
        assert.ok(offered.includes("memory_recall"));
        assert.ok(offered.includes("conversation_open"));
        assert.ok(!offered.includes("conversation_search"));
        assert.ok(messages.some(message => message.content?.includes("distinguish what he approved from what actually went out")));
        return reply(call("memory_recall", {}), call("gmail_get_thread", { thread: "acme" }));
      }
      if (round === 2) {
        const recalled = resultById(messages, "memory_recall");
        assert.deepEqual(new Set(recalled.matches.map(match => match.fact)), new Set([oldWords, "Morgan Chen prefers a written agenda."]));
        assert.deepEqual(recalled.recent.map(({ id, owner }) => ({ id, owner })), [{ id: "t2", owner: newWords }]);
        assert.ok(recalled.matches.every(match => !Object.hasOwn(match, "quote")));
        return reply(call("conversation_open", { id: "t2" }, "confirmed"), call("conversation_open", { id: "t3" }, "unrelated"),
          call("standing_note_edit", { note: "memory", action: "add", section: "Facts", line: "A new fact.", evidence: recalled.evidenceId }, "write"));
      }
      const source = resultById(messages, "confirmed");
      const thread = resultById(messages, "gmail_get_thread");
      assert.match(resultById(messages, "unrelated").error, /no owner text related to this meeting/);
      assert.match(resultById(messages, "write").error, /evidence ID of a successful read/);
      assert.deepEqual(source.exchanges.map(({ id, owner }) => ({ id, owner })), [{ id: "t2", owner: newWords }]);
      assert.ok(!Object.hasOwn(source.exchanges[0], "assistant"));
      return reply(call("report_upkeep", { disposition: "prepared", summary: "Checked the latest approval and sent quote.",
        eventKey: "acme-renewal", evidence: [source.evidenceId, thread.evidenceId], message: source.exchanges[0].owner,
        document: { title: "Acme renewal", markdown: `${source.exchanges[0].owner} (${source.exchanges[0].id})\n\n${thread.data.latest}` } }));
    },
  });
  const report = await assistant.run(state(), prepare);
  assert.equal(report.disposition, "prepared");
  assert.match(report.document.markdown, /5% exception.*\(t2\)/);
  assert.match(report.document.markdown, /was sent to Acme yesterday/);
});

test("background recall stays limited to meeting prep and a failed lookup can fall back", async () => {
  const mcp = { reads: [], async call() { return { ok: false, error: "note not found" }; } };
  const autonomy = createAutonomy({ mcp, zone });
  await autonomy.start();
  const durableStore = { search() { throw new Error("Fixture store unavailable"); } };
  const names = [];
  const assistant = createAssistant({ mcp, autonomy, durableStore, statePath: "state",
    async complete(messages, tools) {
      const offered = tools.map(tool => tool.function.name);
      names.push(offered);
      if (offered.includes("memory_recall")) {
        if (!messages.some(message => message.tool_call_id === "memory_recall")) return reply(call("memory_recall", {}));
        assert.ok(resultById(messages, "memory_recall").error);
      }
      return reply(call("report_upkeep", { disposition: "quiet", summary: "No additional evidence." }));
    },
  });
  assert.equal((await assistant.run(state(), prepare)).disposition, "quiet");
  assert.equal((await assistant.run(state(), { ...prepare, focus: { kind: "debrief", event } })).disposition, "quiet");
  assert.equal((await assistant.run(state(), { ...prepare, focus: undefined })).disposition, "quiet");
  assert.ok(names[0].includes("memory_recall"));
  assert.ok(!names[0].includes("conversation_open"));
  assert.ok(names.slice(-2).every(offered => !offered.includes("memory_recall")));
});
