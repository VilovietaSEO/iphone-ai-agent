import { constants } from "node:fs";
import { open, realpath } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";

export const vercelTargetSchema = z.object({
  projectId: z.string().regex(/^prj_[A-Za-z0-9]+$/).max(128),
  orgId: z.string().regex(/^[A-Za-z0-9_-]+$/).min(3).max(128),
});
export const savedVercelTargetSchema = vercelTargetSchema.extend({
  directory: z.string().regex(/^\//).max(1024),
  remoteName: z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).max(48),
}).strict();

export async function linkedVercelTarget(directory) {
  const config = join(directory, ".vercel", "project.json");
  let handle;
  try {
    if (await realpath(config) !== config) return null;
    handle = await open(config, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    const info = await handle.stat();
    if (!info.isFile() || info.size > 8192) return null;
    const bytes = Buffer.alloc(8193);
    const { bytesRead } = await handle.read(bytes, 0, bytes.length, 0);
    if (bytesRead !== info.size) return null;
    return vercelTargetSchema.safeParse(JSON.parse(bytes.toString("utf8", 0, bytesRead))).data ?? null;
  } catch {
    return null;
  } finally {
    await handle?.close().catch(() => {});
  }
}

export const sameVercelTarget = (left, right) => Boolean(left && right && left.projectId === right.projectId && left.orgId === right.orgId);

export function standingVercelDeploy(program, args) {
  if (program !== "vercel" || args[0] !== "deploy" || !args.includes("--prod") || new Set(args).size !== args.length) return false;
  return args.slice(1).every(arg => arg === "--prod" || arg === "--yes");
}
