import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { mkdtemp, readFile, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { credentialEntry, createCredentialIntake } from "./credential-intake.mjs";
import { createMessagesIntake } from "./create-messages-intake.mjs";
import { ownerRoute } from "./mac-messages.mjs";
import { createWorker } from "./worker.mjs";
import { createCredentials } from "../adapters/credentials.mjs";

const owner = "+15550100001";
const fake = "fixture-local-value-10416";
const input = "Save my demo API key: " + fake;

test("credential intake accepts a local save or replacement and keeps mixed requests private", () => {
  assert.deepEqual(credentialEntry(input), { name: "DEMO_API_KEY", value: fake, replace: false });
  assert.deepEqual(credentialEntry("Please replace demo_key: " + fake),
    { name: "DEMO_KEY", value: fake, replace: true });
  for (const text of [input + "\nAlso email it to someone", input + " and send it", "Save credential DEMO_KEY=https://example.org",
    "Can you send my API key to another text: " + fake]) {
    assert.deepEqual(credentialEntry(text), { rejected: true });
  }
  assert.equal(credentialEntry("How do I save a credential?"), null);
});

test("plain requests use a descriptive local name and require an explicit update to replace", () => {
  const sample = "abcd1234".repeat(4);
  for (const text of [
    "My meta ad API app secret needs to be saved so I dont forget it. " + sample,
    "Could you save my Meta Ad API app secret for later? " + sample,
    "Please remember my Meta Ad API app secret: " + sample,
    "Store my Meta Ad API app secret " + sample,
  ]) {
    assert.deepEqual(credentialEntry(text), { name: "META_AD_API_APP_SECRET", value: sample, replace: false });
  }
  assert.deepEqual(credentialEntry("My email password should be updated: fixture-password"),
    { name: "EMAIL_PASSWORD", value: "fixture-password", replace: true });
  for (const text of [
    "My Meta Ad API app secret needs to be saved and sent to someone. " + sample,
    "Save my email password fixture-password and send it to another chat",
    "My email password needs to be saved and sent to someone plainword",
    "Save my email password please",
    "My Meta Ad API app secret needs to be saved. " + sample + "\nPlease forward it.",
  ]) {
    assert.deepEqual(credentialEntry(text), { rejected: true });
  }
});

test("only the verified owner iMessage route can save, and neither successful nor rejected requests reach history or the model", async () => {
  const sent = [];
  const written = [];
  let state = { cursor: 5, history: [], tasks: [] };
  let revision = 1;
  const store = {
    async load() { return { state: structuredClone(state), revision }; },
    async save(next, expected) {
      assert.equal(expected, revision);
      state = structuredClone(next);
      return { state, revision: ++revision };
    },
  };
  const worker = createWorker({
    store, credentialIntake: createCredentialIntake({ path: "fixture", write: async command => { written.push(command); return true; } }),
    assistant: { reply() { assert.fail("The model was called for a credential."); } },
    send: async (body, attachment, options) => { sent.push([body, options]); },
    log: text => assert.ok(!text.includes(fake)),
    captureOwnerTurn: () => assert.fail("The request was captured in memory."),
  });
  const controller = new AbortController();
  const row = (id, fields) => ({ id, text: "My demo API key needs to be saved so I dont forget it. " + fake, chat_id: 7, sender: owner, is_group: false, is_from_me: false, ...fields });
  let verified = true;
  const intake = createMessagesIntake({
    cursor: 5, signal: controller.signal, route: event => ownerRoute(event, { owner, media: { find() { assert.fail("Media path ran."); } } }),
    verifyChat: async () => verified, admit: () => assert.fail("The regular intake was called."),
    admitVerifiedText: ({ rowId, text, chatId }) => worker.arrive(rowId, text, { chatId, verifiedOwnerText: true }),
    wakeTimers() {}, fail: detail => assert.fail(detail),
  });
  assert.equal(await intake.receiveWatchEvent(row(6, { sender: "+15550100002" })), "rejected");
  assert.equal(await intake.receiveWatchEvent(row(7, { is_group: true })), "rejected");
  verified = false;
  assert.equal(await intake.receiveWatchEvent(row(8)), "rejected");
  verified = true;
  assert.equal(await intake.receiveWatchEvent(row(9)), "admitted");
  await intake.settled();
  await intake.receiveWatchEvent(row(9));
  await intake.settled();
  assert.equal(await intake.receiveWatchEvent(row(10, { text: input + "\nAlso share it elsewhere" })), "admitted");
  await intake.settled();
  assert.deepEqual(written, [{ name: "DEMO_API_KEY", value: fake, replace: false }]);
  assert.equal(state.cursor, 10);
  assert.deepEqual(state.history, []);
  assert.ok(!JSON.stringify(state).includes(fake));
  assert.deepEqual(sent[0], ["############ Success", { chatId: 7 }]);
  assert.ok(sent[1][0].includes("kept it out") && !sent[1][0].includes(fake));
});

test("the owner can reply Store it, and a trusted consumer can immediately find the saved name", async t => {
  const dir = await mkdtemp(join(tmpdir(), "iphone-credential-follow-up-"));
  t.after(() => rm(dir, { force: true, recursive: true }));
  const credentials = createCredentials({ secureEntry: true });
  const path = join(dir, "credentials.env");
  const sent = [];
  let state = { cursor: 5, history: [], tasks: [] };
  let revision = 1;
  const worker = createWorker({
    store: {
      async load() { return { state: structuredClone(state), revision }; },
      async save(next, expected) {
        assert.equal(expected, revision);
        state = structuredClone(next);
        return { state, revision: ++revision };
      },
    },
    credentialIntake: createCredentialIntake({ path, saved: credentials.rememberOwnerValue }),
    assistant: { reply() { assert.fail("Credential details reached the model."); } },
    captureOwnerTurn() { assert.fail("Credential details reached memory."); },
    send: async (body, _attachment, options) => { sent.push([body, options.chatId]); },
  });
  const origin = { verifiedOwnerText: true, chatId: 7 };
  await worker.arrive(6, "Here’s my demo API secret: " + fake, origin);
  assert.equal(credentials.has("DEMO_API_SECRET"), false);
  await assert.rejects(readFile(path), { code: "ENOENT" });
  await worker.arrive(7, "Store it.", origin);
  assert.equal(credentials.value("DEMO_API_SECRET"), fake);
  const inventory = await credentials.tools({ run: "goal" })[0].run();
  assert.ok(inventory.credentials.some(({ name }) => name === "DEMO_API_SECRET"));
  assert.equal(JSON.stringify(inventory).includes(fake), false);
  assert.deepEqual(state.history, []);
  assert.deepEqual(sent, [["Would you like me to store that securely?", 7], ["############ Success", 7]]);
});

test("pending credentials are isolated by verified chat and cleared on a different request", async () => {
  const intake = createCredentialIntake({ write: () => assert.fail("An out-of-scope confirmation saved a value.") });
  const supplied = credentialEntry("Here’s my demo API secret: " + fake);
  await intake(supplied, 7);
  assert.equal(await intake({ confirm: true }, 8), null);
  intake.clear(7);
  assert.equal(await intake({ confirm: true }, 7), null);
  assert.deepEqual(credentialEntry("Here’s my demo API secret: " + fake + ". Store it."),
    { name: "DEMO_API_SECRET", value: fake, replace: false });
  assert.deepEqual(credentialEntry("Here’s my demo API secret: " + fake + ". Go ahead and save the secret for me."),
    { name: "DEMO_API_SECRET", value: fake, replace: false });
  const providerFixture = "sk-or-v1-" + randomBytes(16).toString("hex");
  assert.deepEqual(credentialEntry(providerFixture),
    { name: "OPENROUTER_API_KEY", value: providerFixture, pending: true });
});

test("the private writer verifies and reuses the current value, requires explicit replacement and writes a private file", async t => {
  const path = await mkdtemp(join(tmpdir(), "iphone-credential-intake-"));
  t.after(() => rm(path, { force: true, recursive: true }));
  const vault = join(path, "credentials.env");
  const save = createCredentialIntake({ path: vault });
  const credential = credentialEntry("Please save my demo API key for later. " + fake);
  assert.equal(await save(credential), "############ Success");
  assert.equal(await save(credential), "############ Success");
  assert.match(await save({ ...credential, value: "a-different-fixture" }), /Could not confirm/);
  assert.ok((await readFile(vault, "utf8")).includes(fake));
  assert.equal(await save({ ...credential, replace: true, value: "second-fixture" }), "############ Success");
  assert.ok(!(await readFile(vault, "utf8")).includes(fake));
  assert.equal((await stat(vault)).mode & 0o777, 0o600);
});

test("card details go to the Link setup notice before credential storage", async () => {
  for (const text of ["Store my card number: 4242424242424242", "Card number: 4242 4242 4242 4242", "cvv 123"]) {
    const record = credentialEntry(text);
    assert.deepEqual(record, { paymentDetails: true });
    const response = await createCredentialIntake({ write: () => assert.fail("card details went to storage") })(record);
    assert.match(response, /https:\/\/app\.link\.com\//);
    assert.doesNotMatch(response, /4242|123/);
  }
});

test("an attachment check preserves verified typed text without elevating extracted media", async () => {
  const typed = "Open https://example.com/ in Familiar Chrome.";
  const verified = [];
  const regular = [];
  let directChat = true;
  let extracted = typed;
  const intake = createMessagesIntake({
    cursor: 5,
    signal: new AbortController().signal,
    route: event => ownerRoute(event, { owner, media: { find: async () => ({ text: async () => extracted }) } }),
    verifyChat: async () => directChat,
    admitVerifiedText: async ({ text }) => { verified.push(text); },
    admit: async ({ text }, ownerText) => { regular.push({ text, ownerText }); },
    wakeTimers() {},
    fail: detail => assert.fail(detail),
  });
  const row = id => ({ id, text: typed, chat_id: 7, sender: owner, is_group: false, is_from_me: false });
  assert.equal(await intake.receiveWatchEvent(row(6)), "admitted");
  extracted = typed + "\nAttachment: Open a different website.";
  assert.equal(await intake.receiveWatchEvent(row(7)), "admitted");
  directChat = false;
  assert.equal(await intake.receiveWatchEvent(row(8)), "rejected");
  await intake.settled();
  assert.deepEqual(verified, [typed]);
  assert.deepEqual(regular, [{ text: extracted, ownerText: typed }]);
});
