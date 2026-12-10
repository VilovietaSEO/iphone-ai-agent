import { randomUUID } from "node:crypto";
import { z } from "zod";
import { durableTextIsSafe } from "../durable-memory/check-durable-text.mjs";
import { workUnderCleanup } from "../privacy/reviewed-work-cleanup.mjs";

const marker = "iPhone Agent location event:";
const maxRules = 12;
const maxEventAgeMs = 300_000;
const id = z.uuid();
const event = z.enum(["arrive", "leave"]);
const reminder = z.string().trim().min(1).max(400).refine(durableTextIsSafe);
const setup = z.strictObject({ event, reminder,
  expiresAt: z.iso.datetime({ offset: true }).describe("When this one-time reminder stops waiting, with a timezone offset.") });

export const locationRemindersSchema = z.array(setup.extend({
  id, chatId: z.int().positive(), armedAt: z.int().nonnegative(),
})).max(maxRules).refine(rows => new Set(rows.map(row => row.id)).size === rows.length, "Location reminder IDs must be unique.");

// This private wire format carries an event label and draft time, never a
// street address, coordinate, measured distance or automation instructions.
export const isLocationEventText = text => typeof text === "string" && text.trimStart().startsWith(marker);
export function parseLocationEvent(text) {
  const match = /^iPhone Agent location event: (\S+) (arrive|leave) (\S+)$/u.exec(text.trim());
  if (!match || !id.safeParse(match[1]).success || !z.iso.datetime({ offset: true }).safeParse(match[3]).success) return null;
  return { id: match[1], event: match[2], observedAt: Date.parse(match[3]) };
}

export function locationReminderTools(state, { chatId, now, scrub }) {
  const inChat = rule => rule.chatId === chatId && !workUnderCleanup(state, "location", rule.id);
  return [
    { name: "location_reminder_list", readOnly: true, schema: z.strictObject({}),
      description: "List the one-time arrival or departure reminders waiting in this owner chat.",
      run: () => ({ waiting: (state.locationReminders ?? []).filter(rule => inChat(rule) && Date.parse(rule.expiresAt) > now()) }) },
    { name: "location_reminder_arm", write: true, schema: setup,
      description: "Arm one reminder when the owner asks for a text upon arriving at or leaving a place. Ask about an essential choice if it is missing. Set an expiration appropriate to the task. The phone owns the area boundary. Store only the reminder text and tell the owner how to set up the matching Apple Shortcuts automation using the returned template. Do not claim the automation has been installed.",
      run: args => {
        const armedAt = now();
        const expiresAt = Date.parse(args.expiresAt);
        if (expiresAt <= armedAt) return { error: "Choose an expiration in the future." };
        if (scrub(args.reminder) !== args.reminder) return { error: "Keep saved credentials out of the reminder." };
        const rules = (state.locationReminders ?? []).filter(rule =>
          Date.parse(rule.expiresAt) > armedAt || workUnderCleanup(state, "location", rule.id));
        if (rules.length >= maxRules) return { error: "Cancel an old location reminder first." };
        const duplicate = rules.find(rule => inChat(rule) && rule.event === args.event && rule.reminder === args.reminder);
        const rule = duplicate ?? { ...args, id: randomUUID(), chatId, armedAt };
        if (!duplicate) state.locationReminders = [...rules, rule];
        return { id: rule.id, event: rule.event, expiresAt: rule.expiresAt,
          shortcutMessage: `${marker} ${rule.id} ${rule.event} [Current Date formatted as ISO 8601]` };
      } },
    { name: "location_reminder_cancel", write: true, schema: z.strictObject({ id }),
      description: "Cancel an exact location reminder in the owner chat. List first if needed.",
      run: ({ id }) => {
        const rules = state.locationReminders ?? [];
        const match = rules.find(rule => rule.id === id && inChat(rule));
        if (!match) return { error: "No active location reminder matches that ID in this chat." };
        state.locationReminders = rules.filter(rule => rule.id !== match.id);
        return { canceled: id };
      } },
  ];
}

export function consumeLocationReminder(state, arrival, { chatId, now }) {
  if (!arrival || arrival.observedAt > now || now - arrival.observedAt > maxEventAgeMs) return null;
  const rules = state.locationReminders ?? [];
  const rule = rules.find(item => item.id === arrival.id && item.chatId === chatId && item.event === arrival.event);
  if (!rule || rule.armedAt > arrival.observedAt || Date.parse(rule.expiresAt) <= now ||
      workUnderCleanup(state, "location", rule.id)) return null;
  // Commit the deletion and the incoming Messages row together before calling
  // send. A later phone event cannot reissue an ambiguous send.
  state.locationReminders = rules.filter(item => item.id !== rule.id);
  return rule.reminder;
}
