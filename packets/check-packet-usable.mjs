import { historyPair } from "../history/compaction.mjs";
import { contextPacketSpecs } from "./packet-registry.mjs";

export const credentialFree = value => historyPair(0, value, "").user === value;
export const authorized = (note, actor, action) => contextPacketSpecs[note]?.editors[actor]?.includes(action) ?? false;

export function usable(name, content) {
  return typeof content === "string" && content.trim().length > 0 &&
    Buffer.byteLength(content) <= contextPacketSpecs[name].cap && credentialFree(content);
}
