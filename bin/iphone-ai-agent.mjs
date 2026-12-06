#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const { version } = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
const settings = join(process.env.AA_CONFIG_DIR || join(homedir(), ".config", "aa-personal-assistant"), "env");

const help = `iPhone AI Agent ${version}

Usage: iphone-ai-agent <command>

  install   Set up this Mac: checks it, asks for your keys, and installs the background service
  start     Run the assistant in this terminal
  web-pair  Generate a one-time setup code for the web app
  web-revoke  Sign out every web session
  web-recover --keep-history|--archive-history  Re-pair the web owner
  web-push-keys  Generate keys for optional reminder notifications
  version   Print the version

Guide: https://github.com/VilovietaSEO/iphone-ai-agent/blob/main/docs/getting-started.md
`;

function runConfigured(mode, args = []) {
  if (!existsSync(settings)) {
    console.error("No settings found. Run iphone-ai-agent install first.");
    return 1;
  }
  return spawnSync(process.execPath, [`--env-file=${settings}`, join(root, "main.mjs"), mode, ...args], { stdio: "inherit" }).status ?? 1;
}

const commands = {
  install: () => spawnSync("bash", [join(root, "install.sh")], { stdio: "inherit" }).status ?? 1,
  start: () => runConfigured("run"),
  "web-pair": () => runConfigured("web-pair"),
  "web-revoke": () => runConfigured("web-revoke"),
  "web-recover": () => runConfigured("web-recover", process.argv.slice(3)),
  "web-push-keys": () => spawnSync(process.execPath, [join(root, "main.mjs"), "web-push-keys"], { stdio: "inherit" }).status ?? 1,
  version: () => (console.log(version), 0),
};

const command = process.argv[2];
if (!command || command === "help" || command === "--help" || command === "-h") {
  process.stdout.write(help);
  process.exit(0);
}
if (command === "--version" || command === "-v") process.exit(commands.version());
if (!commands[command]) {
  process.stderr.write(`Unknown command: ${command}\n\n${help}`);
  process.exit(2);
}
process.exit(commands[command]());
