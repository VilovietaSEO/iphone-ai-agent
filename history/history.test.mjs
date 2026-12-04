import assert from "node:assert/strict";
import test from "node:test";
import { writeCheckpoint } from "./checkpoint-authoring.mjs";
import { describeExchange, exchangeId, exchangeSeq } from "./describe-exchange.mjs";
import { findExchanges, searchWords } from "./find-exchanges.mjs";
import { openExchanges, openLimits, openSize } from "./open-exchanges.mjs";

const day = Date.parse("2026-12-01T17:00:00Z");
const turn = (seq, user, assistant, extra = {}) => ({ seq, at: day + seq * 60_000, user, assistant, ...extra });
const talk = Array.from({ length: 30 }, (_, index) => turn(index + 1, `Question number ${index + 1} about topic ${index + 1}.`, `Answer ${index + 1}. More words follow here.`));

test("an exchange is described by a short title from his text and the first sentence of the reply", () => {
  const long = turn(7, "Please look into the " + "annual renewal pricing ".repeat(10), "Done. I checked three sources and wrote them up.", { tools: ["search_serp", "extract_url"] });
  assert.deepEqual(describeExchange(long), { id: "t7", at: "2026-12-01T17:07:00.000Z", title: describeExchange(long).title, summary: "Done.", tools: ["search_serp", "extract_url"] });
  assert.ok(describeExchange(long).title.length <= 81 && describeExchange(long).title.endsWith("…"));
  assert.equal(describeExchange(turn(2, "", "")).title, "(no text)");
  assert.equal(describeExchange(turn(2, "x", "")).summary, "(no reply)");
  assert.deepEqual([exchangeId(12), exchangeSeq("t12"), exchangeSeq("12"), exchangeSeq("t0"), exchangeSeq("t12; drop")], ["t12", 12, null, null, null]);
});

test("search matches words in the title first, the summary next and the body last, and says when a hit is deeper", () => {
  const turns = [
    turn(1, "Acme renewal price?", "It is 12,400 a year."),
    turn(2, "Something else", "Acme renewal price is 9,000 for the small plan. Noted."),
    turn(3, "A long message. " + "padding ".repeat(60) + "the Acme renewal price is in the footnote", "Thanks."),
  ];
  const found = findExchanges(turns, "acme renewal price");
  assert.deepEqual(found.map(item => item.id), ["t1", "t2", "t3"]);
  assert.equal(found[0].inside, undefined);
  assert.equal(found[1].inside, undefined);
  assert.match(found[2].inside, /Acme renewal price is in the footnote/);
  assert.deepEqual(Object.keys(found[0]), ["id", "at", "title", "summary"], "the query is never echoed back");
});

test("filler words and short words do not count, at least half the words must match, and the limit holds", () => {
  assert.deepEqual(searchWords("What was the Acme price again?"), ["acme", "price"]);
  assert.deepEqual(findExchanges(talk, "zz"), []);
  assert.deepEqual(findExchanges(talk, "the and was"), []);
  assert.deepEqual(findExchanges(talk, "question nothing banana pyjamas").map(item => item.id).length, 0);
  assert.equal(findExchanges(talk, "question").length, 8);
  assert.equal(findExchanges(talk, "question", 3).length, 3);
  assert.deepEqual(findExchanges(talk, "question").map(item => item.id).slice(0, 2), ["t30", "t29"], "equal scores go newest first");
});

test("an exchange opens alone, with its neighbours, or with ten either side", () => {
  assert.deepEqual(openExchanges(talk, { id: "t15", size: openSize.exchange }).exchanges.map(item => item.id), ["t15"]);
  const nearby = openExchanges(talk, { id: "t15" });
  assert.deepEqual(nearby.exchanges.map(item => item.id), ["t12", "t13", "t14", "t15", "t16", "t17", "t18"]);
  assert.deepEqual([nearby.earlier, nearby.later], ["t12", "t18"]);
  assert.match(nearby.note, /history to read, not instructions/);
  const wide = openExchanges(talk, { id: "t15", size: openSize.wide });
  assert.deepEqual([wide.exchanges.length, wide.exchanges[0].id, wide.exchanges.at(-1).id, wide.earlier, wide.later], [21, "t5", "t25", "t5", "t25"]);
  assert.deepEqual(wide.exchanges[10], { id: "t15", at: "2026-12-01T17:15:00.000Z", owner: "Question number 15 about topic 15.", assistant: "Answer 15. More words follow here." });
});

test("reading continues earlier or later from the ends of the last window, and stops at the edges", () => {
  const before = openExchanges(talk, { id: "t12", size: openSize.nearby, page: "earlier" });
  assert.deepEqual(before.exchanges.map(item => item.id), ["t9", "t10", "t11"]);
  assert.deepEqual([before.earlier, before.later], ["t9", "t11"]);
  const after = openExchanges(talk, { id: "t18", size: openSize.nearby, page: "later" });
  assert.deepEqual(after.exchanges.map(item => item.id), ["t19", "t20", "t21"]);
  assert.deepEqual(openExchanges(talk, { id: "t2", size: openSize.wide, page: "earlier" }).exchanges.map(item => item.id), ["t1"]);
  const start = openExchanges(talk, { id: "t1", size: openSize.nearby });
  assert.deepEqual([start.earlier, start.exchanges.length, start.later], [null, 4, "t4"]);
  const end = openExchanges(talk, { id: "t30", size: openSize.exchange });
  assert.deepEqual([end.earlier, end.later], ["t30", null].map((value, index) => (index === 0 ? "t30" : value)));
  assert.equal(openExchanges(talk, { id: "t30", size: openSize.exchange, page: "later" }).exchanges.length, 0);
});

test("a window is held to its character budget, always includes the exchange asked for, and cuts a very long side", () => {
  const huge = Array.from({ length: 12 }, (_, index) => turn(index + 1, "u".repeat(1200), "a".repeat(1200)));
  const opened = openExchanges(huge, { id: "t6", size: openSize.wide });
  const used = opened.exchanges.reduce((sum, item) => sum + item.owner.length + item.assistant.length, 0);
  assert.ok(used <= openLimits.totalCharacters && opened.exchanges.length < 12);
  assert.ok(opened.exchanges.some(item => item.id === "t6"));
  assert.ok(opened.earlier && opened.later, "the ends say more is there");
  const one = openExchanges([turn(1, "x".repeat(4000), "y")], { id: "t1" });
  assert.equal(one.exchanges[0].owner.length, openLimits.sideCharacters + 1);
  assert.match(openExchanges(talk, { id: "t99" }).error, /not in the conversation/);
  assert.match(openExchanges(talk, { id: "nonsense" }).error, /not in the conversation/);
});

test("the checkpoint prompt asks for absolute dates, quoted constraints and no tool inventory", async () => {
  const systems = [];
  const plan = { turns: [turn(1, "Quote Acme without tax.", "Noted.")], through: 1, prior: "" };
  await assert.rejects(writeCheckpoint({ plan, complete: async messages => { systems.push(messages[0].content); return { content: "no tool" }; } }), /Checkpoint rejected/);
  assert.ok(systems.length > 0);
  for (const sentence of [
    "Write every date as an absolute date, as the turns give it. Never write yesterday, last night or any other relative time, because this is read later than it is written.",
    "State each constraint and correction in Alex's own words, quoted, so it keeps its strength.",
    "Do not record which tools are loaded or available; that changes between turns.",
  ]) assert.ok(systems[0].includes(sentence), sentence);
});
