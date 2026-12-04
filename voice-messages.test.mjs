import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { createMessagesIntake } from "./imessage/create-messages-intake.mjs";
import { assistantText, emptyOwnerMessage } from "./messages.mjs";
import { createTranscriber, createVoiceMessages, transcriptionAddress, voiceModel, voiceNote, voiceUnread } from "./imessage/voice-messages.mjs";

const owner = "+15551234567";
const hex = text => Buffer.from(text).toString("hex").toUpperCase();
const voiceRow = { id: 41, chat_id: 7, sender: owner, text: "￼", is_from_me: false, is_group: false, attachments: [] };
const cafPath = "~/Library/Messages/Attachments/ab/11/GUID/Audio Message.caf";
const onMac = process.platform === "darwin" && existsSync("/usr/bin/sqlite3") && existsSync("/usr/bin/plutil") && existsSync("/usr/bin/afconvert");

function programs({ rows, words = {}, readable = true }) {
  const calls = [];
  const lists = Array.isArray(rows?.[0]?.[0]) ? [...rows] : [rows];
  const run = async (file, args, options = {}) => {
    calls.push({ file, args, input: options.input });
    if (file === "/usr/bin/sqlite3") {
      if (!readable) return { code: 1, out: Buffer.alloc(0) };
      const list = lists.length > 1 ? lists.shift() : lists[0];
      return { code: 0, out: Buffer.from(list.map(fields => fields.join("|")).join("\n") + "\n") };
    }
    if (file === "/usr/bin/plutil") {
      const said = words[options.input.toString("utf8")];
      return said ? { code: 0, out: Buffer.from(said + "\n") } : { code: 1, out: Buffer.alloc(0) };
    }
    if (file === "/usr/bin/afconvert") {
      await writeFile(args.at(-1), "converted sound");
      return { code: 0, out: Buffer.alloc(0) };
    }
    return { code: 1, out: Buffer.alloc(0) };
  };
  return { calls, run };
}
const soundRow = (info = "", audio = 1) => [audio, "com.apple.coreaudio-format", "", hex(cafPath), hex(info), 1];
const noWait = async () => {};

test("an owner's empty message is the only kind looked at as a voice message, and a typed text never is", () => {
  assert.equal(emptyOwnerMessage(voiceRow, owner), true);
  assert.equal(emptyOwnerMessage({ ...voiceRow, text: "" }, owner), true);
  assert.equal(assistantText(voiceRow, owner), null);
  for (const change of [{ text: "Call Dana" }, { sender: "+15550000000" }, { is_from_me: true }, { is_group: true }, { type: "edited" }, { id: 0 }, { text: 4 }]) {
    assert.equal(emptyOwnerMessage({ ...voiceRow, ...change }, owner), false, JSON.stringify(change));
  }
  assert.equal(emptyOwnerMessage(voiceRow, owner, 41), false, "a row from before the direct line opened cannot carry the prefix, so it is left alone");
  assert.equal(emptyOwnerMessage(voiceRow, owner, 40), true);
});

test("a voice message is read from Apple's own transcription in the Messages database, with nothing sent anywhere", async () => {
  const { calls, run } = programs({ rows: [soundRow("the plist")], words: { "the plist": "Remind me to call Dana at three thirty." } });
  const logged = [];
  let asked = 0;
  const voice = createVoiceMessages({ database: "/data/chat.db", home: "/Users/sam", run, wait: noWait, log: line => logged.push(line), transcribe: async () => { asked += 1; return "no"; } });
  const found = await voice.find(voiceRow);
  assert.equal(await found.text(), `${voiceNote}\nRemind me to call Dana at three thirty.`);
  assert.equal(asked, 0);
  assert.deepEqual(calls.map(call => call.file), ["/usr/bin/sqlite3", "/usr/bin/plutil"]);
  assert.deepEqual(calls[0].args.slice(0, 2), ["-readonly", "/data/chat.db"]);
  assert.match(calls[0].args[2], /where m\.rowid = 41;$/);
  assert.deepEqual(calls[1].args, ["-extract", "audio-transcription", "raw", "-o", "-", "-"]);
  assert.deepEqual(logged, ["A voice message was read from Apple's transcription."]);
  assert.ok(!logged.join(" ").includes("Dana"), "the log never carries what was said");
});

