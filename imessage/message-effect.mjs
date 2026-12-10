import { z } from "zod";

import { durableTextIsSafe } from "../durable-memory/check-durable-text.mjs";
import { replyStyle } from "./reply-style.mjs";

export const messageEffectReply = z.strictObject({
  effect: z.enum(["confetti", "loud"]),
  text: z.string().trim().min(1).max(200).refine(text => !/[\r\n]/u.test(text)),
});

export function effectText(value) {
  const parsed = messageEffectReply.safeParse(value);
  if (!parsed.success) return undefined;
  const text = replyStyle(parsed.data.text);
  if (!text || !durableTextIsSafe(text)) return undefined;
  return { effect: parsed.data.effect, text };
}
