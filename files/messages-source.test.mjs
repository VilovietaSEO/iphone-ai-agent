import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { expenseSplitterHtml } from "../imessage/expense-splitter.mjs";
import { sentExpenseAttachment } from "./messages-source.mjs";

const name = "Weekend's expenses.html";
const body = expenseSplitterHtml({
  title: "Weekend's expenses", currency: "USD", people: ["Sam", "Mina"],
  expenses: [{ description: "Lunch", minorUnits: 1200, paidBy: 0, splitAmong: [0, 1] }],
});

test("uses only an unambiguous sent file from the selected direct iMessage chat", async t => {
  const home = await mkdtemp(join(tmpdir(), "iphone-share-source-"));
  t.after(() => rm(home, { recursive: true, force: true }));
  const base = join(home, "Library/Messages");
  const attachments = join(base, "Attachments");
  await mkdir(attachments, { recursive: true });
  await writeFile(join(attachments, "original.html"), body);
  await writeFile(join(home, "external.html"), body);
  await writeFile(join(attachments, "modified.html"), body + "<!-- changed -->");
  await symlink(join(home, "external.html"), join(attachments, "external-link.html"));
  const db = new DatabaseSync(join(base, "chat.db"));
  t.after(() => db.close());
  db.exec(`
    CREATE TABLE chat (style INTEGER, service_name TEXT);
    CREATE TABLE chat_message_join (chat_id INTEGER, message_id INTEGER);
    CREATE TABLE message (is_from_me INTEGER, is_sent INTEGER, error INTEGER);
    CREATE TABLE message_attachment_join (message_id INTEGER, attachment_id INTEGER);
    CREATE TABLE attachment (filename TEXT, transfer_name TEXT);
    INSERT INTO chat VALUES (45, 'iMessage'), (45, 'iMessage'), (43, 'iMessage'), (45, 'SMS');
  `);
  const add = (chat, filename = "original.html", fromMe = 1, sent = 1, error = 0) => {
    const message = db.prepare("INSERT INTO message VALUES (?, ?, ?)").run(fromMe, sent, error).lastInsertRowid;
    const file = db.prepare("INSERT INTO attachment VALUES (?, ?)").run(`~/Library/Messages/Attachments/${filename}`, name).lastInsertRowid;
    db.prepare("INSERT INTO chat_message_join VALUES (?, ?)").run(chat, message);
    db.prepare("INSERT INTO message_attachment_join VALUES (?, ?)").run(message, file);
    return message;
  };
  add(1, "original.html", 0);
  add(1, "original.html", 1, 0);
  add(1, "original.html", 1, 1, 42);
  add(2);
  add(3);
  add(4);
  const selected = chatId => sentExpenseAttachment({ chatId, name, home });
  await assert.rejects(selected(1), /No sent attachment/u);
  await assert.rejects(selected(3), /No sent attachment/u);
  await assert.rejects(selected(4), /No sent attachment/u);
  await assert.rejects(sentExpenseAttachment({ chatId: 1, name: "../" + name, home }), /exact HTML attachment name/u);
  const messageId = add(1);
  assert.deepEqual(await selected(1), { messageId, body });
  db.prepare("UPDATE attachment SET filename = ? WHERE rowid = ?").run("~/Library/Messages/Attachments/modified.html", messageId);
  await assert.rejects(selected(1), /not an original expense splitter/u);
  db.prepare("UPDATE attachment SET filename = ? WHERE rowid = ?").run("~/Library/Messages/Attachments/external-link.html", messageId);
  await assert.rejects(selected(1), /unavailable/u);
  add(1);
  await assert.rejects(selected(1), /More than one/u);
  db.exec(`
    WITH RECURSIVE sequence(n) AS (VALUES(1000) UNION ALL SELECT n + 1 FROM sequence WHERE n < 1499)
    INSERT INTO chat_message_join SELECT 1, n FROM sequence;
  `);
  await assert.rejects(selected(1), /No sent attachment/u);
  assert.equal((await selected(2)).body, body);
});
