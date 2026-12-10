import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { writeFileAtomically } from "./write-file-atomically.mjs";

export const conflictCopyPrefix = path => `${path.replaceAll("/", "-")}-`;

export async function saveConflictCopy({ conflictsDir, path, content }) {
  await mkdir(conflictsDir, { recursive: true, mode: 0o700 });
  const stamp = new Date().toISOString().replaceAll(":", "-");
  await writeFileAtomically(join(conflictsDir, `${conflictCopyPrefix(path)}${stamp}.md`), content);
}
