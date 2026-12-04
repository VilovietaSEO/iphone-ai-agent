#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const { version } = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));

const help = `iPhone AI Agent ${version}

Usage: iphone-ai-agent <command>

  install   Set up this Mac: checks it, asks for your keys, and installs the background service
  start     Run the assistant in this terminal
  version   Print the version

Guide: https://github.com/VilovietaSEO/iphone-ai-agent/blob/main/docs/getting-started.md
`;

const commands = {
  install: () => spawnSync("bash", [join(root, "install.sh")], { stdio: "inherit" }).status ?? 1,
  start: () => spawnSync(process.execPath, [join(root, "main.mjs")], { stdio: "inherit" }).status ?? 1,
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
