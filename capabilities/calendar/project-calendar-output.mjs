import { z } from "zod";

// RFC 6901 pointers address data fields only.
const pointer = z.string().max(500).regex(/^(?:\/(?:[^/~]|~[01])*)*$/u);
export const calendarProjectionSchema = z.strictObject({
  id: z.string().trim().min(1).max(160),
  label: z.string().trim().min(1).max(160),
  events: pointer,
  nextPage: pointer.optional(),
  fields: z.strictObject({
    id: pointer, title: pointer, start: pointer, end: pointer,
    location: pointer.optional(), updatedAt: pointer.optional(), status: pointer.optional(),
  }),
});

function atPointer(value, path) {
  for (const token of path.split("/").slice(1)) {
    const key = token.replaceAll("~1", "/").replaceAll("~0", "~");
    if (!value || typeof value !== "object" || !Object.hasOwn(value, key)) return undefined;
    value = value[key];
  }
  return value;
}

export function projectCalendarOutput(rawOutput, projection) {
  const upstreamEvents = atPointer(rawOutput, projection.events);
  if (!Array.isArray(upstreamEvents) || upstreamEvents.length > 500) return undefined;
  const events = upstreamEvents.map(event => Object.fromEntries(Object.entries(projection.fields)
    .map(([field, path]) => [field, atPointer(event, path)])
    .filter(([, value]) => value !== undefined && value !== null)));
  return { calendars: [{ id: projection.id, label: projection.label, events,
    ...(projection.nextPage !== undefined && atPointer(rawOutput, projection.nextPage) ? { partial: true } : {}),
  }] };
}
