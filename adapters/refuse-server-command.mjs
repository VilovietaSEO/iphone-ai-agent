import { basename, isAbsolute } from "node:path";

const refusedPrograms = new Set(["sh", "bash", "zsh", "fish", "env", "sudo", "osascript"]);

export function refuseServerCommand(command) {
  if (refusedPrograms.has(basename(command).toLowerCase())) return "That program cannot be used as an MCP server command.";
  if (command.includes("/") && !isAbsolute(command)) return "A command with a folder in it must be an absolute path.";
  return null;
}
