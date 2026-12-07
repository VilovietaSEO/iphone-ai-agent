import assert from "node:assert/strict";
import { test } from "node:test";
import { addOffers, bindOfferProposals, offerSource, readOfferSources, renderOfferText } from "./proactive-offers.mjs";
import { respondToOfferTool } from "./respond-to-offer.mjs";

const at = 1_000_000;
const thread = { subject: "Northwind domain", messages: [{ id: "question", text: "What is left before pointing the domain?" }] };
const proof = offerSource("gmail_get_thread", { threadId: "northwind-thread" }, thread);
const draft = { title: "Northwind domain reply", workKey: "northwind:domain-handoff",
  whyNow: "Nolan’s domain question is still open and his sheet now marks which pages are cleared for copy.",
  action: "draft_reply", deliverable: "draft a reply to Nolan", sources: [proof] };
const checklist = { title: "Juniper P1 checklist", workKey: "juniper:priority-pages", action: "checklist",
  whyNow: "Dana’s change pack marks thirteen pages as P1.", deliverable: "make the page-by-page checklist", sources: [proof] };
const snapshot = () => ({ history: [], autonomy: {} });

function active(state, candidates) {
  const offers = addOffers(state, candidates, at);
  offers.forEach((offer, index) => Object.assign(offer, {
    status: "offered", offeredAt: at + 100, groupId: "b70c7be3-59c9-4fa4-8db7-7c1a09bcc804", position: index + 1,
  }));
  return offers;
}

test("offers require repeatable read evidence and a related group earns one text", async () => {
  const state = snapshot();
  assert.equal(offerSource("gmail_search_messages", {}, thread), undefined);
  assert.equal(offerSource("gmail_get_thread", {}, { status: "pending" }), undefined);
  const refs = new Map([["thread", { source: proof, result: thread }]]);
  const excerpt = thread.messages[0].text;
  const mapped = bindOfferProposals([{ ...draft, evidence: [{ id: "thread", excerpt }] }], refs);
  assert.equal(mapped[0].sources[0], proof);
  assert.equal(bindOfferProposals([{ ...draft, evidence: [{ id: "wrong-id", excerpt }] }], refs), undefined);
  assert.equal(bindOfferProposals([{ ...draft, evidence: [{ id: "thread", excerpt: "A new launch date was announced." }] }], refs), undefined);
  const added = addOffers(state, [draft, draft, checklist], at);
  assert.equal(added.length, 2);
  assert.match(renderOfferText(added), /1\. Nolan’s domain question.+I can draft a reply to Nolan\./u);
  assert.match(renderOfferText(added), /2\. Dana’s change pack.+I can make the page-by-page checklist\./u);
  assert.deepEqual(addOffers(state, [draft], at + 1000), []);
  added[0].status = "offered";
  assert.deepEqual(addOffers(state, [draft], at + 2 * 24 * 60 * 60_000), []);

  assert.equal(await readOfferSources({ has: () => true, call: () => ({
    ...thread, messages: [...thread.messages, { id: "reply", text: "Already answered." }],
  }) }, added[0], new AbortController().signal), undefined);
});

test("ambiguous acceptance cannot start work, and a numbered acceptance prepares one exact private result", async () => {
  const state = snapshot();
  const [reply, list] = active(state, [draft, checklist]);
  let said = "Yes";
  let generated = 0;
  let reads = 0;
  const tool = respondToOfferTool({ state, now: () => at + 200, ownerText: () => said, mutate: fn => fn(state),
    mcp: { has: () => true, call: async () => { reads++; return thread; } },
    complete: async (messages, tools) => {
      generated++;
      assert.deepEqual(tools, []);
      assert.equal(JSON.parse(messages[1].content).deliverable, checklist.deliverable);
      return { content: "- Page 1: Confirm copy.\n- Page 2: Confirm staging." };
    },
  });
  assert.match((await tool.run({ id: list.id, action: "start" })).error, /does not identify/u);
  assert.equal(reads, 0);
  said = "Start 2";
  assert.match((await tool.run({ id: reply.id, action: "start" })).error, /does not identify/u);
  const result = await tool.run({ id: list.id, action: "start" });
  assert.equal(result.finalDocument.title, checklist.title);
  assert.equal(list.status, "accepted");
  assert.equal(reply.status, "offered");
  assert.equal(generated, 1);
  said = "Hide Northwind domain reply";
  assert.match((await tool.run({ id: reply.id, action: "hide" })).final, /hidden/u);
  assert.equal(reply.status, "dismissed");
  assert.equal(generated, 1);
  assert.equal(reads, 1);
});

test("a later conversation makes an implicit yes unsafe and a changed source retires the named offer", async () => {
  const state = snapshot();
  const [offer] = active(state, [draft]);
  state.history.push({ at: at + 150, user: "Have all my reminders passed?" });
  let said = "Yes";
  const tool = respondToOfferTool({ state, now: () => at + 200, ownerText: () => said, mutate: fn => fn(state),
    mcp: { has: () => true, call: async () => ({ ...thread, messages: [] }) },
    complete: () => assert.fail("A changed offer went to the model."),
  });
  assert.match((await tool.run({ id: offer.id, action: "start" })).error, /does not identify/u);
  said = "Start Northwind domain reply";
  assert.match((await tool.run({ id: offer.id, action: "start" })).final, /source changed/u);
  assert.equal(offer.status, "stale");
});

test("a change pack is re-read by its exact returned artifact ID before building the checklist", async () => {
  const state = snapshot();
  const pack = { artifactId: "pack-returned-by-read", text: "P1: Intake, Staff and Contact. Stage them and capture check output before the morning handoff." };
  const source = offerSource("report_artifact_read", { artifactId: pack.artifactId, offset: 0, maxBytes: 8000 }, pack);
  const [offer] = active(state, [{ ...checklist, sources: [source] }]);
  const tool = respondToOfferTool({ state, now: () => at + 200, ownerText: () => "Start", mutate: fn => fn(state),
    mcp: { has: () => true, call: async (name, args) => {
      assert.equal(name, "report_artifact_read");
      assert.deepEqual(args, { artifactId: pack.artifactId, offset: 0, maxBytes: 8000 });
      return pack;
    } },
    complete: async (messages, tools) => {
      assert.deepEqual(tools, []);
      assert.equal(JSON.parse(messages[1].content).sources[0].text, pack.text);
      return { content: "1. Stage Intake.\n2. Stage Staff.\n3. Stage Contact.\n4. Capture check output." };
    },
  });
  assert.match((await tool.run({ id: offer.id, action: "start" })).finalDocument.markdown, /Capture check output/u);
});
