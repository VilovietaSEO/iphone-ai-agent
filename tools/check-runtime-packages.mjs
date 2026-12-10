import { readFileSync } from "node:fs";

const manifest = new URL("../package.json", import.meta.url);
const { dependencies } = JSON.parse(readFileSync(manifest, "utf8"));
for (const name of Object.keys(dependencies)) {
  try {
    await import(name);
  } catch (cause) {
    throw new Error(`Cannot load the declared runtime package ${name}.`, { cause });
  }
}
