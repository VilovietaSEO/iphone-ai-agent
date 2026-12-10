import { z } from "zod";
import { memoryNoteNotFound, memoryTool } from "./memory-port.mjs";
import { validateMemoryPath } from "./validate-memory-path.mjs";

const largestNoteBytes = 200_000;

const memoryRowSchema = z.strictObject({
  path: z.string(),
  content: z.string(),
  revision: z.number().int().positive(),
  updated_at: z.number().int(),
});

const toolNames = new Set(Object.values(memoryTool));
const keyOf = path => path.replace(/\.md$/, "");

export function createSqliteMemory({ database, now = Date.now, log = () => {}, afterWrite = () => {} }) {
  const select = database.prepare("select path, content, revision, updated_at from notes where path = ?");
  const upsert = database.prepare(
    "insert into notes(path, content, revision, updated_at) values (?, ?, ?, ?) " +
    "on conflict(path) do update set content = excluded.content, revision = excluded.revision, updated_at = excluded.updated_at");

  function get(args) {
    const checked = validateMemoryPath(args?.path);
    if (!checked.ok) return { ok: false, error: checked.error };
    const key = keyOf(args.path);
    const row = select.get(key);
    if (row === undefined) return { ok: false, error: memoryNoteNotFound };
    const parsed = memoryRowSchema.safeParse({ ...row });
    if (!parsed.success) return { ok: false, error: "memory row unreadable" };
    return { ok: true, note: { path: `${key}.md`, content: parsed.data.content, revision: parsed.data.revision } };
  }

  function put(args, writeRelated) {
    const checked = validateMemoryPath(args?.path);
    if (!checked.ok) return { ok: false, error: checked.error };
    if (typeof args.content !== "string") return { ok: false, error: "content must be text" };
    if (Buffer.byteLength(args.content) > largestNoteBytes) return { ok: false, error: "note too large" };
    const key = keyOf(args.path);
    database.exec("BEGIN IMMEDIATE");
    let revision;
    try {
      const current = select.get(key)?.revision ?? 0;
      if (Number.isFinite(args.baseRevision) && args.baseRevision !== current) {
        database.exec("ROLLBACK");
        return { ok: false, conflict: true };
      }
      revision = current + 1;
      upsert.run(key, args.content, revision, now());
      writeRelated?.(key);
      database.exec("COMMIT");
    } catch (error) {
      if (database.isTransaction) database.exec("ROLLBACK");
      throw error;
    }
    log(`Memory note saved: ${key}`);
    const failed = () => log(`Memory note written but its after-write step failed: ${key}`);
    try {
      Promise.resolve(afterWrite({ path: key, content: args.content, revision })).catch(failed);
    } catch {
      failed();
    }
    return { ok: true, note: { path: `${key}.md`, revision } };
  }

  const call = async (name, args) => {
    if (!toolNames.has(name)) throw new Error("MCP tool unavailable.");
    return name === memoryTool.get ? get(args) : put(args);
  };

  return {
    call, callWhole: call, has: name => toolNames.has(name),
    workerState(path, goals) {
      const address = { path };
      return {
        get() {
          database.exec("BEGIN");
          try {
            const result = get(address);
            return result.ok ? { ...result, goals: goals.read(keyOf(path)) } : result;
          } finally {
            database.exec("ROLLBACK");
          }
        },
        put({ content, baseRevision, goals: records }) {
          return put({ ...address, content, baseRevision }, key => goals.replace(key, records));
        },
      };
    },
  };
}
