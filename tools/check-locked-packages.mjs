import { existsSync, readFileSync } from "node:fs";

const lock = existsSync("npm-shrinkwrap.json") ? "npm-shrinkwrap.json" : "package-lock.json";
const expected = JSON.parse(readFileSync(lock, "utf8")).packages;
const installed = JSON.parse(readFileSync("node_modules/.package-lock.json", "utf8")).packages;
for (const [path, entry] of Object.entries(expected)) {
  if (!path) continue;
  const actual = installed[path];
  if (!actual && entry.optional) continue;
  if (!actual || actual.version !== entry.version || actual.integrity !== entry.integrity) {
    throw new Error(`Installed dependency does not match ${lock}: ${path}`);
  }
}
