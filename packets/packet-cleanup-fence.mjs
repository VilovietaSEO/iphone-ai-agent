import { mkdir, readFile, unlink } from "node:fs/promises";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { z } from "zod";
import { writeFileAtomically } from "../memory/write-file-atomically.mjs";
import { taskListPath } from "../autonomy/on-time.mjs";
import { ownerContextPath } from "../adapters/memory-store.mjs";
import { standingNotePath } from "./create-packet-store.mjs";
import { packetNames } from "./packet-registry.mjs";
import { packetSnapshotNames } from "./packet-snapshots.mjs";

export const ownerContextSource = "owner-context";
export const taskListSource = "task-list";
export const packetCleanupPath = name => name === ownerContextSource ? ownerContextPath
  : name === taskListSource ? taskListPath : standingNotePath(name);
const sourceNames = [ownerContextSource, taskListSource, ...packetNames, ...packetSnapshotNames];
const fenceSchema = z.array(z.strictObject({
  name: z.enum(sourceNames),
  stamp: z.string().regex(/^[a-f0-9]{20,64}$/u),
  replicaStamp: z.string().regex(/^[a-f0-9]{20,64}$/u).optional(),
  conflictStamp: z.string().regex(/^[a-f0-9]{20,64}$/u).optional(),
  note: z.boolean(),
  exported: z.boolean(),
})).min(1).max(sourceNames.length).refine(entries => new Set(entries.map(({ name }) => name)).size === entries.length);

export function createPacketCleanupFence(dataDir) {
  const dir = join(dataDir, "memory");
  const path = join(dir, "standing-cleanup.json");
  async function read() {
    const content = await readFile(path, "utf8").catch(error => {
      if (error.code === "ENOENT") return null;
      throw error;
    });
    if (content === null) return [];
    if (content.length > 12_288) throw new Error("The standing-note cleanup receipt is invalid.");
    return fenceSchema.parse(JSON.parse(content));
  }
  return {
    read,
    async write(entries) {
      if ((await read()).length) throw new Error("A standing-note cleanup is already unresolved.");
      const content = JSON.stringify(fenceSchema.parse(entries));
      await mkdir(dir, { recursive: true, mode: 0o700 });
      await writeFileAtomically(path, content);
      if (!isDeepStrictEqual(await read(), entries)) throw new Error("The standing-note cleanup receipt could not be verified.");
    },
    async clear(entries) {
      if (!isDeepStrictEqual(await read(), entries)) throw new Error("The standing-note cleanup receipt changed.");
      await unlink(path);
    },
  };
}
