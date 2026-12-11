import { createHash, createPublicKey } from "node:crypto";
import { cp, mkdir, mkdtemp, readFile, readdir, rename, rm, writeFile } from "node:fs/promises";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";
import { assertFreshOutput } from "./package-safety.mjs";

const source = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
function argument(name) { const index = args.indexOf(name); return index < 0 ? null : args[index + 1]; }
const publicKeyPath = argument("--public-key");
const output = argument("--output");
if (!publicKeyPath || !output || !isAbsolute(output)) throw new Error("Usage: node scripts/build.mjs --public-key PUBLIC_DER_BASE64_FILE --output ABSOLUTE_OUTPUT_DIRECTORY");
const key = (await readFile(publicKeyPath, "utf8")).trim();
if (!/^[A-Za-z0-9+/]+={0,2}$/.test(key)) throw new Error("Public key must be base64-encoded DER SubjectPublicKeyInfo; no private key is accepted.");
const keyBytes = Buffer.from(key, "base64");
const parsed = createPublicKey({ key: keyBytes, format: "der", type: "spki" });
if (parsed.asymmetricKeyType !== "rsa") throw new Error("Chrome identity must use the installation-pinned RSA public key.");
const digest = createHash("sha256").update(keyBytes).digest("hex");
const extensionId = digest.slice(0, 32).split("").map((digit) => String.fromCharCode(97 + parseInt(digit, 16))).join("");
await mkdir(output, { recursive: true });
await assertFreshOutput(output);
const stage = await mkdtemp(join(output, ".build-"));
const files = ["service-worker.js", "enroll.html", "enrollment.js", "enrollment.css", "src", "assets"];
try {
  for (const path of files) await cp(join(source, path), join(stage, path), { recursive: true, dereference: false });
  const manifest = JSON.parse(await readFile(join(source, "manifest.json"), "utf8"));
  manifest.key = key;
  await writeFile(join(stage, "manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`);
  const hashes = {};
  async function inventory(directory, prefix = "") {
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      const path = join(directory, entry.name), relative = prefix + entry.name;
      if (entry.isSymbolicLink()) throw new Error("Extension sources cannot include symlinks.");
      if (entry.isDirectory()) await inventory(path, `${relative}/`);
      else hashes[relative] = createHash("sha256").update(await readFile(path)).digest("hex");
    }
  }
  await inventory(stage);
  const archive = join(output, "familiar-browser-extension.zip");
  execFileSync("/usr/bin/zip", ["-q", "-r", "-X", archive, "."], { cwd: stage, stdio: "pipe" });
  await rename(stage, join(output, "unpacked"));
  const receipt = {
    schema: "familiar-browser-extension-build.v1", built_at: new Date().toISOString(),
    state: "source_package_only", source, extension_id: extensionId, public_key_sha256: digest,
    unpacked: join(output, "unpacked"), archive, archive_sha256: createHash("sha256").update(await readFile(archive)).digest("hex"),
    layer1: "implementation_requires_actual_chrome_profile_binding_qualification",
    layer2: "enabled_for_controlled_local_qualification_only", customer_distribution: "not_published", files: hashes,
  };
  await writeFile(join(output, "build.json"), `${JSON.stringify(receipt, null, 2)}\n`);
  process.stdout.write(`${JSON.stringify({ extension_id: extensionId, unpacked: receipt.unpacked, archive, receipt: join(output, "build.json") })}\n`);
} catch (error) { await rm(stage, { recursive: true, force: true }); throw error; }
