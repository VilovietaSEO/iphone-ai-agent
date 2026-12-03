import { waitVerdict } from "./goal-wait.mjs";

export const waitKind = "wait_over";

const isReadTool = (mcp, name) => (mcp.catalog ?? []).some(entry => entry.name === name && entry.kind === "read");

export async function checkGoalWait({ judge, mcp, wait }) {
  if (!judge || !isReadTool(mcp, wait.tool)) return waitVerdict.unknown;
  const latest = await Promise.resolve().then(() => mcp.call(wait.tool, wait.arguments)).catch(() => null);
  if (latest === null || latest === undefined) return waitVerdict.unknown;
  const verdict = await Promise.resolve(judge(waitKind, `What it is waiting for:\n${wait.what}\n\nThe latest result of checking:\n${JSON.stringify(latest).slice(0, 4000)}`)).catch(() => null);
  return Object.values(waitVerdict).includes(verdict) ? verdict : waitVerdict.unknown;
}
