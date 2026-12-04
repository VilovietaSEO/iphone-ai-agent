import { access, stat } from "node:fs/promises";
import { constants } from "node:fs";
import { isAbsolute, join } from "node:path";

export async function findProgram(command, searchPath = process.env.PATH ?? "") {
  const candidates = isAbsolute(command) ? [command] : searchPath.split(":").filter(Boolean).map(folder => join(folder, command));
  for (const file of candidates) {
    try {
      await access(file, constants.X_OK);
      if ((await stat(file)).isFile()) return file;
    } catch { continue; }
  }
  return null;
}
