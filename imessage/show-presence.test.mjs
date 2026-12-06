import assert from "node:assert/strict";
import { test } from "node:test";
import { createPresence, presenceLevel } from "./show-presence.mjs";

const owner = "+15551234567";
const noWait = async () => {};

function recorder(failing = () => false) {
  const ran = [];
  const run = async (program, given) => {
    const step = program === "/usr/bin/open" ? "open " + given[0] : given.join(" ").includes("key code 51") ? "clear" : "type";
    ran.push(step);
    return { code: failing(step) ? 1 : 0, out: Buffer.alloc(0) };
  };
  return { ran, run };
}

test("it opens the owner's conversation, types to show the dots, and clears its placeholder", async () => {
  const { ran, run } = recorder();
  const presence = createPresence({ owner, run, wait: noWait, refreshMs: 1_000_000 });
  assert.equal(await presence.noticeOwnerText(), true);
  assert.deepEqual(ran, ["open imessage://" + owner, "type"], "opening the conversation is what marks the text read and puts it on screen for a tapback");
  await presence.stopTyping();
  assert.deepEqual(ran.slice(2), ["clear"]);
  await presence.stopTyping();
  assert.equal(ran.length, 3, "an empty box is not cleared again");
});

test("the conversation can mark the text read after a quick answer without starting typing", async () => {
  const { ran, run } = recorder();
  const settled = Promise.withResolvers();
  let working = true;
  const presence = createPresence({ owner, run, wait: () => settled.promise });
  const noticed = presence.noticeOwnerText(() => working);
  working = false;
  settled.resolve();
  assert.equal(await noticed, true);
  await presence.stopTyping();
  assert.deepEqual(ran, ["open imessage://" + owner]);
});

test("cleanup waits for an in-flight typing refresh and skips overlapping refreshes", async t => {
  t.mock.timers.enable({ apis: ["setInterval"] });
  const refreshed = Promise.withResolvers();
  const { ran, run } = recorder();
  const presence = createPresence({ owner, wait: noWait, refreshMs: 10, async run(program, args) {
    const result = await run(program, args);
    if (ran.length === 3) await refreshed.promise;
    return result;
  } });
  await presence.noticeOwnerText();
  t.mock.timers.tick(20);
  const stopped = presence.stopTyping();
  assert.deepEqual(ran, ["open imessage://" + owner, "type", "type"]);
  refreshed.resolve();
  await stopped;
  assert.deepEqual(ran, ["open imessage://" + owner, "type", "type", "clear"]);
});

test("the read level opens the conversation and never types", async () => {
  const { ran, run } = recorder();
  const presence = createPresence({ owner, level: presenceLevel.read, run, wait: noWait });
  await presence.noticeOwnerText();
  await presence.stopTyping();
  assert.deepEqual(ran, ["open imessage://" + owner]);
});

test("a failure is logged once and that part stays off, and Return is never pressed", async () => {
  const logged = [];
  const blocked = recorder(step => step === "type");
  const noDots = createPresence({ owner, run: blocked.run, wait: noWait, log: line => logged.push(line) });
  await noDots.noticeOwnerText();
  await noDots.noticeOwnerText();
  await noDots.stopTyping();
  assert.deepEqual(blocked.ran, ["open imessage://" + owner, "type", "open imessage://" + owner], "typing is not tried again and nothing is cleared");
  assert.deepEqual(logged, ["The typing dots could not be shown, so they are off until the assistant restarts. The Messages window has to be on an unlocked screen."]);

  const closed = recorder(step => step.startsWith("open"));
  const noWindow = createPresence({ owner, run: closed.run, wait: noWait, log: line => logged.push(line) });
  assert.equal(await noWindow.noticeOwnerText(), false);
  assert.equal(await noWindow.noticeOwnerText(), false);
  assert.deepEqual(closed.ran, ["open imessage://" + owner]);
  assert.match(logged.at(-1), /could not be opened in Messages/);

  const scripts = [];
  const watching = createPresence({ owner, wait: noWait, run: async (program, given) => { scripts.push(given.join(" ")); return { code: 0, out: Buffer.alloc(0) }; } });
  await watching.noticeOwnerText();
  await watching.stopTyping();
  assert.ok(scripts.every(script => !/return|key code 36|key code 76/i.test(script)), "no step can send what is in the box");
  assert.throws(() => createPresence({ owner: "not a number" }), /Invalid assistant owner number/);
});
