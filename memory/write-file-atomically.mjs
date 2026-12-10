import { rename, writeFile } from "node:fs/promises";

export async function writeFileAtomically(path, content, { exclusiveTemporary = false } = {}) {
  const temporary = `${path}.${process.pid}.tmp`;
  await writeFile(temporary, content, { mode: 0o600, flag: exclusiveTemporary ? "wx" : "w" });
  await rename(temporary, path);
}