test("a photo or a file with no words is not a voice message and costs one look, with no waiting", async () => {
  const { calls, run } = programs({ rows: [[0, "public.jpeg", "image/jpeg", hex("~/Library/Messages/Attachments/x/IMG_1.jpeg"), "", 1]] });
  let waits = 0;
  const voice = createVoiceMessages({ run, wait: async () => { waits += 1; } });
  assert.equal(await voice.find(voiceRow), null);
  assert.equal(calls.length, 1);
  assert.equal(waits, 0);
});

test("an empty message with nothing attached is looked at again before it is left alone, and a row id that is not a number is never put in a query", async () => {
  const { calls, run } = programs({ rows: [[0, "", "", "", "", 0]] });
  let waits = 0;
  const voice = createVoiceMessages({ run, wait: async () => { waits += 1; } });
  assert.equal(await voice.find(voiceRow), null);
  assert.equal(calls.length, 3);
  assert.equal(waits, 2);
  const strange = programs({ rows: [soundRow()] });
  assert.equal(await createVoiceMessages({ run: strange.run, wait: noWait }).find({ ...voiceRow, id: "41; drop table message" }), null);
  assert.equal(strange.calls.length, 0);
});

test("a transcription written a moment after the message is picked up on the next look", async () => {
  const { calls, run } = programs({ rows: [[soundRow("")], [soundRow("late")]], words: { late: "Two eggs, please." } });
  const voice = createVoiceMessages({ run, wait: noWait });
  assert.equal(await (await voice.find(voiceRow)).text(), `${voiceNote}\nTwo eggs, please.`);
  assert.equal(calls.filter(call => call.file === "/usr/bin/sqlite3").length, 2);
});

test("a voice message with no transcription from Apple is converted and transcribed, once, and the cost is recorded", async t => {
  const home = await mkdtemp(join(tmpdir(), "aa-voice-test-"));
  t.after(() => rm(home, { recursive: true, force: true }));
  const sound = join(home, "Audio Message.caf");
  await writeFile(sound, "opus sound");
  const { calls, run } = programs({ rows: [[1, "com.apple.coreaudio-format", "", hex(sound), "", 1]] });
  const requests = [];
  const usage = [];
  const before = (await readdir(tmpdir())).filter(name => name.startsWith("aa-voice-") && !name.startsWith("aa-voice-test-"));
  const transcribe = createTranscriber({ key: "sk-or-the-key", run, onUsage: item => usage.push(item),
    request: async (address, options) => {
      requests.push({ address, options });
      return { ok: true, json: async () => ({ text: " Order the shingles Friday. ", usage: { seconds: 4, cost: 0.00001 } }) };
    } });
  const logged = [];
  const voice = createVoiceMessages({ run, wait: noWait, transcribe, log: line => logged.push(line) });
  const found = await voice.find(voiceRow);
  assert.equal(requests.length, 0, "nothing is sent while the message is only being looked at");
  assert.equal(await found.text(), `${voiceNote}\nOrder the shingles Friday.`);
  assert.equal(requests.length, 1);
  assert.equal(requests[0].address, transcriptionAddress);
  assert.equal(requests[0].options.headers.authorization, "Bearer sk-or-the-key");
  assert.deepEqual(JSON.parse(requests[0].options.body), { model: voiceModel, input_audio: { data: Buffer.from("converted sound").toString("base64"), format: "m4a" } });
  const convert = calls.find(call => call.file === "/usr/bin/afconvert");
  assert.deepEqual(convert.args.slice(0, 9), ["-f", "m4af", "-d", "aac", "-b", "32000", "-c", "1", sound]);
  assert.deepEqual(usage, [{ seconds: 4, cost: 0.00001 }]);
  assert.deepEqual(logged, ["A voice message was read from its own transcription."]);
  const after = (await readdir(tmpdir())).filter(name => name.startsWith("aa-voice-") && !name.startsWith("aa-voice-test-"));
  assert.deepEqual(after, before, "the converted copy is removed");
});

