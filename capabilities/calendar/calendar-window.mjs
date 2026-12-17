import { z } from "zod";
import { calendarProjectionSchema, projectCalendarOutput } from "./project-calendar-output.mjs";
import { readScraperCalendars } from "./read-scraper-calendars.mjs";
import { connectionIsReady } from "../../adapters/mcp-client.mjs";
import { calendarRows, decodeCalendarRead } from "../../autonomy/on-time.mjs";

export const calendarCapability = "calendar.readWindow";
export const calendarReadDeadlineMs = 48_000;
const calendarDate = z.iso.date();
const calendarDateTime = z.iso.datetime({ offset: true });
const eventTime = z.union([calendarDate, calendarDateTime]);
const text = max => z.string().trim().min(1).max(max);
const calendarIdentifier = max => text(max).refine(value => !/[\u0000-\u001f\u007f]/u.test(value));
const calendarEvent = z.strictObject({
  id: calendarIdentifier(500), title: text(200), start: eventTime, end: eventTime,
  status: z.enum(["confirmed", "tentative", "cancelled"]).optional(),
  location: text(300).optional(), updatedAt: calendarDateTime.optional(),
  attendees: z.array(z.strictObject({
    name: text(160).optional(), email: text(320).optional(), self: z.boolean().optional(), response: text(32).optional(),
  })).max(100).optional(),
}).refine(event => Date.parse(event.start) < Date.parse(event.end) &&
  calendarDate.safeParse(event.start).success === calendarDate.safeParse(event.end).success,
"Start and end must use the same time format, with end after start.");

const calendarSource = z.strictObject({
  id: calendarIdentifier(160), label: text(160), events: z.array(calendarEvent).max(500), partial: z.boolean().optional(),
});
export const calendarAdapterOutput = z.strictObject({
  calendars: z.array(calendarSource).min(1).max(100), partial: z.boolean().optional(),
}).refine(({ calendars }) => new Set(calendars.map(calendar => calendar.id)).size === calendars.length,
"Calendar IDs must be unique within the adapter.");

const windowInput = z.strictObject({ from: calendarDateTime, to: calendarDateTime,
  search: z.string().trim().min(2).max(100).optional() }).refine(({ from, to }) =>
  Date.parse(to) > Date.parse(from) && Date.parse(to) - Date.parse(from) <= 62 * 86_400_000);

const unavailableCalendarWindow = () => ({ sources: [], partial: true, failure: "unavailable" });
const isGoogleCalendar = account => (account.provider ?? account.providerConfigKey) === "google-calendar";

function scraperCalendarReader(mcp) {
  if (mcp?.connected === false || !(mcp?.connectionInventory || mcp?.connections)) return undefined;
  const discoveryCache = new Map();
  return async (window, { signal, maxAccounts = Infinity, timeoutMs = calendarReadDeadlineMs,
    readInventory = () => mcp.connectionInventory ? mcp.connectionInventory()
      : mcp.connections().then(connections => ({ connections, omittedConnections: 0 })),
  } = {}) => {
    const deadline = performance.now() + timeoutMs;
    const inventory = await readInventory();
    if (signal?.aborted) return unavailableCalendarWindow();
    const accounts = inventory.connections.filter(isGoogleCalendar);
    const unidentified = inventory.connections.some(account => !(account.provider ?? account.providerConfigKey));
    const ready = [...new Map(accounts.filter(connectionIsReady).map(account => [account.connectionId, account])).values()];
    const selected = ready.slice(0, maxAccounts);
    const omitted = ready.length - selected.length;
    const remaining = Math.ceil(deadline - performance.now());
    const { calendarReads: sources, discoveries } = await readScraperCalendars(mcp, selected, {
      ...window, signal, timeoutMs: remaining, discoveryCache, sourceConcurrency: 2,
    });
    const unavailable = accounts.length - ready.length;
    return { sources, partial: Boolean(inventory.omittedConnections || unidentified || unavailable || omitted ||
      discoveries.some(discovery => discovery.limited) || sources.some(source => source.coverage !== "complete")),
      ...(inventory.omittedConnections ? { omittedConnections: inventory.omittedConnections } : {}),
      ...(unavailable ? { unavailableConnections: unavailable } : {}),
      ...(omitted ? { calendarsOmitted: omitted } : {}),
      ...(discoveries.some(discovery => discovery.limited) ? { limitedAccounts: discoveries.filter(discovery => discovery.limited).map(discovery => discovery.connectionId) } : {}),
      ...(!selected.length ? { failure: accounts.length || inventory.omittedConnections ? "not-ready" : "not-connected" } : {}),
    };
  };
}

