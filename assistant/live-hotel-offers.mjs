import { randomUUID } from "node:crypto";
import { z } from "zod";
import { durableTextIsSafe } from "../durable-memory/check-durable-text.mjs";
import { hotelGuideSchema } from "../imessage/hotel-guide.mjs";

const endpoint = "https://mcp.brek.com/mcp";
const remote = "get_accommodation_offers";
const useful = size => z.string().trim().min(1).max(size).refine(durableTextIsSafe);
const hotelName = useful(120);
const normalized = value => value.normalize("NFKC").trim().replace(/\s+/gu, " ").toLocaleLowerCase("en-US");
const room = z.strictObject({
  adults: z.number().int().min(1).max(8),
  childrenAges: z.array(z.number().int().min(0).max(17)).max(6),
  infants: z.number().int().min(0).max(4),
});
const stay = z.strictObject({
  checkIn: z.iso.date(), checkOut: z.iso.date(),
  roomArrangements: z.array(room).min(1).max(4),
  currency: z.string().regex(/^[A-Z]{3}$/u).refine(code => Intl.supportedValuesOf("currency").includes(code)),
});

const request = stay.extend({
  destination: useful(120),
  hotels: z.array(hotelName).min(2).max(4).refine(names => new Set(names.map(normalized)).size === names.length,
    "Use distinct exact hotel names."),
}).refine(spec => spec.checkIn < spec.checkOut, "Check-out must be after check-in.");

const liveGuide = z.strictObject({
  title: hotelGuideSchema.shape.title,
  caption: hotelGuideSchema.shape.caption,
  followUp: hotelGuideSchema.shape.followUp,
  priorities: hotelGuideSchema.shape.priorities,
  choices: z.array(z.strictObject({
    offerRef: z.uuid().describe("Copy one offerRef from hotel_live_offers."),
    fit: useful(320).describe("Explain why this property fits the requested priorities. Leave price and policy to the attached rate."),
  })).min(2).max(4),
});

const receivedStay = z.object({
  checkinDate: z.iso.date(), checkoutDate: z.iso.date(),
  adults: z.number().int(), rooms: z.number().int(), currency: z.string(),
  children: z.number().int(), childrenAges: z.array(z.number().int()),
  roomArrangements: z.array(z.object(room.shape)),
});
const rate = z.object({
  propertyId: z.string(), roomTypeName: useful(140), cancellationSummary: useful(320),
  refundable: z.boolean().nullable(), payAtProperty: z.string().nullable(), detailsUrl: z.string().max(2000),
  wholesale: z.object({ total: z.number().positive(), currency: z.string(),
    availability: z.literal("available"), includesTaxesAndFees: z.literal(true) }),
});
const receivedOffers = z.object({
  stay: receivedStay, propertyId: z.string(),
  property: z.object({ id: z.string(), name: hotelName, address: useful(240).optional() }),
  offers: z.array(z.unknown()).max(2000),
});

function readPrices(result, args, expectedName) {
  const parsed = receivedOffers.safeParse(result);
  if (!parsed.success) return [];
  const { stay: observed, propertyId, property, offers } = parsed.data;
  const { checkIn, checkOut, currency, adults, childrenAges, roomArrangements } = args;
  if (observed.checkinDate !== checkIn || observed.checkoutDate !== checkOut || observed.currency !== currency ||
      observed.adults !== adults || observed.rooms !== roomArrangements.length || observed.children !== childrenAges.length ||
      JSON.stringify(observed.childrenAges) !== JSON.stringify(childrenAges) ||
      JSON.stringify(observed.roomArrangements) !== JSON.stringify(roomArrangements) ||
      property.id !== propertyId || normalized(property.name) !== normalized(expectedName)) return [];
  const format = new Intl.NumberFormat("en", { style: "currency", currency });
  const scale = 10 ** format.resolvedOptions().maximumFractionDigits;
  const zero = new Set(["0", "0.00"]);
  for (const currencyDisplay of ["code", "symbol", "narrowSymbol"]) {
    for (const minimumFractionDigits of [0, format.resolvedOptions().maximumFractionDigits]) {
      zero.add(new Intl.NumberFormat("en", { style: "currency", currency, currencyDisplay, minimumFractionDigits })
        .format(0).replace(/\s+/gu, ""));
    }
  }
  return offers.flatMap(raw => {
    const parsedRate = rate.safeParse(raw);
    if (!parsedRate.success) return [];
    const offer = parsedRate.data;
    // A total with a separate amount due at the property is not proven complete.
    if (offer.propertyId !== propertyId || offer.wholesale.currency !== currency ||
        !zero.has(offer.payAtProperty?.replace(/\s+/gu, ""))) return [];
    const scaled = offer.wholesale.total * scale;
    const totalMinor = Math.round(scaled);
    if (totalMinor < 1 || totalMinor > 1_000_000_000 || Math.abs(totalMinor - scaled) > 0.00001) return [];
    let url;
    try { url = new URL(offer.detailsUrl); } catch { return []; }
    const propertyPath = `/stay/${encodeURIComponent(propertyId)}`;
    if (url.origin !== "https://www.brek.com" || url.username || url.password ||
        (url.pathname !== propertyPath && !url.pathname.startsWith(propertyPath + "-"))) return [];
    return [{ propertyId, name: property.name, address: property.address, room: offer.roomTypeName,
      refundable: offer.refundable, cancellation: offer.cancellationSummary,
      totalMinor, currency, sources: [url.origin + url.pathname] }];
  }).sort((left, right) => left.totalMinor - right.totalMinor);
}