test("when the words cannot be had the assistant is told so instead of the message vanishing", async t => {
  const home = await mkdtemp(join(tmpdir(), "aa-voice-test-"));
  t.after(() => rm(home, { recursive: true, force: true }));
  const sound = join(home, "Audio Message.caf");
  await writeFile(sound, "opus sound");
  const rows = [[1, "com.apple.coreaudio-format", "", hex(sound), "", 1]];
  const off = createVoiceMessages({ run: programs({ rows }).run, wait: noWait });
  assert.equal(await (await off.find(voiceRow)).text(), voiceUnread);
  for (const request of [async () => ({ ok: false, status: 402 }), async () => { throw new Error("offline"); }, async () => ({ ok: true, json: async () => ({ text: "  " }) })]) {
    const { run } = programs({ rows });
    const voice = createVoiceMessages({ run, wait: noWait, transcribe: createTranscriber({ key: "k", run, request }) });
    assert.equal(await (await voice.find(voiceRow)).text(), voiceUnread);
  }
  const gone = createVoiceMessages({ run: programs({ rows: [[1, "com.apple.coreaudio-format", "", hex(join(home, "missing.caf")), "", 1]] }).run, wait: noWait, fileTries: 2,
    transcribe: async () => assert.fail("a file that never arrived is not sent") });
  assert.equal(await (await gone.find(voiceRow)).text(), voiceUnread);
});

test("without access to the Messages database the attachment the watcher listed is used, and an empty row with none listed is left alone", async t => {
  const home = await mkdtemp(join(tmpdir(), "aa-voice-test-"));
  t.after(() => rm(home, { recursive: true, force: true }));
  await writeFile(join(home, "note.caf"), "opus sound");
  const { run } = programs({ readable: false });
  const paths = [];
  const voice = createVoiceMessages({ home, run, wait: noWait, transcribe: async path => { paths.push(path); return "From the listed file."; } });
  assert.equal(await voice.find(voiceRow), null);
  const listed = { ...voiceRow, attachments: [
    { original_path: join(home, "photo.jpeg"), mime_type: "image/jpeg", uti: "public.jpeg" },
    { original_path: join(home, "sticker.caf"), uti: "com.apple.coreaudio-format", is_sticker: true },
    { filename: "~/note.caf", uti: "com.apple.coreaudio-format", missing: false },
  ] };
  assert.equal(await (await voice.find(listed)).text(), `${voiceNote}\nFrom the listed file.`);
  assert.deepEqual(paths, [join(home, "note.caf")]);
});

test("a very long transcription is cut where a typed text would be", async () => {
  const { run } = programs({ rows: [soundRow("long")], words: { long: "a".repeat(12_500) } });
  const text = await (await createVoiceMessages({ run, wait: noWait }).find(voiceRow)).text();
  assert.equal(text, `${voiceNote}\n${"a".repeat(12_000)}\n[The runtime cut this transcription off here at 12,000 characters.]`);
});

test("intake looks first, checks the chat second and only then reads the words, so nothing is paid for a message that is not admitted", async () => {
  const steps = [];
  const make = ({ found = true, verified = true } = {}) => {
    const admitted = [];
    const intake = createMessagesIntake({
      cursor: 1, signal: new AbortController().signal, baseline: async () => {}, wakeTimers() {}, fail: message => steps.push(`fail ${message}`),
      route: row => (row.text === "typed" ? "typed" : { find: async () => { steps.push("find"); return found ? { text: async () => { steps.push("text"); return "the words"; } } : null; } }),
      verifyChat: async () => { steps.push("verify"); return verified; },
      admit: async message => { admitted.push(message); },
    });
    return { intake, admitted };
  };
  const heard = make();
  assert.equal(await heard.intake.receiveWatchEvent(voiceRow), "admitted");
  await heard.intake.settled();
  assert.deepEqual(steps.splice(0), ["find", "verify", "text"]);
  assert.deepEqual(heard.admitted, [{ rowId: 41, text: "the words", chatId: 7 }]);
  assert.equal(await make({ found: false }).intake.receiveWatchEvent(voiceRow), "rejected");
  assert.deepEqual(steps.splice(0), ["find"]);
  assert.equal(await make({ verified: false }).intake.receiveWatchEvent(voiceRow), "rejected");
  assert.deepEqual(steps.splice(0), ["find", "verify"]);
  const typed = make();
  assert.equal(await typed.intake.receiveWatchEvent({ ...voiceRow, text: "typed" }), "admitted");
  await typed.intake.settled();
  assert.deepEqual(steps.splice(0), ["verify"]);
  assert.deepEqual(typed.admitted, [{ rowId: 41, text: "typed", chatId: 7 }]);
});

