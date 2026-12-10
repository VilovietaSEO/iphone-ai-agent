import { existsSync, readFileSync } from "node:fs";

const lock = existsSync("npm-shrinkwrap.json") ? "npm-shrinkwrap.json" : "package-lock.json";
const expected = JSON.parse(readFileSync(lock, "utf8")).packages;
// A package installed as a dependency can have the complete tree but no
// npm metadata at this level. Verify its actual package manifests either way.
const metadataPath = "node_modules/.package-lock.json";
const installed = existsSync(metadataPath) ? JSON.parse(readFileSync(metadataPath, "utf8")).packages : null;
for (const [path, entry] of Object.entries(expected)) {
  if (!path) continue;
  const manifest = `${path}/package.json`;
  if (entry.optional && !existsSync(manifest) && !installed?.[path]) continue;
  const actual = existsSync(manifest) ? JSON.parse(readFileSync(manifest, "utf8")) : null;
  const locked = installed?.[path];
  if (actual?.version !== entry.version ||
      (installed && (locked?.version !== entry.version || locked?.integrity !== entry.integrity))) {
    throw new Error(`Installed dependency does not match ${lock}: ${path}`);
  }
}
