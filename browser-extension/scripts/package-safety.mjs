import { stat } from "node:fs/promises";
import { join } from "node:path";

export async function assertFreshOutput(output) {
  for (const existing of ["unpacked", "familiar-browser-extension.zip", "build.json"]) {
    try { await stat(join(output, existing)); }
    catch (error) { if (error.code === "ENOENT") continue; throw error; }
    throw new Error("Output already contains a build artifact. Preserve the existing receipt and choose a fresh output directory.");
  }
}
