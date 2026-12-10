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

  install [--dependencies-only]  Install prerequisites, then configure the assistant unless only dependencies were requested
  setup-claude-chat  Install and verify the Claude chat bridge on this computer
  start     Run the assistant in this terminal
  files     Share, revoke, or export a private expense file
  credentials  Manage saved credentials in a private terminal
  version   Print the version

Guide: https://github.com/VilovietaSEO/iphone-ai-agent/blob/main/docs/getting-started.md
`;

const commands = {
  install: () => spawnSync("bash", [join(root, "install.sh"), ...process.argv.slice(3)], { stdio: "inherit" }).status ?? 1,
  "setup-claude-chat": () => spawnSync(process.execPath, [join(root, "tools", "setup-claude-chat.mjs")], { stdio: "inherit" }).status ?? 1,
  start: () => {
    if (!existsSync(settings)) {
      console.error("No settings found. Run iphone-ai-agent install first.");
      return 1;
    }
    return spawnSync("/bin/bash", ["-c", `
      . "$1/tools/prepare-launch.sh"
      prepare_launch "$1" "$2" || exit 1
      exec node --env-file="$2" "$1/main.mjs" run
    `, "iphone-ai-agent start", root, settings], { stdio: "inherit" }).status ?? 1;
  },
  files: () => spawnSync(process.execPath, [...(existsSync(settings) ? [`--env-file=${settings}`] : []), join(root, "tools", "private-files.mjs"),
    ...process.argv.slice(3)], { stdio: "inherit" }).status ?? 1,
  credentials: () => spawnSync("/usr/bin/python3", [join(root, "bin", "owner-credentials.py"), ...process.argv.slice(3)], { stdio: "inherit" }).status ?? 1,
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
