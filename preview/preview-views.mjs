import { z } from "zod";

export const views = Object.freeze([
  { name: "phone-light", device: "phone", scheme: "light", width: 390, height: 844, mobile: true, tallest: 4000 },
  { name: "phone-dark", device: "phone", scheme: "dark", width: 390, height: 844, mobile: true, tallest: 4000 },
  { name: "desktop-light", device: "desktop", scheme: "light", width: 1440, height: 900, mobile: false, tallest: 3000 },
  { name: "desktop-dark", device: "desktop", scheme: "dark", width: 1440, height: 900, mobile: false, tallest: 3000 },
]);

export const measuresSchema = z.strictObject({
  status: z.number().int(),
  title: z.string(),
  schemeApplied: z.enum(["light", "dark"]),
  sideScroll: z.number(),
  wideElements: z.array(z.string()),
  pictures: z.number().int(),
  brokenPictures: z.number().int(),
  smallTargets: z.number().int(),
  hasViewportTag: z.boolean(),
  pageHeight: z.number(),
  shownHeight: z.number(),
  failedRequests: z.array(z.string()),
  consoleErrors: z.array(z.string()),
});

export function chooseViews(schemes) {
  const wanted = new Set(schemes?.length ? schemes : ["light", "dark"]);
  return views.filter(view => wanted.has(view.scheme));
}
