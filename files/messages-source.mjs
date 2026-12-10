import { realpath } from "node:fs/promises";
import { homedir } from "node:os";
import { isAbsolute, join, relative, sep } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { verifyExpenseSplitterFile } from "../imessage/expense-splitter.mjs";
import { readShareFile } from "./share-input.mjs";

export class ExpenseAttachmentError extends Error {}

// Restrict each lookup to the 500 most recent turns of the selected direct iMessage chat.
export const expenseAttachmentName = /^[^/\\\x00-\x1f]{1,65}\.html$/u;
const directChatStyle = 45;
const sentByName = `
  WITH recent AS MATERIALIZED (
    SELECT message_id FROM chat_message_join WHERE chat_id = ?
    ORDER BY message_id DESC LIMIT 500
  )
  SELECT m.rowid AS message_id, a.filename
  FROM recent r
  JOIN message m ON m.rowid = r.message_id
  JOIN message_attachment_join j ON j.message_id = m.rowid
  JOIN attachment a ON a.rowid = j.attachment_id
  WHERE m.is_from_me = 1 AND m.is_sent = 1 AND m.error = 0
    AND a.transfer_name = ? AND length(a.filename) BETWEEN 1 AND 4096
  LIMIT 2
`;

function inside(root, file) {
  const path = relative(root, file);
  return path && path !== ".." && !path.startsWith(".." + sep) && !isAbsolute(path);
}

export async function sentExpenseAttachment({ chatId, name, home = homedir(), database = join(home, "Library/Messages/chat.db") }) {
  if (!Number.isSafeInteger(chatId) || chatId < 1 || typeof name !== "string" || !expenseAttachmentName.test(name)) {
    throw new ExpenseAttachmentError("Choose a direct Messages chat and the exact HTML attachment name.");
  }

  let db;
  let rows;
  try {
    db = new DatabaseSync(database, { readOnly: true, allowExtension: false });
    db.exec("PRAGMA busy_timeout = 500");
    const chat = db.prepare("SELECT style, service_name FROM chat WHERE rowid = ?").get(chatId);
    rows = chat?.style === directChatStyle && chat.service_name === "iMessage" ? db.prepare(sentByName).all(chatId, name) : [];
  } catch {
    throw new ExpenseAttachmentError("The Mac could not read the Messages attachment history.");
  } finally {
    db?.close();
  }
  if (!rows.length) throw new ExpenseAttachmentError("No sent attachment matches that name in the recent direct Messages chat.");
  if (rows.length > 1) throw new ExpenseAttachmentError("More than one sent attachment has that name. Give the intended file a unique name and send it again.");

  const { filename, message_id: messageId } = rows[0];
  const original = filename.startsWith("~/") ? join(home, filename.slice(2)) : filename;
  const attachments = join(home, "Library/Messages/Attachments");
  try {
    const [root, resolved] = await Promise.all([realpath(attachments), realpath(original)]);
    if (!inside(root, resolved)) throw new ExpenseAttachmentError("Attachment outside Messages storage.");
    // Open the original path without following a symlink in its final component.
    const body = verifyExpenseSplitterFile(await readShareFile(original));
    return { body, messageId };
  } catch {
    throw new ExpenseAttachmentError("The selected attachment is unavailable or is not an original expense splitter.");
  }
}
