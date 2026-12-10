import { isDeepStrictEqual } from "node:util";
import { ownerContextPath } from "../adapters/memory-store.mjs";
import { standingNotePath } from "./create-packet-store.mjs";
import { credentialFree, usable } from "./check-packet-usable.mjs";
import { packetNames } from "./packet-registry.mjs";
import { packetSnapshotNames } from "./packet-snapshots.mjs";
import { parseSnapshot } from "./parse-snapshot.mjs";

import { ownerContextSource, packetCleanupPath, taskListSource } from "./packet-cleanup-fence.mjs";

export const packetCleanupResultVersion = (stamp, name, content) => stamp(["standing-note-result", name, content]);
const vaultResultVersion = (stamp, name, content) => stamp(["standing-vault-result", name, content]);

const conflictResultVersion = (stamp, name, copies) => stamp(["standing-conflict-result", name, copies]);

function rewriteSnapshot(content, rewrite) {
  const snapshot = parseSnapshot(content);
  if (!snapshot) throw new Error("A standing-note snapshot could not be read.");
  const raw = JSON.parse(content);
  if (Object.keys(raw).some(key => key !== "at" && key !== "notes") ||
      Object.keys(snapshot.notes).some(name => !packetNames.includes(name))) {
    throw new Error("A standing-note snapshot contains unrecognized material.");
  }
  const notes = Object.fromEntries(Object.entries(snapshot.notes)
    .map(([name, before]) => [name, rewritePacket(name, before, rewrite)]));
  return isDeepStrictEqual(snapshot.notes, notes) ? content : JSON.stringify({ at: snapshot.at, notes });
}

function rewritePacket(name, before, rewrite) {
  const after = rewrite(before, name);
  if (after !== before && !usable(name, after)) throw new Error("Invalid standing-note replacement.");
  return after;
}

