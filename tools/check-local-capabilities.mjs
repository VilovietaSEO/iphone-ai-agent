import { readFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { parseEnv } from "node:util";
import { createLocalRuntime } from "../harness/local-runtime.mjs";
import { verifyDesktopSetup, verifyMessageEffectSetup } from "../main.mjs";

const settings = await readFile(process.argv[2], "utf8").catch(error => {
  if (error.code !== "ENOENT") throw error;
  return "";
});
const env = { ...process.env, ...parseEnv(settings) };
const runtime = createLocalRuntime();
const checks = [
  ["Node 24 local sandbox", async () => {
    const result = await runtime.run({ language: "javascript", runId: randomUUID(), source: 'finish("ready");' });
    if (result !== "ready") throw new Error("Local Node probe returned an unexpected result");
  }, "Use a supported Homebrew or official Node 24 on this Mac."],
  ["Apple Python 3 local sandbox", async () => {
    const result = await runtime.run({ language: "python", runId: randomUUID(), source: 'finish("ready")' });
    if (result !== "ready") throw new Error("Local Python probe returned an unexpected result");
  }, "Install or update Apple's Command Line Tools or Xcode so Apple's Python framework can run."],
  ["Desktop helper", () => verifyDesktopSetup(env),
    "Install a compatible Apple Swift compiler and macOS SDK, or select a verified prebuilt helper with EA_CODE_HELPER."],
];

let failed = false;
for (const [name, check, repair] of checks) {
  try {
    await check();
    console.log(name + " is ready.");
  } catch {
    failed = true;
    console.error(name + " is unavailable. " + repair);
  }
}
if (failed && env.EA_CODE_HARNESS === "1") process.exitCode = 1;
if (failed && !process.exitCode) console.error("Messaging setup can continue. Repair these dependencies before enabling the local code harness.");

if (env.EA_MESSAGE_EFFECTS === "1" || env.EA_MESSAGE_EFFECT_HELPER?.trim()) {
  try {
    await verifyMessageEffectSetup(env);
    console.log("Native Messages effect helper is ready.");
  } catch {
    console.error("Native Messages effects are unavailable. Repair Apple's Swift tools or configure a verified helper.");
    process.exitCode = 1;
  }
}
