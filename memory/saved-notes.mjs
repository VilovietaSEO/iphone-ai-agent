import { memoryTool } from "./memory-port.mjs";

export const restoreFailedMessage = "Your saved notes could not be restored from the vault. Check MCP Scraper and try again, or set EA_MEMORY=local to start fresh on this Mac.";

export async function hasSavedNotes(memory, paths) {
  const results = await Promise.all(paths.map(path => memory.call(memoryTool.get, { path })));
  return results.some(result => result.ok === true);
}
