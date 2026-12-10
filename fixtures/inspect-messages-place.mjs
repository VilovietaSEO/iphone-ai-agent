// Read-only, opt-in qualification of an exact Messages test row.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { homedir } from "node:os";
import { isAbsolute, join } from "node:path";
import { DatabaseSync } from "node:sqlite";

const [direction, marker, mode = "link"] = process.argv.slice(2);
const binary = process.env.IMSG_BIN;
if ((binary && !isAbsolute(binary)) || !["sent", "received"].includes(direction) || !/^[A-Z0-9]{6,24}$/u.test(marker ?? "") ||
    !["link", "next-pin"].includes(mode) || process.argv.length > 5) {
  console.error("Usage: node fixtures/inspect-messages-place.mjs sent|received TESTMARKER [link|next-pin]");
  process.exit(2);
}

const ours = direction === "sent" ? 1 : 0;
const filename = join(homedir(), "Library/Messages/chat.db");
const db = new DatabaseSync(filename, { readOnly: true, timeout: 1_000 });
const fingerprint = guid => createHash("sha256").update(guid).digest("hex").slice(0, 16);

function inspectReader(chat, row) {
  const milliseconds = Number(row.date / 1_000_000n) + Date.UTC(2001, 0, 1);
  const since = new Date(milliseconds - 1_000).toISOString();
  const until = new Date(milliseconds + 1_001).toISOString();
  const read = execFileSync(binary, ["history", "--chat-id", String(chat), "--start", since, "--end", until,
    "--limit", "20", "--no-contacts", "--attachments", "--json"], {
    timeout: 10_000, maxBuffer: 256_000, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"],
  });
  let messages;
  try {
    messages = read.split("\n").filter(Boolean).map(line => JSON.parse(line));
  } catch {
    throw new Error("The Messages reader returned invalid JSON for the test window.");
  }
  const matches = messages.filter(message => message?.guid === row.guid && message.chat_id === Number(chat) &&
    message.is_from_me === Boolean(ours) && message.is_group === false);
  if (matches.length !== 1) return { matched: false };
  const [message] = matches;
  return {
    matched: true, hasText: Boolean(message.text?.trim()),
    hasMapsURL: message.text?.includes("https://maps.apple.com/") === true,
    typedLocationField: Object.hasOwn(message, "location"),
    hasURLPreview: Boolean(message.url_preview),
    attachments: Array.isArray(message.attachments) ? message.attachments.length : null,
  };
}

function inspect() {
  const anchorRows = db.prepare(`
    SELECT m.ROWID AS id, m.guid, m.date, j.chat_id AS chat
    FROM message m
    JOIN chat_message_join j ON j.message_id = m.ROWID
    JOIN chat c ON c.ROWID = j.chat_id
    WHERE m.ROWID > (SELECT max(ROWID) - 500 FROM message)
      AND c.style = 45 AND c.service_name = 'iMessage' AND m.is_from_me = ?
      AND coalesce(m.associated_message_type, 0) = 0
      AND (instr(m.text, ?) > 0 OR instr(m.attributedBody, ?) > 0)
    LIMIT 2
  `);
  anchorRows.setReadBigInts(true);
  const anchors = anchorRows.all(ours, marker, Buffer.from(marker));
  if (anchors.length !== 1) throw new Error("The direct iMessage marker must resolve to exactly one recent row.");
  const [anchor] = anchors;
  const candidates = db.prepare(`
    SELECT m.ROWID AS id, m.guid, m.date, m.service, m.balloon_bundle_id AS balloon,
      coalesce(length(m.text), 0) > 0 AS hasText,
      coalesce(length(m.attributedBody), 0) > 0 AS hasAttributedBody,
      (coalesce(instr(m.text, 'https://maps.apple.com/'), 0) > 0
        OR coalesce(instr(m.attributedBody, x'68747470733a2f2f6d6170732e6170706c652e636f6d2f'), 0) > 0) AS hasMapsURL,
      (coalesce(instr(m.text, 'coordinate='), 0) > 0
        OR coalesce(instr(m.attributedBody, x'636f6f7264696e6174653d'), 0) > 0) AS hasCoordinateParameter,
      count(a.ROWID) AS attachments,
      coalesce(sum(lower(a.mime_type) IN ('text/vcard', 'text/x-vcard')), 0) AS cards
    FROM message m
    JOIN chat_message_join j ON j.message_id = m.ROWID
    LEFT JOIN message_attachment_join ma ON ma.message_id = m.ROWID
    LEFT JOIN attachment a ON a.ROWID = ma.attachment_id
    WHERE j.chat_id = ? AND m.is_from_me = ? AND coalesce(m.associated_message_type, 0) = 0
      AND ((? = 'link' AND m.ROWID = ?) OR
        (? = 'next-pin' AND m.ROWID > ? AND m.date >= ? AND m.date <= ?
          AND coalesce(m.balloon_bundle_id, '') <> 'com.apple.messages.URLBalloonProvider'))
    GROUP BY m.ROWID
    ORDER BY m.ROWID
    LIMIT 2
  `);
  candidates.setReadBigInts(true);
  const rows = candidates.all(anchor.chat, ours, mode, anchor.id, mode, anchor.id, anchor.date, anchor.date + 120_000_000_000n);
  if (rows.length !== 1 || rows[0].service !== "iMessage") {
    throw new Error("The exact candidate must be one iMessage. If using next-pin, send only one item within two minutes of the marker.");
  }
  const [row] = rows;
  // Bundle classes help locate a decoder. They do not prove location semantics.
  const appleBalloon = /^com\.apple\.[a-z0-9.-]{1,96}$/iu.test(row.balloon ?? "") ? row.balloon : row.balloon ? "other" : null;
  return {
    markerFingerprint: fingerprint(anchor.guid),
    messageFingerprint: fingerprint(row.guid),
    secondsAfterMarker: Math.round(Number(row.date - anchor.date) / 1_000_000_000),
    hasText: Boolean(row.hasText), hasAttributedBody: Boolean(row.hasAttributedBody),
    hasMapsURL: Boolean(row.hasMapsURL), hasCoordinateParameter: Boolean(row.hasCoordinateParameter),
    appleBalloon, attachments: Number(row.attachments), cards: Number(row.cards),
    ...(binary ? { reader: inspectReader(anchor.chat, row) } : {}),
  };
}
try {
  console.log(JSON.stringify(inspect()));
} catch (error) {
  console.error(error.code ? "The Messages reader could not inspect the test row." : error.message);
  process.exitCode = 1;
} finally {
  db.close();
}
