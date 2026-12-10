import { constants } from "node:fs";
import { appendFile, mkdir, open, readdir, readFile, realpath, unlink } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";

const exactGoalId = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/iu;

export function createGoalWorkFile({ dataDir, limits }) {
  const writing = new Map();
  const fenced = new Set();
  const workFile = (id, revision) => join(dataDir, "goals", revision ? `${id}.${revision}.md` : `${id}.md`);
  const work = {
    isFenced: id => fenced.has(id),
    async fence(ids) {
      ids.forEach(id => fenced.add(id));
      await Promise.allSettled(ids.map(id => writing.get(id)));
    },
    async reviewFiles(id, stamp, inspect) {
      if (!exactGoalId.test(id)) throw new Error("Invalid goal work-file identity.");
      if (!dataDir) throw new Error("Goal work-file storage is unavailable.");
      const root = await realpath(dataDir);
      const dir = join(root, "goals");
      const actual = await realpath(dir).catch(error => { if (error.code === "ENOENT") return null; throw error; });
      if (actual === null) return [];
      if (actual !== dir) throw new Error("Goal work-file storage could not be verified.");
      const filename = new RegExp(`^${id}(?:\\.([1-9][0-9]*))?\\.md$`, "u");
      const results = [];
      for (const entry of await readdir(dir, { withFileTypes: true })) {
        const match = filename.exec(entry.name);
        if (!match) continue;
        if (!entry.isFile() || results.length >= 24) throw new Error("Goal work-file scope could not be verified.");
        const revision = match[1] === undefined ? 0 : Number(match[1]);
        if (!Number.isSafeInteger(revision)) throw new Error("Invalid goal work-file revision.");
        const path = join(dir, entry.name);
        const file = await open(path, constants.O_RDONLY | constants.O_NONBLOCK | constants.O_NOFOLLOW);
        try {
          const info = await file.stat();
          if (!info.isFile() || info.size > (limits.goalFileBytes + 2) * 3) throw new Error("Goal work-file scope could not be verified.");
          const bytes = await file.readFile();
          if (bytes.length !== info.size) throw new Error("Goal work file changed during review.");
          inspect?.(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
          const version = stamp(["goal-file", id, revision, bytes.toString("base64")]);
          if (typeof version !== "string" || !/^[a-f0-9]{20,64}$/u.test(version)) throw new Error("Invalid goal work-file version.");
          results.push({ revision, version });
        } finally {
          await file.close();
        }
      }
      return results.sort((a, b) => a.revision - b.revision);
    },
    async removeReviewedFiles(id, expected, stamp) {
      if (!fenced.has(id)) throw new Error("Goal work must stop before removing files.");
      const fresh = await work.reviewFiles(id, stamp);
      if (JSON.stringify(fresh) !== JSON.stringify(expected)) throw new Error("The reviewed goal work files changed.");
      for (const { revision } of fresh) await unlink(workFile(id, revision));
      if ((await work.reviewFiles(id, stamp)).length) throw new Error("Goal work-file removal could not be verified.");
    },
    read: async (id, revision = 0) => (dataDir && !fenced.has(id) ? await readFile(workFile(id, revision), "utf8").catch(() => "") : ""),
    async readPrevious(id, revision) {
      if (!dataDir || !revision || fenced.has(id)) return "";
      const names = await readdir(join(dataDir, "goals")).catch(() => []);
      const previous = names.flatMap(name => {
        if (name === `${id}.md`) return [0];
        if (!name.startsWith(`${id}.`) || !name.endsWith(".md")) return [];
        const number = Number(name.slice(id.length + 1, -3));
        return Number.isSafeInteger(number) && number > 0 && number < revision ? [number] : [];
      });
      return previous.length ? work.read(id, Math.max(...previous)) : "";
    },
    async attachment(id, { title, format, startAt }, revision = 0) {
      if (!dataDir || fenced.has(id)) return;
      // The work-file writer caps UTF-16 characters and appends a two-character separator.
      const sourceCharacters = limits.goalFileBytes + 2;
      const sourceBytes = sourceCharacters * 3;
      let file;
      try {
        file = await open(workFile(id, revision), constants.O_RDONLY | constants.O_NONBLOCK);
        const info = await file.stat();
        if (!info.isFile() || info.size === 0 || info.size > sourceBytes) return;
        const buffer = Buffer.alloc(info.size + 1);
        let bytes = 0;
        while (bytes < buffer.length) {
          const { bytesRead } = await file.read(buffer, bytes, buffer.length - bytes, bytes);
          if (!bytesRead) break;
          bytes += bytesRead;
        }
        if (bytes !== info.size) return;
        const source = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(buffer.subarray(0, bytes));
        if (source.length > sourceCharacters) return;
        if (startAt !== undefined && !startAt.trim()) return;
        const from = startAt === undefined ? 0 : source.lastIndexOf(startAt);
        if (from < 0) return;
        const markdown = source.slice(from);
        if (!markdown.trim()) return;
        return { title, format: markdown.length > limits.goalDocumentCharacters ? "markdown" : format, markdown };
      } catch {
        return;
      } finally {
        await file?.close().catch(() => {});
      }
    },
    append(id, text, revision = 0, signal) {
      if (!dataDir) return Promise.resolve({ error: "No work file is available. Keep what you need in your notes." });
      const stopped = () => signal?.aborted || fenced.has(id);
      if (stopped()) return Promise.resolve({ error: "This goal is no longer writing work." });
      const prior = writing.get(id) ?? Promise.resolve();
      const pending = prior.catch(() => {}).then(async () => {
        if (stopped()) return { error: "This goal is no longer writing work." };
        const existing = await work.read(id, revision);
        if (existing.length + text.length > limits.goalFileBytes) return { error: "The work file is full. Finish with what you have." };
        await mkdir(join(dataDir, "goals"), { recursive: true, mode: 0o700 });
        if (stopped()) return { error: "This goal is no longer writing work." };
        await appendFile(workFile(id, revision), text.trimEnd() + "\n\n", { mode: 0o600 });
        return { saved: true, workFileCharacters: existing.length + text.length + 2 };
      });
      writing.set(id, pending);
      const clear = () => { if (writing.get(id) === pending) writing.delete(id); };
      void pending.then(clear, clear);
      return pending;
    },

  };
  return work;
}

export function workFileTools(work, goalId, limits, revision = 0, signal) {
  return [
    { name: "goal_notes_append", schema: z.strictObject({ text: z.string().trim().min(1).max(12_000) }),
      description: "Add results to this goal's work file so they survive between steps. Write finished material here as you produce it.",
      run: ({ text: addition }) => work.append(goalId, addition, revision, signal) },
    { name: "goal_notes_read", schema: z.strictObject({ offset: z.number().int().min(0).max(limits.goalFileBytes).optional(), previous: z.boolean().optional() }),
      description: "Read this goal's current work file, 8,000 characters at a time. Set previous to read earlier research as reference after an owner correction. Only the current file can be delivered.",
      run: async ({ offset = 0, previous = false }) => {
        const all = previous ? await work.readPrevious(goalId, revision) : await work.read(goalId, revision);
        return { characters: all.length, offset, text: all.slice(offset, offset + 8000), nextOffset: offset + 8000 < all.length ? offset + 8000 : null };
      } },
  ];
}
