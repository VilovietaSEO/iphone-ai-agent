import { fileURLToPath } from "node:url";
import { z } from "zod";
import { hotelResearchSources } from "../autonomy/goals/goal.mjs";
import { connectStdioServer } from "./connect-stdio-server.mjs";

const date = z.iso.date();
export const hotelCriteria = z.strictObject({
  destination: z.string().trim().min(2).max(100).regex(/^[\p{L}\p{M}\d ,.'’()-]+$/u),
  checkIn: date,
  checkOut: date,
  adults: z.int().min(1).max(8),
}).refine(trip => trip.checkIn < trip.checkOut, "Check-out must be after check-in.");

const sources = z.enum(hotelResearchSources);
export const researchCalls = {
  familiar_hotel_search: {
    description: "Open a dated hotel search in Familiar Chrome. Try Booking, Expedia or Hotels.com. Compare the exact dates and total shown. If blocked, use a different source on the next goal step.",
    schema: z.strictObject({ source: sources, trip: hotelCriteria }),
  },
  familiar_research_observe: {
    description: "Read the current search tab after a slow page change. Works only in the current goal step.",
    schema: z.strictObject({}),
  },
  familiar_research_follow: {
    description: "Follow a same-site link offered in the latest observation. Use its exact action ID. Read only, with no form, sign-in or booking actions.",
    schema: z.strictObject({ action: z.string().regex(/^o[1-9]\d*:[a-z0-9_]+$/u).max(96) }),
  },
};

export function hotelSearchUrl(source, { destination, checkIn, checkOut, adults }) {
  if (source === "booking") {
    const query = new URLSearchParams({ ss: destination, checkin: checkIn, checkout: checkOut, group_adults: adults, no_rooms: 1 });
    return "https://www.booking.com/searchresults.html?" + query;
  }
  const query = new URLSearchParams({ destination, startDate: checkIn, endDate: checkOut, adults, rooms: 1, sort: "PRICE_LOW_TO_HIGH" });
  const host = source === "hotels" ? "www.hotels.com" : "www.expedia.com";
  return "https://" + host + "/Hotel-Search?" + query;
}

export function createFamiliarResearch({ signal, tried = [], log = () => {}, connect = connectStdioServer } = {}) {
  const server = fileURLToPath(new URL("./familiar-research-server.mjs", import.meta.url));
  let opening;
  let closed = false;
  let calls = 0;
  let attemptedSource;
  const close = () => {
    if (closed) return;
    closed = true;
    signal?.removeEventListener("abort", close);
    opening?.then(client => client.close(), () => {});
  };
  signal?.addEventListener("abort", close, { once: true });
  const tools = Object.entries(researchCalls).map(([name, contract]) => ({
    name, ...contract, outsideContent: true,
    async run(args) {
      if (closed || signal?.aborted) return { error: "browser_turn_stopped" };
      if (name === "familiar_hotel_search") {
        if (tried.includes(args.source)) return { error: "This source was checked in an earlier step. Choose a different source." };
        if (attemptedSource) return { error: "Save what this source showed and try the next source in another goal step." };
        attemptedSource = args.source;
      }
      if (++calls > 5) return { error: "This source reached its observation limit. Save relevant findings in the goal notes." };
      try {
        opening ??= connect({ command: process.execPath, args: [server], log });
        const client = await opening;
        if (closed || !client.tools.some(tool => tool.name === name)) return { error: "browser_mcp_unavailable" };
        const result = await client.call(name, args, 27_000);
        log(`Familiar research MCP ${name} ${attemptedSource ?? "no_source"} ${result?.error ?? "observed"}.`);
        return result;
      } catch {
        log(`Familiar research MCP ${name} ${attemptedSource ?? "no_source"} unavailable.`);
        return { error: "browser_mcp_unavailable" };
      }
    },
  }));
  return { tools, close, sourceAttempted: () => attemptedSource };
}
