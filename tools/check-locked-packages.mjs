import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { basename, dirname, join, relative } from "node:path";

const root = process.cwd();
const modules = dirname(root);
const packaged = basename(modules) === "node_modules";
const lock = existsSync("npm-shrinkwrap.json") ? "npm-shrinkwrap.json" : "package-lock.json";
const expected = JSON.parse(readFileSync(lock, "utf8")).packages;
const metadata = new Map();
const installedPaths = new Map([["", root]]);
const lockEntries = Object.entries(expected).filter(([path]) => path).sort(([a], [b]) => a.length - b.length);

function npmMetadata(moduleDirectory) {
  if (!metadata.has(moduleDirectory)) {
    const filename = join(moduleDirectory, ".package-lock.json");
    metadata.set(moduleDirectory, existsSync(filename) ? JSON.parse(readFileSync(filename, "utf8")).packages : null);
  }
  return metadata.get(moduleDirectory);
}

for (const [path, entry] of lockEntries) {
  const moduleOffset = path.lastIndexOf("node_modules/");
  const parent = installedPaths.get(path.slice(0, Math.max(0, moduleOffset - 1)));
  const name = path.slice(moduleOffset + "node_modules/".length);
  const expectedModules = join(parent ?? root, "node_modules");
  // npm can install release dependencies alongside the application. Follow
  // Node's lookup order inside that npm tree, including nested dependencies.
  const directories = packaged && parent
    ? createRequire(join(parent, "package.json")).resolve.paths(name)
      .filter(directory => directory === modules || directory.startsWith(modules + "/"))
    : [expectedModules];
  const directory = directories.find(directory => existsSync(join(directory, name, "package.json")) ||
    npmMetadata(directory)?.[join("node_modules", name)]);
  if (!directory && entry.optional) continue;
  const manifest = directory && join(directory, name, "package.json");
  const actual = manifest && existsSync(manifest) ? JSON.parse(readFileSync(manifest, "utf8")) : null;
  // Nested packages can be recorded in the lock metadata of the containing tree.
  const metadataDirectory = packaged && directory === modules ? modules : join(root, "node_modules");
  const metadataRoot = dirname(metadataDirectory);
  const installed = npmMetadata(metadataDirectory);
  const metadataKey = directory && relative(metadataRoot, join(directory, name));
  const locked = installed?.[metadataKey];
  if (actual?.version !== entry.version ||
      (installed && (locked?.version !== entry.version || locked?.integrity !== entry.integrity))) {
    throw new Error(`Installed dependency does not match ${lock}: ${path}`);
  }
  installedPaths.set(path, dirname(manifest));
}
