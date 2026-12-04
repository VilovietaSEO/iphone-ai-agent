import { memoryTool } from "./memory-port.mjs";

const toolNames = new Set(Object.values(memoryTool));

export function createVaultMemory({ mcp, vault }) {
  const call = (name, args) => mcp.call(name, { vault, ...args });
  return {
    call,
    callWhole: mcp.callWhole ? (name, args) => mcp.callWhole(name, { vault, ...args }) : call,
    has: name => toolNames.has(name) && Boolean(mcp.has?.(name)),
  };
}
