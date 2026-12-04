import { mkdir } from "node:fs/promises";
import { dirname, join } from "node:path";
import { writeFileAtomically } from "./write-file-atomically.mjs";

export async function writeNoteExport({ dir, path, content }) {
  const file = join(dir, `${path}.md`);
  await mkdir(dirname(file), { recursive: true, mode: 0o700 });
  await writeFileAtomically(file, content);
}
