import { sectionLines } from "../packets/read-section-lines.mjs";
import { durableKind, durableSource } from "./durable-memory-schema.mjs";

const packetKinds = Object.freeze({
  Facts: durableKind.fact,
  Preferences: durableKind.preference,
  Commitments: durableKind.commitment,
  Decisions: durableKind.decision,
  Relationships: durableKind.relationship,
});

export function demotePacketLine({ store, before, content, observedAt }) {
  const section = Object.keys(packetKinds).find(heading => sectionLines(content, heading).includes(before));
  if (!store || !section) return false;
  try {
    store.add({ fact: before.trim().replace(/^-\s+/, ""), kind: packetKinds[section], source: durableSource.packet, observedAt });
    return true;
  } catch {
    return false;
  }
}
