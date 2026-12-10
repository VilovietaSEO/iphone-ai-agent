import { lstat, readFile, unlink } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { validateMemoryPath } from "./validate-memory-path.mjs";
import { writeNoteExport } from "./write-note-export.mjs";

const maxExportBytes = 200_000;

export function createNoteExports({ dir, paths, createsMissing = true, write = writeNoteExport }) {
  dir = resolve(dir);
  if (paths.some(path => !validateMemoryPath(path).ok)) throw new Error("Invalid note export path.");
  const known = new Set(paths);
  const tail = new Map();
  function serial(path, action) {
    if (!known.has(path)) throw new Error("Unknown note export.");
    const previous = tail.get(path) ?? Promise.resolve();
    const next = previous.then(action);
    const settled = next.catch(() => {});
    tail.set(path, settled);
    void settled.then(() => { if (tail.get(path) === settled) tail.delete(path); });
    return next;
  }

  const file = path => join(dir, `${path}.md`);
  async function checkDirectories(path) {
    for (let parent = dirname(file(path)); ; parent = dirname(parent)) {
      const directory = await lstat(parent).catch(error => {
        if (error.code === "ENOENT") return null;
        throw error;
      });
      if (directory && !directory.isDirectory()) throw new Error("A note export directory is invalid.");
      if (parent === dir) break;
    }
  }

  async function read(path) {
    await checkDirectories(path);
    try {
      const info = await lstat(file(path));
      if (!info.isFile() || info.size > maxExportBytes) throw new Error("A note export could not be reviewed.");
      return await readFile(file(path), "utf8");
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
      return null;
    }
  }

  return {
    createsMissing,
    tracks: path => known.has(path),
    publish: ({ path, content }) => serial(path, async () => {
      await checkDirectories(path);
      await write({ dir, path, content });
    }),
    read: path => serial(path, () => read(path)),
    replace: ({ path, before, after, confirmSource }) => serial(path, async () => {
      await confirmSource();
      const current = await read(path);
      if (current !== before && current !== after) throw new Error("The note export changed after review.");
      if (current !== after) {
        if (after === null) await unlink(file(path));
        else await write({ dir, path, content: after });
      }
      if (await read(path) !== after) throw new Error("The note export could not be verified.");
      await confirmSource();
    }),
  };
}
