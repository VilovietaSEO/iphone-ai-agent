import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { chromium } from "playwright";
import { hotelGuideHtml, hotelGuideMarkdown, hotelGuideSchema } from "./hotel-guide.mjs";
import { writeMessageAttachment } from "./write-message-attachment.mjs";

const source = "https://example.invalid/hotel";
const guide = {
  title: "Conference hotels",
  checkIn: "2027-01-11", checkOut: "2027-01-14", guests: "Two adults",
  priorities: ["Walk to the conference", "Flexible cancellation"], anchor: "Convention Center",
  currency: "USD", caption: "Two options with full prices and one without.",
  options: [
    { name: "Best fit", room: "King room", fit: "The owner prefers this quiet property.",
      totalMinor: 56500, rateKind: "room", recordedOn: null, trip: { minutes: 18, mode: "walk" }, cancellation: "Free cancellation through January 9.", sources: [source] },
    { name: "Price unavailable", room: null, fit: "A third option. <img src=https://example.invalid/probe>",
      totalMinor: null, rateKind: null, recordedOn: null, trip: null, cancellation: null, sources: [source] },
    { name: "Nearer venue", room: "Twin room", fit: "A shorter walk.",
      totalMinor: 46854, rateKind: "room", recordedOn: null, trip: { minutes: 8, mode: "walk" }, cancellation: "Nonrefundable.", sources: [source] },
  ],
};

test("hotel guide requires comparable totals, dates, and safe links", () => {
  assert.equal(hotelGuideSchema.safeParse(guide).success, true);
  assert.equal(hotelGuideSchema.safeParse({ ...guide, currency: null }).success, false);
  assert.equal(hotelGuideSchema.safeParse({ ...guide, anchor: null }).success, false);
  assert.equal(hotelGuideSchema.safeParse({ ...guide, checkOut: guide.checkIn }).success, false);
  for (const url of ["javascript:alert(1)", "http://example.invalid", "https://user@example.invalid",
    "https://example.invalid/hotel?bookingToken=fixture"]) {
    assert.equal(hotelGuideSchema.safeParse({ ...guide, options: [{ ...guide.options[0], sources: [url] }, guide.options[1]] }).success, false);
  }
});

test("a dated recorded starting price cannot stand in for a live room rate", () => {
  const recorded = { ...guide.options[1], totalMinor: 57500, rateKind: "recorded", recordedOn: "2026-12-09" };
  const starting = { ...guide.options[1], totalMinor: 49000, rateKind: "starting" };
  const comparison = { ...guide, options: [guide.options[0], recorded, starting] };
  assert.equal(hotelGuideSchema.safeParse(comparison).success, true);
  assert.match(hotelGuideHtml(comparison), /Total recorded on 2026-12-09/u);
  assert.match(hotelGuideMarkdown(comparison), /Current starting total/u);
  assert.doesNotMatch(hotelGuideHtml(comparison), /Lowest full-stay total/u);
  for (const bad of [{ ...recorded, recordedOn: null }, { ...starting, rateKind: "room" },
    { ...starting, cancellation: "Free cancellation" }, { ...recorded, room: "King room" }, { ...starting, rateKind: null }]) {
    assert.equal(hotelGuideSchema.safeParse({ ...guide, options: [guide.options[0], bad] }).success, false);
  }
});

test("private hotel guide sorts the exact file with no network and keeps unknowns last", async t => {
  const chrome = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
  if (!existsSync(chrome) && !existsSync(chromium.executablePath())) return t.skip("No Chromium browser installed.");
  const browser = await chromium.launch(existsSync(chrome) ? { executablePath: chrome } : {});
  t.after(() => browser.close());
  const directory = await mkdtemp(join(tmpdir(), "iphone-hotel-guide-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const filename = await writeMessageAttachment(directory, { format: "html", title: guide.title, hotelGuide: guide });
  assert.equal((await stat(filename)).mode & 0o777, 0o600);
  const html = await readFile(filename, "utf8");
  const page = await browser.newPage({ viewport: { width: 390, height: 820 }, offline: true, locale: "en-US" });
  const requests = [];
  page.on("request", request => requests.push(request.url()));
  await page.setContent(html);
  const names = () => page.locator("article h2").allTextContents();
  assert.deepEqual(await names(), ["Best fit", "Price unavailable", "Nearer venue"]);
  const sort = page.getByLabel("Sort by");
  await sort.selectOption("total");
  assert.deepEqual(await names(), ["Nearer venue", "Best fit", "Price unavailable"]);
  await sort.selectOption("trip");
  assert.deepEqual(await names(), ["Nearer venue", "Best fit", "Price unavailable"]);
  await sort.selectOption("fit");
  assert.equal((await names())[0], "Best fit");
  await page.locator("summary").first().click();
  assert.match(await page.locator("article").first().innerText(), /Free cancellation through January 9/u);
  assert.match(await page.locator("article").last().innerText(), /468.54/u);
  assert.equal(await page.locator("img").count(), 0);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 390);
  assert.deepEqual(requests, []);
  const preview = await browser.newPage({ javaScriptEnabled: false });
  await preview.setContent(html);
  assert.equal(await preview.locator("article").count(), 3);
  assert.equal(await preview.getByLabel("Sort by").isVisible(), false);
});
