import { constants } from "node:fs";
import { appendFile, mkdir, open, readFile } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";

export function createGoalWorkFile({ dataDir, limits }) {
  const workFile = id => join(dataDir, "goals", `${id}.md`);
  const work = {
    read: async id => (dataDir ? await readFile(workFile(id), "utf8").catch(() => "") : ""),
    async attachment(id, { title, format, startAt }) {
      if (!dataDir) return;
      // The work-file writer caps UTF-16 characters and appends a two-character separator.
      const sourceCharacters = limits.goalFileBytes + 2;
      const sourceBytes = sourceCharacters * 3;
      let file;
      try {
        file = await open(workFile(id), constants.O_RDONLY | constants.O_NONBLOCK);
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
    async append(id, text) {
      if (!dataDir) return { error: "No work file is available. Keep what you need in your notes." };
      const existing = await work.read(id);
      if (existing.length + text.length > limits.goalFileBytes) return { error: "The work file is full. Finish with what you have." };
      await mkdir(join(dataDir, "goals"), { recursive: true, mode: 0o700 });
      await appendFile(workFile(id), text.trimEnd() + "\n\n", { mode: 0o600 });
      return { saved: true, workFileCharacters: existing.length + text.length + 2 };
    },
  };
  return work;
}

export function workFileTools(work, goalId, limits) {
  return [
    { name: "goal_notes_append", schema: z.strictObject({ text: z.string().trim().min(1).max(12_000) }),
      description: "Add results to this goal's work file so they survive between steps. Write finished material here as you produce it.",
      run: ({ text: addition }) => work.append(goalId, addition) },
    { name: "goal_notes_read", schema: z.strictObject({ offset: z.number().int().min(0).max(limits.goalFileBytes).optional() }),
      description: "Read this goal's work file, 8,000 characters at a time from an offset.",
      run: async ({ offset = 0 }) => {
        const all = await work.read(goalId);
        return { characters: all.length, offset, text: all.slice(offset, offset + 8000), nextOffset: offset + 8000 < all.length ? offset + 8000 : null };
      } },
  ];
}
