import { durableTextIsSafe } from "./check-durable-text.mjs";

const generatedLines = [
  /^\[Runtime note: [\p{L}\p{M}'’ .-]{1,40} did not text\. You sent the next message on your own at [^\r\n]+\.\]$/u,
  /^\[This text came with [^\r\n]+\. In message \d+ they are: [^\r\n]+\. Look before you answer: attachment_view shows you a picture and video_watch plays a video\.\]$/,
  /^\[A voice message arrived and its words could not be read(?: because no OpenRouter key is configured)?\. Say so in one line and ask for it as a text\.\]$/,
  /^\[This arrived as a voice message\. What follows is the transcription, which can mishear names and numbers\.\]$/,
  /^\[The runtime cut this (?:text|transcription) off here at 12,000 characters\.\]$/,
  /^\[The rest of this text is in the transcript\.\]$/,
  /^Briefly explain how to text the executive assistant and give two examples\.$/,
];

export function ownerEvidenceText(value) {
  if (!durableTextIsSafe(value)) return "";
  return value.split("\n").filter(line => !generatedLines.some(pattern => pattern.test(line.trim()))).join("\n").trim();
}
