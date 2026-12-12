import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { readFile, unlink, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { promisify } from "node:util";

const exec = promisify(execFile);
const sha256 = bytes => createHash("sha256").update(bytes).digest("hex");

async function swiftBridgingOverlay(path, env) {
  const tools = "/Library/Developer/CommandLineTools";
  const { stdout } = await exec("/usr/bin/xcode-select", ["-p"], { env, timeout: 5000 }).catch(() => ({}));
  if (stdout?.trim() !== tools) return [];

  const legacy = join(tools, "usr/include/swift/module.modulemap");
  const current = join(tools, "usr/include/swift/bridging.modulemap");
  const hashes = await Promise.all([legacy, current].map(async file => {
    const contents = await readFile(file).catch(() => null);
    return contents && sha256(contents);
  }));
  // This Apple tools installation ships the same SwiftBridging declaration twice.
  // Only shadow the verified legacy copy, in the compiler invocation itself.
  if (hashes[0] !== "d9da6cd205c11e66fa84a857a31b8061ab6fab31a82b805e04e1898725896699" ||
      hashes[1] !== "62a792dbef5ff93f05740f69dde4a8141789ea571c1952baae935af45ffbd520") return [];

  await writeFile(path + ".empty", "", { flag: "wx", mode: 0o600 });
  await writeFile(path, JSON.stringify({
    version: 0, roots: [{ type: "file", name: legacy, "external-contents": path + ".empty" }],
  }), { flag: "wx", mode: 0o600 });
  return ["-Xfrontend", "-vfsoverlay", "-Xfrontend", path, "-Xcc", "-ivfsoverlay", "-Xcc", path];
}

export async function compileMacSwiftHelper(source, output) {
  const overlay = output + ".json";
  const env = { HOME: homedir(), PATH: "/usr/bin:/bin" };
  try {
    const options = await swiftBridgingOverlay(overlay, env);
    await exec("/usr/bin/xcrun", ["swiftc", "-O", "-parse-as-library", ...options, source, "-o", output], {
      cwd: dirname(output), env, timeout: 90_000, maxBuffer: 64_000,
    });
  } finally {
    await Promise.all([overlay, overlay + ".empty"].map(file => unlink(file).catch(() => {})));
  }
}