function chooseRates(rates) {
  // Keep one lower-cost variant and one flexible variant visible before other alternatives.
  const candidates = [rates[0], rates.find(rate => rate.refundable), ...rates];
  const found = new Map();
  for (const option of candidates) {
    if (option) found.set(JSON.stringify([option.room, option.totalMinor, option.cancellation]), option);
    if (found.size === 4) break;
  }
  return [...found.values()];
}

export function createLiveHotelOffers({ mcp, signal, now = Date.now, scrub = value => value }) {
  const batches = new Map();
  let attempts = 0;
  const lookup = () => mcp.readToolAt?.(endpoint, remote);
  if (!lookup()) return null;
  const read = {
    name: "hotel_live_offers", schema: request, readOnly: true,
    description: "Compare currently available Brek room rates for two to four exact hotel names and the same dates, room assignments and currency. Use known trip details. Sends only those criteria to the connected read-only service. It never books. Use returned offerRef values with make_live_hotel_guide.",
    async run(args) {
      const encoded = JSON.stringify(args);
      if (scrub(encoded) !== encoded) return { error: "Keep credentials out of a room-rate search." };
      const call = lookup();
      if (!call || signal.aborted) return { error: "The hotel rate connector is unavailable." };
      if (++attempts > 3) return { error: "Use the room rates already checked in this turn or explain what is missing." };
      const adults = args.roomArrangements.reduce((n, room) => n + room.adults, 0);
      const childrenAges = args.roomArrangements.flatMap(room => room.childrenAges);
      const stayArgs = { destination: args.destination, checkinDate: args.checkIn, checkoutDate: args.checkOut,
        adults, children: childrenAges.length, childrenAges, rooms: args.roomArrangements.length,
        roomArrangements: args.roomArrangements, currency: args.currency };
      const batchesOfRates = await Promise.allSettled(args.hotels.map(hotelName =>
        call({ ...stayArgs, hotelName }, 20_000)));
      if (signal.aborted || !lookup()) return { error: "The hotel rate connector became unavailable." };
      const offers = new Map();
      const queriedAt = now();
      const hotels = batchesOfRates.map((result, i) => {
        const name = args.hotels[i];
        if (result.status !== "fulfilled" || result.value?.error || result.value?.isError) return { name, status: "read_failed" };
        const rates = chooseRates(readPrices(result.value, { ...args, adults, childrenAges }, name));
        if (!rates.length) return { name, status: "no_comparable_full_stay_rate" };
        return { name, offers: rates.map(rate => {
          const offerRef = randomUUID();
          offers.set(offerRef, rate);
          const { propertyId, ...display } = rate;
          return { offerRef, ...display };
        }) };
      });
      const batch = { args, offers, queriedAt };
      for (const id of offers.keys()) batches.set(id, batch);
      return { checkIn: args.checkIn, checkOut: args.checkOut, currency: args.currency,
        roomArrangements: args.roomArrangements, hotels,
        note: "Full stay rates include taxes and fees for the rooms shown. Recheck the selected room before checkout." };
    },
  };
  const finish = {
    name: "make_live_hotel_guide", schema: liveGuide,
    description: "Finish with a private Messages guide using one hotel_live_offers reference per property, from the same search. Rank by the owner's priorities. The program copies room, price, dates, guests, and cancellation terms from those live offers. It never reserves or pays.",
  };
  return {
    read, finish,
    resolve({ choices, ...text }) {
      const batch = batches.get(choices[0].offerRef);
      if (!lookup() || !batch || now() - batch.queriedAt >= 10 * 60_000 ||
          choices.some(choice => batches.get(choice.offerRef) !== batch)) return;
      const properties = new Set(choices.map(choice => batch.offers.get(choice.offerRef).propertyId));
      if (properties.size !== choices.length) return;
      const { checkIn, checkOut, currency, roomArrangements } = batch.args;
      const guests = roomArrangements.map(({ adults, childrenAges, infants }, i) =>
        `Room ${i + 1}: ${adults} adult${adults === 1 ? "" : "s"}${childrenAges.length ? `, ${childrenAges.length} ${childrenAges.length === 1 ? "child" : "children"}` : ""}${infants ? `, ${infants} infant${infants === 1 ? "" : "s"}` : ""}`).join("; ");
      const options = choices.map(({ offerRef, fit }) => {
        const { name, address, room, totalMinor, cancellation, sources } = batch.offers.get(offerRef);
        return { name, ...(address ? { address } : {}), room, totalMinor, cancellation, sources, fit, rateKind: "room", recordedOn: null, trip: null };
      });
      const parsed = hotelGuideSchema.safeParse({ ...text, guests, checkIn, checkOut, currency, anchor: null, options });
      return parsed.success ? parsed.data : null;
    },
  };
}
