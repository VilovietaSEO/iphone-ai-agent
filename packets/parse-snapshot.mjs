import { contextPacketSpecs } from "./packet-registry.mjs";

const lastDateMs = 8_640_000_000_000_000;
const jsonRecord = value => value !== null && typeof value === "object" && !Array.isArray(value);

export function parseSnapshot(content) {
  try {
    const parsed = JSON.parse(content);
    if (!jsonRecord(parsed)) return null;
    const { at, notes } = parsed;
    if (!Number.isSafeInteger(at) || at < 0 || at > lastDateMs || !jsonRecord(notes)) return null;
    if (Object.keys(contextPacketSpecs).some(name => Object.hasOwn(notes, name) && typeof notes[name] !== "string")) return null;
    return { at, notes };
  } catch {
    return null;
  }
}
