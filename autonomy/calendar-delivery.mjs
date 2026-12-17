import { createHash } from "node:crypto";
import { z } from "zod";

const digest = text => createHash("sha256").update(text).digest("hex");
const key = z.string().regex(/^[a-f0-9]{64}$/u);
const epoch = z.int().nonnegative();
const retention = 30 * 86_400_000;

const timing = {
  event: key,
  start: epoch,
  end: epoch,
  updatedAt: epoch.optional(),
};
export const calendarMoveSchema = z.strictObject({ ...timing, title: z.string().min(1).max(200) });
export const calendarMoveReceiptSchema = z.strictObject({ ...timing, attemptedAt: epoch });
export const calendarMoveRefs = z.array(key).min(1).max(5).optional()
  .describe("Copy calendarMoveRef from the live calendar row for each moved meeting being reported. Put the move here and keep it out of the message body.");

export function calendarMove(row) {
  if (!row.eventId || !row.connectionId || row.allDay) return;
  const updatedAt = Date.parse(row.updated);
  const parsed = calendarMoveSchema.safeParse({
    event: digest(JSON.stringify([row.connectionId, row.calendarId ?? "primary", row.eventId])),
    start: Date.parse(row.start), end: Date.parse(row.end), title: row.title,
    ...(Number.isFinite(updatedAt) ? { updatedAt } : {}),
  });
  return parsed.success && parsed.data.end > parsed.data.start ? parsed.data : undefined;
}

export const calendarMoveRef = move => digest(JSON.stringify([move.event, move.start, move.end, move.updatedAt]));

export function previousCalendarMove(state, move, now) {
  return state.autonomy?.calendarMoveReceipts?.find(receipt => receipt.event === move.event && receipt.attemptedAt >= now - retention);
}

export function pendingCalendarMoves(state, moves = [], now) {
  return moves.filter(move => {
    const previous = previousCalendarMove(state, move, now);
    if (!previous) return true;
    if (previous.start === move.start && previous.end === move.end) return false;
    return previous.updatedAt === undefined || move.updatedAt === undefined || move.updatedAt > previous.updatedAt;
  });
}

// Reserve the version before dispatch. An uncertain transport still consumes its reservation.
export function claimCalendarMoves(state, moves, now) {
  const claimed = pendingCalendarMoves(state, moves, now);
  if (!claimed.length) return claimed;
  const a = state.autonomy ??= {};
  const events = new Set(claimed.map(move => move.event));
  const retained = (a.calendarMoveReceipts ?? []).filter(row => row.attemptedAt >= now - retention && !events.has(row.event));
  a.calendarMoveReceipts = [...retained, ...claimed.map(({ title: _title, ...move }) => ({ ...move, attemptedAt: now }))].slice(-96);
  return claimed;
}

export function calendarMoveText(move, timeZone) {
  const day = new Intl.DateTimeFormat("en-US", { timeZone, weekday: "long" }).format(move.start);
  const clock = new Intl.DateTimeFormat("en-US", { timeZone, hour: "numeric", minute: "2-digit" }).format(move.start);
  return move.title + " moved to " + day + " at " + clock + ".";
}

export function withCalendarMoves(message, moves, timeZone) {
  return [...moves.map(move => calendarMoveText(move, timeZone)), message].filter(Boolean).join("\n\n");
}
