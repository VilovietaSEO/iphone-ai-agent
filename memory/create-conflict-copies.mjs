import { constants } from "node:fs";
import { lstat, open, readdir } from "node:fs/promises";
import { join } from "node:path";
import { conflictCopyPrefix } from "./save-conflict-copy.mjs";
import { writeFileAtomically } from "./write-file-atomically.mjs";

const timestampAndSuffix = /^\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}\.\d{3}Z\.md(?:\.\d+\.tmp)*$/u;
const maxCopyBytes = 1024 * 1024;

const belongsTo = (name, path) => {
  const prefix = conflictCopyPrefix(path);
  return name.startsWith(prefix) && timestampAndSuffix.test(name.slice(prefix.length));
};

export function createConflictCopies(dir) {
  async function list() {
    const directory = await lstat(dir).catch(error => {
      if (error.code === "ENOENT") return null;
      throw error;
    });
    if (!directory) return [];
    if (!directory.isDirectory()) throw new Error("The note conflict archive could not be reviewed.");
    return (await readdir(dir)).sort();
  }

  async function read(name) {
    const file = await open(join(dir, name), constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    try {
      const info = await file.stat();
      if (!info.isFile() || info.nlink !== 1 || info.size > maxCopyBytes) {
        throw new Error("A note conflict copy could not be reviewed.");
      }
      const bytes = Buffer.alloc(info.size + 1);
      const { bytesRead } = await file.read({ buffer: bytes, length: bytes.length, position: 0 });
      if (bytesRead !== info.size) throw new Error("A note conflict copy changed during review.");
      return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes.subarray(0, bytesRead));
    } finally {
      await file.close();
    }
  }

  return {
    list,
    async readCopies(path, names) {
      const copies = [];
      for (const name of names.filter(name => belongsTo(name, path))) {
        copies.push({ name, content: await read(name) });
      }
      return copies;
    },
    async replace(path, { name, before, after }) {
      if (!belongsTo(name, path) || !(await list()).includes(name) || await read(name) !== before) {
        throw new Error("A reviewed note conflict copy changed.");
      }
      await writeFileAtomically(join(dir, name), after, { exclusiveTemporary: true });
      if (await read(name) !== after) throw new Error("A note conflict replacement could not be verified.");
    },
  };
}
