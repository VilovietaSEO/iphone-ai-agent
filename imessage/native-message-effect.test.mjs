import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";

import { createNativeMessageEffectSender } from "./native-message-effect.mjs";

const owner = "+12025550123";
const text = "You did it!";
const confetti = "com.apple.messages.effect.CKConfettiEffect";
const historyRow = id => ({ id, chat_id: 7, is_from_me: true, is_group: false, text });

async function fixture(t) {
  const path = await mkdtemp(join(tmpdir(), "iphone-native-effect-"));
  const databasePath = join(path, "chat.db");
  const db = new DatabaseSync(databasePath);
  t.after(async () => { db.close(); await rm(path, { recursive: true, force: true }); });
  db.exec(`
    CREATE TABLE message (is_from_me INTEGER, is_delivered INTEGER, expressive_send_style_id TEXT);
    CREATE TABLE chat (service_name TEXT);
    CREATE TABLE chat_message_join (chat_id INTEGER, message_id INTEGER);
    INSERT INTO chat (rowid, service_name) VALUES (7, 'iMessage'), (8, 'iMessage');
    INSERT INTO message (rowid, is_from_me, is_delivered, expressive_send_style_id) VALUES (40, 1, 1, '${confetti}'), (41, 0, 1, NULL);
    INSERT INTO chat_message_join VALUES (7, 40), (7, 41);
  `);
  return {
    path,
    databasePath,
    add(id, { chatId = 7, delivered = 1, style = confetti } = {}) {
      db.prepare("INSERT INTO message VALUES (1, ?, ?)").run(delivered, style);
      assert.equal(db.prepare("SELECT max(rowid) AS id FROM message").get().id, id);
      db.prepare("INSERT INTO chat_message_join VALUES (?, ?)").run(chatId, id);
    },
  };
}

test("native effects require one exact new delivered receipt and dispatch once", async t => {
  for (const outcome of ["accepted", "old", "wrong text", "wrong chat", "wrong effect", "pending", "ambiguous", "not-sent"]) {
    await t.test(outcome, async t => {
      const f = await fixture(t);
      let attempts = 0;
      let rows = [historyRow(40)];
      const send = createNativeMessageEffectSender({
        helper: "/fixture/native-effect", databasePath: f.databasePath, receiptTimeoutMs: 30,
        async dispatch(_, draft) {
          attempts++;
          assert.deepEqual(draft, { recipient: owner, text, effect: "confetti" });
          if (outcome === "not-sent") return "not-sent";
          if (outcome === "old") return "unknown";
          f.add(42, {
            chatId: outcome === "wrong chat" ? 8 : 7,
            delivered: outcome === "pending" ? 0 : 1,
            style: outcome === "wrong effect" ? "com.apple.MobileSMS.expressivesend.loud" : confetti,
          });
          rows.push({ ...historyRow(42), ...(outcome === "wrong text" ? { text: "You did it! Really!" } : {}) });
          if (outcome === "ambiguous") {
            f.add(43);
            rows.push(historyRow(43));
          }
          return "unknown";
        },
        async readHistory() { return rows; },
      });
      assert.equal(await send({ owner, rowid: 41, chatId: 7, text, effect: "confetti" }),
        outcome === "accepted" || outcome === "not-sent" ? outcome : "unknown");
      assert.equal(attempts, 1);
    });
  }
});

test("a consumed composer draft alone cannot confirm delivery", async t => {
  const f = await fixture(t);
  const helper = join(f.path, "native-helper");
  await writeFile(helper, '#!/bin/sh\n/bin/cat >/dev/null\nprintf "draft_consumed\\n"\n', { mode: 0o700 });
  const send = createNativeMessageEffectSender({
    helper, databasePath: f.databasePath, receiptTimeoutMs: 30,
    async readHistory() { return [historyRow(40)]; },
  });
  assert.equal(await send({ owner, rowid: 41, chatId: 7, text, effect: "confetti" }), "unknown");
});