function adapterEventRow(event) {
  const start = event.start.includes("T") ? { dateTime: event.start } : { date: event.start };
  const end = event.end.includes("T") ? { dateTime: event.end } : { date: event.end };
  return { id: event.id, summary: event.title, start, end, status: event.status, location: event.location,
    updated: event.updatedAt, attendees: event.attendees?.map(person => ({
      displayName: person.name, email: person.email, self: person.self, responseStatus: person.response,
    })) };
}

function adapterCalendarWindow({ adapterId, output }, window) {
  const from = Date.parse(window.from);
  const to = Date.parse(window.to);
  const terms = window.search?.toLowerCase().split(/\s+/u) ?? [];
  const sources = output.calendars.map(calendar => ({
    connectionId: `adapter:${adapterId}:${calendar.id}`, calendarId: calendar.id, identityId: "primary", label: calendar.label,
    coverage: calendar.partial || output.partial ? "partial" : "complete",
    rows: calendar.events.filter(event => {
      const dateOnly = !event.start.includes("T");
      const overlaps = dateOnly
        ? event.start <= window.to.slice(0, 10) && event.end > window.from.slice(0, 10)
        : Date.parse(event.start) < to && Date.parse(event.end) > from;
      const searchText = [event.title, event.location, ...(event.attendees ?? []).flatMap(person => [person.name, person.email])]
        .join(" ").toLowerCase();
      return overlaps && terms.every(term => searchText.includes(term));
    }).map(adapterEventRow),
  }));
  return { sources, partial: sources.some(source => source.coverage === "partial") };
}

export function createCalendarReader({ mcp, adapterRegistry } = {}) {
  const builtIn = scraperCalendarReader(mcp);
  const readWindow = adapterRegistry ? adapterRegistry.bind({
    capability: calendarCapability, output: calendarAdapterOutput, timeoutMs: calendarReadDeadlineMs,
    projectionSchema: calendarProjectionSchema, projectOutput: projectCalendarOutput,
    unavailable: unavailableCalendarWindow,
  }, builtIn) : builtIn;
  if (!readWindow) return undefined;
  const readCalendar = async (window, options = {}) => {
    const calendarQuery = windowInput.safeParse(window);
    if (!calendarQuery.success) return { sources: [], partial: true, failure: "invalid-window" };
    const timeoutMs = Math.min(options.timeoutMs ?? calendarReadDeadlineMs, calendarReadDeadlineMs);
    const deadline = new AbortController();
    const signal = options.signal ? AbortSignal.any([options.signal, deadline.signal]) : deadline.signal;
    const timer = setTimeout(() => deadline.abort(), timeoutMs);
    let stopRead;
    try {
      signal.throwIfAborted();
      const stopped = new Promise(resolve => {
        stopRead = () => resolve(unavailableCalendarWindow());
        signal.addEventListener("abort", stopRead, { once: true });
      });
      const windowRead = await Promise.race([readWindow(calendarQuery.data, { ...options, signal, timeoutMs }), stopped]);
      return windowRead.adapterId ? adapterCalendarWindow(windowRead, calendarQuery.data) : windowRead;
    } catch { return unavailableCalendarWindow(); }
    finally {
      clearTimeout(timer);
      if (stopRead) signal.removeEventListener("abort", stopRead);
    }
  };
  return Object.assign(readCalendar, { binding: adapterRegistry?.bindingIdentity(calendarCapability) });
}

export function readCalendarAgenda(calendarWindow) {
  const readable = calendarWindow.sources.filter(source => source.coverage !== "unavailable");
  const rows = readable.flatMap(source => calendarRows({ events: source.rows }, source))
    .sort((a, b) => Date.parse(a.start) - Date.parse(b.start));
  const events = rows.slice(0, 120);
  const calendarCoverage = calendarWindow.sources.map(source => ({
    ...(source.ownerEmail ? { account: source.ownerEmail } : {}),
    ...(source.label ? { calendar: source.label } : {}),
    coverage: source.coverage,
  }));
  return { events, calendarsRead: readable.length, calendarCoverage,
    ...(readable.length !== calendarWindow.sources.length ? { calendarsNotReached: calendarWindow.sources.length - readable.length } : {}),
    ...(calendarWindow.omittedConnections ? { omittedConnections: calendarWindow.omittedConnections } : {}),
    ...(calendarWindow.unavailableConnections ? { unavailableConnections: calendarWindow.unavailableConnections } : {}),
    ...(calendarWindow.calendarsOmitted ? { calendarsOmitted: calendarWindow.calendarsOmitted } : {}),
    ...(calendarWindow.partial || rows.length !== events.length ||
      readable.some(source => decodeCalendarRead({ events: source.rows }, source.connectionId, Infinity).coverage !== "complete")
      ? { partial: true } : {}),
  };
}
