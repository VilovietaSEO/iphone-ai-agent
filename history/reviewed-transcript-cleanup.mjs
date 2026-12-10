import { randomUUID } from "node:crypto";
import { open, readFile, rename, rm } from "node:fs/promises";
import { isDeepStrictEqual } from "node:util";

const maxTranscriptTargets = 24;
const targetId = (space, seq) => space + seq.toString(16).padStart(19, "0");

async function openIfPresent(path) {
  try { return await open(path, "r"); } catch (error) {
    if (error.code === "ENOENT") return null;
    throw error;
  }
}

async function walkRows(path, decode, visit) {
  const source = await openIfPresent(path);
  if (!source) return;
  try {
    for await (const line of source.readLines()) {
      if (!line.trim()) continue;
      const row = decode(JSON.parse(line));
      if (!row) throw new Error("Transcript coverage is incomplete.");
      await visit(row, line);
    }
  } finally {
    await source.close();
  }
}

async function getCheckpoint(path) {
  const text = await readFile(path, "utf8").catch(error => {
    if (error.code === "ENOENT") return undefined;
    throw error;
  });
  if (text === undefined) return undefined;
  const value = JSON.parse(text);
  if (typeof value?.markdown !== "string" || !Number.isSafeInteger(value.through) || value.through < 0) {
    throw new Error("Checkpoint coverage is incomplete.");
  }
  return value;
}

export async function reviewedTranscript({ files, decode, rewrite, stamp, signal }) {
  const patches = new Map();
  const checkpoint = await getCheckpoint(files.checkpoint);
  const add = (id, patch, before, after) => {
    if (patches.has(id) || patches.size >= maxTranscriptTargets) throw new Error("Transcript cleanup selection is incomplete or too large.");
    const version = stamp([id, before, after]);
    if (typeof version !== "string" || !/^[a-f0-9]{20,64}$/u.test(version)) throw new Error("Invalid transcript review version.");
    patches.set(id, { ...patch, target: { id, version, category: "context", action: "rewrite" } });
  };
  for (const [space, path] of [["a", files.turns], ["b", files.archive]]) {
    await walkRows(path, decode, row => {
      signal?.throwIfAborted();
      const user = rewrite(row.user);
      const assistant = rewrite(row.assistant);
      if (typeof user !== "string" || typeof assistant !== "string") throw new Error("Invalid reviewed transcript replacement.");
      if (user === row.user && assistant === row.assistant) return;
      const after = { ...row, user, assistant, excludeFromLearning: true };
      add(targetId(space, row.seq), { space, seq: row.seq, before: row, after }, row, after);
    });
  }
  if (checkpoint) {
    const markdown = rewrite(checkpoint.markdown);
    if (typeof markdown !== "string") throw new Error("Invalid reviewed checkpoint replacement.");
    if (markdown !== checkpoint.markdown) {
      const after = { ...checkpoint, markdown };
      add(targetId("c", 0), { space: "c", before: checkpoint, after }, checkpoint, after);
    }
  }
  const targets = [...patches.values()].map(({ target }) => target).sort((a, b) => a.id.localeCompare(b.id));
  return { patches, targets };
}

export async function applyTranscriptRows({ path, space, decode, patches, signal }) {
  const selected = [...patches.values()].filter(patch => patch.space === space);
  if (!selected.length) return;
  const temporary = `${path}.${randomUUID()}.tmp`;
  const file = await open(temporary, "wx", 0o600);
  const seen = new Set();
  try {
    try {
      await walkRows(path, decode, async (row, line) => {
        signal?.throwIfAborted();
        const patch = patches.get(targetId(space, row.seq));
        if (patch && (seen.has(row.seq) || !isDeepStrictEqual(row, patch.before))) throw new Error("The reviewed transcript changed.");
        if (patch) seen.add(row.seq);
        await file.writeFile((patch ? JSON.stringify(patch.after) : line) + "\n");
      });
      if (seen.size !== selected.length) throw new Error("A reviewed transcript record is missing.");
      await file.sync();
    } finally {
      await file.close();
    }
    signal?.throwIfAborted();
    await rename(temporary, path);
    seen.clear();
    await walkRows(path, decode, row => {
      const patch = patches.get(targetId(space, row.seq));
      if (patch && !isDeepStrictEqual(row, patch.after)) throw new Error("The saved transcript replacement could not be verified.");
      if (patch) seen.add(row.seq);
    });
    if (seen.size !== selected.length) throw new Error("The saved transcript replacement could not be verified.");
  } finally {
    await rm(temporary, { force: true });
  }
}

export async function readTranscriptFence(path) {
  const raw = await readFile(path, "utf8").catch(error => {
    if (error.code === "ENOENT") return undefined;
    throw error;
  });
  if (raw === undefined) return null;
  const { seqs, checkpoint, expected = [] } = JSON.parse(raw);
  if (!Array.isArray(seqs) || typeof checkpoint !== "boolean" || seqs.length > maxTranscriptTargets ||
      seqs.some(seq => !Number.isSafeInteger(seq) || seq <= 0) || !Array.isArray(expected) || expected.length > maxTranscriptTargets ||
      expected.some(item => typeof item?.id !== "string" || !/^[abc][a-f0-9]{19}$/u.test(item.id) ||
        typeof item.version !== "string" || !/^[a-f0-9]{20,64}$/u.test(item.version))) {
    throw new Error("The transcript cleanup fence is invalid.");
  }
  return { seqs, checkpoint, expected };
}

export const archiveFenceRow = row => ({ seq: row.seq, at: row.at, user: "", assistant: "", excludeFromLearning: true });

export async function verifyTranscriptFence({ files, decode, fence, stamp }) {
  if (!fence.expected?.length) return false;
  const remaining = new Map(fence.expected.map(item => [item.id, item.version]));
  const seen = new Set();
  if (remaining.size !== fence.expected.length) return false;
  const matches = (id, value) => {
    if (seen.has(id) || stamp([id, value]) !== remaining.get(id)) throw new Error("The reviewed transcript replacement is incomplete.");
    seen.add(id);
  };
  try {
    if (fence.checkpoint) {
      const id = targetId("c", 0);
      const checkpoint = await getCheckpoint(files.checkpoint);
      if (!checkpoint) return false;
      matches(id, checkpoint);
    }
    for (const [space, path] of [["a", files.turns], ["b", files.archive]]) {
      await walkRows(path, decode, row => {
        const id = targetId(space, row.seq);
        if (remaining.has(id)) matches(id, row);
      });
    }
  } catch {
    return false;
  }
  return seen.size === remaining.size;
}