export function createReviewedPacketCleanup(store, ownerContext, noteExports, replica, conflictCopies, taskList) {
  const sources = [...packetNames, ...packetSnapshotNames].map(name => ({ name,
    exportPath: packetNames.includes(name) ? standingNotePath(name) : undefined,
    read: () => store.read(name), write: (content, revision) => store.write(name, content, revision),
    rewrite: (content, rewrite) => packetNames.includes(name) ? rewritePacket(name, content, rewrite) : rewriteSnapshot(content, rewrite),
  }));
  if (ownerContext) sources.push({ name: ownerContextSource, exportPath: ownerContextPath, ...ownerContext,
    rewrite(content, rewrite) {
      const after = rewrite(content, ownerContextSource);
      if (after !== content && (typeof after !== "string" || Buffer.byteLength(after) > 4000 || !credentialFree(after))) {
        throw new Error("Invalid owner context replacement.");
      }
      return after;
    },
  });
  if (taskList) sources.push({
    name: taskListSource, exportPath: packetCleanupPath(taskListSource), ...taskList,
    rewrite(content, rewrite) {
      const after = rewrite(content, taskListSource);
      if (after !== content && (typeof after !== "string" || Buffer.byteLength(after) > 180_000 || !credentialFree(after))) {
        throw new Error("Invalid task-list replacement.");
      }
      return after;
    },
  });
  async function scan({ rewrite, stamp, signal }) {
    const reviewed = [];
    const conflictNames = await conflictCopies?.list();
    for (const source of sources) {
      const { name } = source;
      const exportTracked = source.exportPath && (noteExports?.tracks?.(source.exportPath) ?? true);
      signal?.throwIfAborted();
      const found = await source.read();
      const before = found?.content ?? null;
      const after = found ? source.rewrite(before, rewrite) : null;
      const exported = noteExports && exportTracked ? await noteExports.read(source.exportPath) : null;
      const refreshExport = Boolean(noteExports && exportTracked &&
        (exported !== null || (name !== taskListSource && noteExports.createsMissing)));
      const conflicts = await conflictCopies?.readCopies(packetCleanupPath(name), conflictNames);
      const replacements = conflicts?.map(({ name, content }) => ({ name, content: source.rewrite(content, rewrite) }));
      const changeConflicts = !isDeepStrictEqual(conflicts, replacements);
      const canReviewVault = typeof replica?.readNoteForCleanup === "function";
      const vault = canReviewVault ? await replica.readNoteForCleanup(packetCleanupPath(name)) : undefined;
      const vaultAfter = vault ? source.rewrite(vault.content, rewrite) : null;
      const changeVault = vaultAfter !== (vault?.content ?? null);
      const changeNote = before !== after;
      const affectedExport = exported !== null && rewrite(exported, name) !== exported;
      if (!changeNote && !affectedExport && !changeVault && !changeConflicts) continue;
      const id = stamp(["standing-note", name]);
      const version = stamp([id, found?.revision ?? null, before, after, exported, vault?.revision ?? null, vault?.content ?? null, vaultAfter, conflicts, replacements]);
      if (![id, version].every(value => typeof value === "string" && /^[a-f0-9]{20,64}$/u.test(value))) {
        throw new Error("Invalid standing-note review version.");
      }
      reviewed.push({ source, refreshExport, revision: found?.revision ?? null, after, changeNote, exported, canReviewVault, changeVault, vaultRevision: vault?.revision, vaultAfter, conflicts, replacements, target: {
        id, version, category: name === "preferences" ? "preferences" : name === taskListSource ? "derived" : "context", action: "rewrite",
      } });
    }
    return reviewed.sort((left, right) => (left.target.category + left.target.id).localeCompare(right.target.category + right.target.id));
  }

  return {
    async review(options) {
      const reviewed = await scan(options);
      return reviewed.map(({ target }) => target);
    },
    async verify({ entries, stamp, signal, verifyReplica }) {
      const conflictNames = await conflictCopies?.list();
      for (const entry of entries) {
        signal?.throwIfAborted();
        const source = sources.find(item => item.name === entry.name);
        if (!source) return false;
        const current = (await source.read())?.content ?? null;
        if (packetCleanupResultVersion(stamp, entry.name, current) !== entry.stamp) return false;
        if (entry.exported && (!noteExports || !source.exportPath || await noteExports.read(source.exportPath) !== current)) return false;
        if (entry.conflictStamp) {
          const copies = await conflictCopies?.readCopies(packetCleanupPath(entry.name), conflictNames);
          if (!copies || conflictResultVersion(stamp, entry.name, copies) !== entry.conflictStamp) return false;
        }
        if (entry.replicaStamp && !verifyReplica) return false;
        const expectedReplica = entry.replicaStamp
          ? value => vaultResultVersion(stamp, entry.name, value) === entry.replicaStamp : current;
        if (verifyReplica && !await verifyReplica(packetCleanupPath(entry.name), expectedReplica)) return false;
      }
      return entries.length > 0;
    },
    async apply({ targets, rewrite, stamp, signal, onWriting }) {
      const reviewed = await scan({ rewrite, stamp, signal });
      if (!isDeepStrictEqual(reviewed.map(({ target }) => target), targets)) {
        throw new Error("The reviewed standing notes changed.");
      }
      signal?.throwIfAborted();
      if (reviewed.length && onWriting) await onWriting(reviewed.map(({ source, after, changeNote, refreshExport, canReviewVault, vaultAfter, replacements }) => ({
        name: source.name, stamp: packetCleanupResultVersion(stamp, source.name, after), note: changeNote,
        ...(canReviewVault ? { replicaStamp: vaultResultVersion(stamp, source.name, vaultAfter) } : {}),
        ...(replacements ? { conflictStamp: conflictResultVersion(stamp, source.name, replacements) } : {}),
        exported: refreshExport,
      })));
      if (replica?.readNoteForCleanup || conflictCopies || reviewed.some(item => item.source.name === taskListSource)) {
        const drained = await scan({ rewrite, stamp, signal });
        if (!isDeepStrictEqual(drained.map(({ target }) => target), targets)) throw new Error("The reviewed standing notes changed.");
      }
      for (const { source, changeVault, vaultAfter, vaultRevision } of reviewed) {
        signal?.throwIfAborted();
        if (changeVault) await replica.writeHeldNote(packetCleanupPath(source.name), vaultAfter, vaultRevision, signal);
      }
      for (const { source, conflicts, replacements } of reviewed) {
        for (const [index, copy] of (conflicts ?? []).entries()) {
          signal?.throwIfAborted();
          const after = replacements[index].content;
          if (copy.content !== after) {
            await conflictCopies.replace(packetCleanupPath(source.name), { name: copy.name, before: copy.content, after });
          }
        }
      }
      for (const { source, revision, after, changeNote } of reviewed) {
        signal?.throwIfAborted();
        if (changeNote) await source.write(after, revision);
      }
      for (const { source, revision, after, changeNote, exported, refreshExport } of reviewed) {
        const confirmSource = async () => {
          signal?.throwIfAborted();
          const saved = await source.read();
          if ((saved?.content ?? null) !== after || (changeNote ? !(saved?.revision > revision) : (saved?.revision ?? null) !== revision)) {
            throw new Error("A standing-note replacement could not be verified.");
          }
        };
        if (refreshExport) {
          await noteExports.replace({ path: source.exportPath, before: exported, after, confirmSource });
        } else await confirmSource();
      }
      if ((await scan({ rewrite, stamp, signal })).length) throw new Error("A standing-note replacement is incomplete.");
    },
  };
}