test("the real programs on a Mac read a transcription out of a database shaped like the Messages one, and convert a real recording", { skip: !onMac }, async t => {
  const home = await mkdtemp(join(tmpdir(), "aa-voice-test-"));
  t.after(() => rm(home, { recursive: true, force: true }));
  const database = join(home, "chat.db");
  const plist = join(home, "info.plist");
  await writeFile(plist, '<?xml version="1.0" encoding="UTF-8"?><plist version="1.0"><dict><key>audio-transcription</key><string>Pick up the permit | then call me.\nSecond line.</string><key>file-size</key><integer>12</integer></dict></plist>');
  execFileSync("/usr/bin/plutil", ["-convert", "binary1", plist]);
  execFileSync("/usr/bin/sqlite3", [database, [
    "create table message (is_audio_message integer);",
    "create table attachment (filename text, uti text, mime_type text, user_info blob);",
    "create table message_attachment_join (message_id integer, attachment_id integer);",
    "insert into message (rowid, is_audio_message) values (41, 1), (42, 0), (43, 1);",
    `insert into attachment (rowid, filename, uti, user_info) values (1, '${cafPath}', 'com.apple.coreaudio-format', readfile('${plist}'));`,
    "insert into attachment (rowid, filename, uti, mime_type) values (2, '~/Library/Messages/Attachments/x/IMG_1.heic', 'public.heic', 'image/heic');",
    `insert into attachment (rowid, filename, uti) values (3, '${join(home, "said.caf")}', 'com.apple.coreaudio-format');`,
    "insert into message_attachment_join values (41, 1), (42, 2), (43, 3);",
  ].join("\n")]);
  const voice = createVoiceMessages({ database, home, wait: noWait });
  assert.equal(await (await voice.find(voiceRow)).text(), `${voiceNote}\nPick up the permit | then call me.\nSecond line.`);
  assert.equal(await voice.find({ ...voiceRow, id: 42 }), null);
  assert.equal(await voice.find({ ...voiceRow, id: 99 }), null);

  execFileSync("/usr/bin/say", ["-o", join(home, "said.aiff"), "Order the shingles on Friday."]);
  execFileSync("/usr/bin/afconvert", ["-f", "caff", "-d", "opus", join(home, "said.aiff"), join(home, "said.caf")]);
  let sent;
  const transcribe = createTranscriber({ key: "k", request: async (address, options) => {
    sent = JSON.parse(options.body);
    return { ok: true, json: async () => ({ text: "Order the shingles on Friday." }) };
  } });
  const heard = createVoiceMessages({ database, home, wait: noWait, transcribe });
  assert.equal(await (await heard.find({ ...voiceRow, id: 43 })).text(), `${voiceNote}\nOrder the shingles on Friday.`);
  const sound = Buffer.from(sent.input_audio.data, "base64");
  assert.equal(sound.subarray(4, 8).toString("latin1"), "ftyp", "what is sent is an MPEG-4 sound file");
  assert.ok(sound.length > 2_000);
});

test("voice fallback names the missing OpenRouter key without sending an attachment", async () => {
  const { run, calls } = programs({ rows: [[1, "com.apple.coreaudio-format", "", hex("/fixture/audio.caf"), "", 1]] });
  const voice = createVoiceMessages({ run, wait: noWait, missingOpenRouterKey: true });
  assert.match(await (await voice.find(voiceRow)).text(), /no OpenRouter key is configured/);
  assert.ok(!calls.some(call => call.file === "/usr/bin/afconvert"));
});
