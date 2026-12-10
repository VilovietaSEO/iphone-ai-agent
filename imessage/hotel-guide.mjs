import { z } from "zod";
import { durableTextIsSafe } from "../durable-memory/check-durable-text.mjs";

const text = limit => z.string().trim().min(1).max(limit).refine(durableTextIsSafe);
const currencyCode = z.string().regex(/^[A-Z]{3}$/u).refine(code => Intl.supportedValuesOf("currency").includes(code));
export const hotelSourceUrl = z.string().max(1000).refine(value => {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password && !url.hash && durableTextIsSafe(value) &&
      ![...url.searchParams.keys()].some(key => /(?:token|secret|password|signature|session|api.?key)/iu.test(key));
  } catch { return false; }
});

const travel = z.strictObject({ minutes: z.number().int().min(0).max(1440), mode: z.enum(["walk", "drive", "transit"]) });
const option = z.strictObject({
  name: text(120),
  address: text(240).optional().describe("Property address from an opened source."),
  room: text(140).nullable().describe("Exact room name when the source shows one."),
  fit: text(320).describe("Why this option suits the owner's priorities, grounded in the opened sources."),
  totalMinor: z.number().int().positive().max(1_000_000_000).nullable()
    .describe("The full stay total including taxes and mandatory fees in minor units. Masked prices, nightly amounts, or a total missing known mandatory charges are unknown."),
  rateKind: z.enum(["room", "starting", "recorded"]).nullable()
    .describe("room requires an exact room rate shown as currently available. starting is a current property-level total without a bound room. recorded is a saved historical total. Use null when the total is unknown."),
  recordedOn: z.iso.date().nullable().describe("Source’s recorded date for a saved total. Use null for current or unknown rates."),
  trip: travel.nullable().describe("Verified one-way travel time to the common anchor, using a known mode."),
  cancellation: text(320).nullable().describe("The cancellation terms for this exact room and quote."),
  sources: z.array(hotelSourceUrl).min(1).max(3).describe("Exact HTTPS pages opened during this request."),
}).refine(rate => (rate.totalMinor === null) === (rate.rateKind === null), "A displayed total needs its rate type.")
  .refine(rate => (rate.rateKind === "recorded") === (rate.recordedOn !== null), "A recorded total needs its source date.")
  .refine(rate => rate.rateKind !== "room" || rate.room !== null, "An exact room rate needs the room name.")
  .refine(rate => !["starting", "recorded"].includes(rate.rateKind) || rate.room === null, "A property-level total cannot name a room.")
  .refine(rate => rate.rateKind === "room" || rate.cancellation === null, "Only a room rate can carry its cancellation terms.");

export const hotelGuideSchema = z.strictObject({
  title: text(100),
  checkIn: z.iso.date(),
  checkOut: z.iso.date(),
  guests: text(180),
  priorities: z.array(text(120)).min(1).max(4),
  anchor: text(120).nullable().describe("Common destination used when comparing travel times."),
  currency: currencyCode.nullable().describe("One currency for all comparable totals. Do not convert prices yourself."),
  options: z.array(option).min(2).max(8).describe("Best fit first. Each option must cover the same stay dates and travelers."),
  caption: text(300),
  followUp: text(500).optional().describe("If a decision would help, give a recommendation and ask the owner which option to recheck."),
}).refine(guide => guide.checkIn < guide.checkOut, "Check-out must be after check-in.")
  .refine(guide => guide.currency || guide.options.every(option => option.totalMinor === null), "Comparable totals require one currency.")
  .refine(guide => guide.anchor || guide.options.every(option => option.trip === null), "Travel times require one common destination.");

const escape = value => String(value).replace(/[&<>"']/gu, char => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
})[char]);

function sortGuide() {
  const order = document.querySelector("#order");
  const list = document.querySelector("#hotels");
  const cards = [...list.children];
  const key = node => node.dataset[order.value] === "" ? Infinity : Number(node.dataset[order.value]);
  order.addEventListener("change", () => {
    list.append(...cards.toSorted((left, right) => key(left) - key(right) || Number(left.dataset.fit) - Number(right.dataset.fit)));
  });
  if (order.options.length > 1) order.closest("label").hidden = false;
}

function totalPrice(currency) {
  if (!currency) return () => "Total unavailable";
  const formatter = new Intl.NumberFormat("en", { style: "currency", currency, currencyDisplay: "code" });
  const scale = 10 ** formatter.resolvedOptions().maximumFractionDigits;
  return minor => minor === null ? "Total unavailable" : formatter.format(minor / scale);
}

const rateLabel = option => {
  if (option.rateKind === "room") return "Current room rate";
  if (option.rateKind === "starting") return "Current starting total";
  if (option.rateKind === "recorded") return `Total recorded on ${option.recordedOn}`;
  return null;
};

const travelTime = (trip, anchor) => trip ? `${trip.minutes} min ${trip.mode} to ${anchor}` : null;

