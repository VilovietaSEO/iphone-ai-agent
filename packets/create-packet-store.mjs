import { contextPacketSpecs } from "./packet-registry.mjs";
import { packetSnapshotName } from "./packet-snapshots.mjs";
import { parseSnapshot } from "./parse-snapshot.mjs";

export const standingNotePath = name => `executive-text/standing/${name}`;

export function createPacketStore(mcp, { vault, base = "executive-text/standing" }) {
  const path = name => `${base}/${name}`;
  const same = (value, target) => typeof value === "string" && value.replace(/\.md$/, "") === target;

  async function read(name) {
    const result = await mcp.call("memory_get", { vault, path: path(name) });
    if (result?.ok && same(result.note?.path, path(name)) && typeof result.note.content === "string" &&
        Number.isSafeInteger(result.note.revision) && result.note.revision > 0) {
      return { content: result.note.content, revision: result.note.revision };
    }
    if (result?.error === "note not found") return null;
    throw new Error("Context packet unavailable.");
  }

  async function write(name, content, revision) {
    const result = await mcp.call("memory_put", { vault, path: path(name), content,
      ...(revision ? { baseRevision: revision }
        : { title: `iPhone AI Agent — ${contextPacketSpecs[name]?.title ?? name}`, props: { embed: false } }) });
    if (result?.ok && same(result.note?.path, path(name)) && Number.isSafeInteger(result.note.revision) && result.note.revision > 0) {
      if (!revision || result.note.revision > revision) return { content, revision: result.note.revision };
      const back = await read(name);
      if (back?.content === content) return back;
    }
    const error = new Error("Context packet write unconfirmed.");
    error.conflict = result?.conflict === true;
    throw error;
  }

  return {
    read, write,
    async loadAll(seeds = {}) {
      const entries = await Promise.all(Object.keys(contextPacketSpecs).map(async name => {
        const found = await read(name);
        return [name, found ?? { content: seeds[name] ?? contextPacketSpecs[name].template, revision: 0 }];
      }));
      return Object.fromEntries(entries);
    },
    async snapshot(slot, notes, at) {
      const existing = await read(packetSnapshotName(slot));
      await write(packetSnapshotName(slot), JSON.stringify({ at, notes }), existing?.revision ?? 0);
    },
    async readSnapshot(slot) {
      const found = await read(packetSnapshotName(slot));
      if (!found) return null;
      return parseSnapshot(found.content);
    },
  };
}
