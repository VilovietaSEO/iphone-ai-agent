import { z } from "zod";

export const learnedItemsSchema = z.strictObject({
  items: z.array(z.strictObject({
    action: z.enum(["add", "replace"]),
    section: z.string().trim().min(1).max(60), line: z.string().trim().min(3).max(240),
    match: z.string().trim().min(4).max(280).optional(),
    quote: z.string().trim().min(12).max(400),
  })).max(8),
  interests: z.array(z.strictObject({
    title: z.string().trim().min(3).max(80).describe("A short name for what he wants or is curious about."),
    quote: z.string().trim().min(8).max(400).describe("His exact words that show it."),
  })).max(2).optional(),
  motions: z.array(z.strictObject({
    id: z.uuid().describe("The ID of an interest already noted."),
    kind: z.enum(["followed_up", "not_interested"]),
    quote: z.string().trim().min(8).max(400).describe("His exact words that show it."),
  })).max(4).optional(),
});
