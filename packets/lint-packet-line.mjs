import { normalizePacketLine } from "./normalize-packet-line.mjs";
import { credentialFree } from "./check-packet-usable.mjs";

export function lintLine(line) {
  if (typeof line !== "string" || /[\r\n]/.test(line)) return "Use one line.";
  const value = normalizePacketLine(line);
  if (value.length < 3 || value.length > 280) return "Keep the line between 3 and 280 characters.";
  if (!credentialFree(value)) return "Leave credentials and sign-in links out of notes.";
  return null;
}