export function hotelGuideMarkdown(guide) {
  const price = totalPrice(guide.currency);
  return [
    `# ${guide.title}`, `${guide.checkIn} through ${guide.checkOut} · ${guide.guests}`,
    `Priorities: ${guide.priorities.join(" · ")}`, "Recheck the exact room, total and terms before booking.",
    ...guide.options.map(hotel => [
      `## ${hotel.name}`, [price(hotel.totalMinor), rateLabel(hotel), travelTime(hotel.trip, guide.anchor)].filter(Boolean).join(" · "),
      ...(hotel.address ? [hotel.address] : []), hotel.fit, hotel.room ?? "Room type unavailable", hotel.cancellation ?? "Cancellation terms unavailable",
      ...hotel.sources,
    ].join("\n\n")),
  ].join("\n\n");
}

export function hotelGuideHtml(values) {
  const guide = hotelGuideSchema.parse(values);
  const price = totalPrice(guide.currency);
  const comparableMode = new Set(guide.options.flatMap(option => option.trip ? [option.trip.mode] : [])).size === 1;
  const hasComparableTrips = comparableMode && guide.options.filter(option => option.trip).length > 1;
  const priced = guide.options.filter(option => option.rateKind !== null);
  const hasComparablePrices = priced.length > 1 && priced.every(option =>
    option.rateKind === priced[0].rateKind && option.recordedOn === priced[0].recordedOn);
  const sortChoices = [
    '<option value="fit">Best fit</option>',
    ...(hasComparablePrices ? ['<option value="total">Lowest full-stay total</option>'] : []),
    ...(hasComparableTrips ? ['<option value="trip">Shortest trip</option>'] : []),
  ].join("");
  const items = guide.options.map((hotel, index) => {
    const total = price(hotel.totalMinor);
    const route = travelTime(hotel.trip, guide.anchor);
    const basis = rateLabel(hotel);
    return `<article data-fit="${index}" data-total="${hotel.totalMinor ?? ""}" data-trip="${hotel.trip?.minutes ?? ""}">
<h2>${escape(hotel.name)}</h2>
${hotel.address ? `<p class="priority">${escape(hotel.address)}</p>` : ""}
<p class="facts"><strong>${escape(total)}</strong>${basis ? `<span>${escape(basis)}</span>` : ""}${route ? `<span>${escape(route)}</span>` : ""}</p>
<p>${escape(hotel.fit)}</p>
<details><summary>Room, cancellation and sources</summary>
<dl><dt>Room</dt><dd>${escape(hotel.room ?? "Room type unavailable")}</dd>
<dt>Cancellation</dt><dd>${escape(hotel.cancellation ?? "Terms unavailable")}</dd></dl>
<ul>${hotel.sources.map((source, index) => `<li><a rel="noreferrer noopener" href="${escape(source)}">${escape(new URL(source).hostname)} · source ${index + 1}</a></li>`).join("")}</ul>
</details></article>`;
  }).join("");
  return `<!doctype html>
<html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; form-action 'none'; base-uri 'none'">
<title>${escape(guide.title)}</title>
<style>
:root{color-scheme:light}*{box-sizing:border-box}body{margin:0;background:#f7f5ef;color:#242b26;font:1rem/1.5 system-ui,sans-serif}
main{max-width:52rem;margin:auto;padding:clamp(1rem,5vw,3rem);overflow-wrap:anywhere}
h1{font-family:Georgia,serif;font-size:clamp(2.1rem,6vw,3.6rem);font-weight:500;line-height:1.1;margin:0 0 .55rem}
h2{margin:0;font-size:1.3rem;line-height:1.3}p{margin:.5rem 0}header{padding-bottom:1.2rem;border-bottom:1px solid #ccd2c8;margin-bottom:1rem}
.priority{color:#48584d}.facts{display:flex;flex-wrap:wrap;gap:.35rem 1rem;color:#244936;font-variant-numeric:tabular-nums}
article{background:#fff;border:1px solid #d6dbcf;border-left:3px solid #487358;padding:1rem 1.2rem;margin:0 0 .8rem;border-radius:.45rem}
label{display:block;margin-bottom:1rem;font-weight:600}select{font:inherit;padding:.4rem .55rem;margin-left:.55rem;border:1px solid #65776a;border-radius:.35rem;background:white;color:inherit;max-width:100%}
[hidden]{display:none}details{margin-top:.8rem}summary{cursor:pointer;color:#244936;font-weight:600}
dl,ul{margin:.75rem 0 .2rem}dd{margin:0 0 .55rem}dt{font-weight:600}a{color:#28543c;text-decoration-thickness:1px;text-underline-offset:3px}
:focus-visible{outline:2px solid #2b5783;outline-offset:3px}
</style>
<main><header><h1>${escape(guide.title)}</h1>
<p>${escape(guide.checkIn)} through ${escape(guide.checkOut)} · ${escape(guide.guests)}</p>
<p class="priority">Priorities: ${escape(guide.priorities.join(" · "))}</p>
<p>Recheck the exact room, total and terms before booking.</p></header>
<label hidden>Sort by <select id="order">${sortChoices}</select></label>
<section id="hotels" aria-label="Hotel options">${items}</section></main>
<script>(${sortGuide.toString()})();</script></html>`;
}
