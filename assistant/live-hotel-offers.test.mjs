import assert from "node:assert/strict";
import { test } from "node:test";
import { createLiveHotelOffers } from "./live-hotel-offers.mjs";

const details = {
  checkIn: "2027-01-04", checkOut: "2027-01-11", currency: "USD", destination: "Denver",
  roomArrangements: [{ adults: 2, childrenAges: [8], infants: 0 }], hotels: ["Garden Hotel", "Station Hotel"],
};
const requestSeen = [];
function providerReply(input) {
  const { hotelName, checkinDate, checkoutDate, adults, children, childrenAges, rooms, roomArrangements, currency } = input;
  const propertyId = hotelName === "Garden Hotel" ? "garden" : "station";
  const offer = {
    propertyId, roomTypeName: "King Room", cancellationSummary: "Refundable until January 2.", refundable: true,
    payAtProperty: "$0", detailsUrl: `https://www.brek.com/stay/${propertyId}?mcp_request_id=discard`,
    wholesale: { total: 580.05, currency, includesTaxesAndFees: true, availability: "available" },
    comparison: { total: 32.34, currency, includesTaxesAndFees: true },
  };
  return { propertyId, property: { id: propertyId, name: hotelName, address: "2 Test Street" },
    stay: { checkinDate, checkoutDate, adults, children, childrenAges, rooms, roomArrangements: structuredClone(roomArrangements), currency },
    offers: [offer, { ...offer, payAtProperty: "$5" },
      { ...offer, propertyId: "another-hotel" },
      { ...offer, roomTypeName: "Masked", wholesale: { ...offer.wholesale, total: null } },
      { ...offer, roomTypeName: "Different currency", wholesale: { ...offer.wholesale, currency: "JPY" } }],
  };
}

test("live hotel references bind complete room terms, date and occupancy to one provider response", async () => {
  let available = true;
  let clock = 10;
  const mcp = { readToolAt(url, name) {
    assert.equal(url, "https://mcp.brek.com/mcp");
    assert.equal(name, "get_accommodation_offers");
    return available ? async input => (requestSeen.push(input), providerReply(input)) : null;
  } };
  const create = createLiveHotelOffers({ mcp, signal: new AbortController().signal, now: () => clock });
  const lookup = await create.read.run(create.read.schema.parse(details));
  assert.equal(lookup.hotels[0].offers.length, 1);
  assert.equal(lookup.hotels[0].offers[0].totalMinor, 58005);
  assert.deepEqual(lookup.hotels[0].offers[0].sources, ["https://www.brek.com/stay/garden"]);
  assert.deepEqual(requestSeen[0].childrenAges, [8]);
  assert.deepEqual(requestSeen[0].roomArrangements, details.roomArrangements);
  const input = { title: "Denver comparison", caption: "Your two choices", priorities: ["Flexible rate"],
    choices: lookup.hotels.map(x => ({ offerRef: x.offers[0].offerRef, fit: "A flexible option." })) };
  const guide = create.resolve(create.finish.schema.parse(input));
  assert.equal(guide.checkIn, "2027-01-04");
  assert.match(guide.guests, /2 adults, 1 child/u);
  assert.equal(guide.options[0].room, "King Room");
  assert.equal(guide.options[0].cancellation, "Refundable until January 2.");
  assert.equal(guide.options[0].address, "2 Test Street");
  assert.equal(guide.options[0].totalMinor, 58005);
  assert.equal(create.resolve({ ...input, choices: [input.choices[0], input.choices[0]] }), undefined);
  const other = await create.read.run({ ...details, checkOut: "2027-01-12" });
  assert.equal(create.resolve({ ...input, choices: [input.choices[0], { ...input.choices[1],
    offerRef: other.hotels[1].offers[0].offerRef }] }), undefined);
  available = false;
  assert.equal(create.resolve(input), undefined);
  available = true;
  clock += 600_000;
  assert.equal(create.resolve(input), undefined);
});

test("live hotel reads decline a different or incomplete stay and preserve other hotel results", async () => {
  const book = createLiveHotelOffers({ mcp: { readToolAt: () => async input => {
    const result = providerReply(input);
    if (input.hotelName === "Garden Hotel") result.stay.roomArrangements[0] = { ...result.stay.roomArrangements[0], childrenAges: [9] };
    return result;
  } }, signal: new AbortController().signal });
  const received = await book.read.run(details);
  assert.equal(received.hotels[0].status, "no_comparable_full_stay_rate");
  assert.equal(received.hotels[1].offers?.length, 1);
  assert.equal(createLiveHotelOffers({ mcp: {}, signal: new AbortController().signal }), null);
});
