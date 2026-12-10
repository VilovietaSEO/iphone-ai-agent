import { isDeepStrictEqual } from "node:util";
import { readExpenseSplitterData } from "../imessage/expense-splitter.mjs";

export const sharedFilesCategory = "shared_files";

const toId = fileId => fileId.replaceAll("-", "");
const fromId = id => {
  if (!/^[a-f0-9]{32}$/u.test(id)) throw new Error("Invalid shared-file cleanup target.");
  return id.replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/u, "$1-$2-$3-$4-$5");
};
const byId = (a, b) => a.id.localeCompare(b.id);

export function createSharedFileCleanup(db, { readVersion, readOnly, digest }) {
  const files = db.prepare("SELECT file_id, body, body_digest FROM shared_files ORDER BY file_id");
  const grantRows = db.prepare(`
    SELECT g.grant_id, g.created_at, g.expires_at, g.revoked_at${readVersion >= 2 ? ", m.chat_id, m.file_name" : ""}
    FROM file_grants g ${readVersion >= 2 ? "LEFT JOIN message_file_grants m ON m.grant_id = g.grant_id" : ""}
    WHERE g.file_id = ? ORDER BY g.grant_id
  `);
  const fileExists = db.prepare("SELECT 1 FROM shared_files WHERE file_id = ?");
  const grantExists = db.prepare("SELECT 1 FROM file_grants WHERE file_id = ? LIMIT 1");

  function review({ rewrite, stamp, signal }) {
    const targets = [];
    for (const row of files.iterate()) {
      signal?.throwIfAborted();
      if (digest(row.body) !== row.body_digest) throw new Error("A shared file revision could not be verified.");
      const data = readExpenseSplitterData(row.body);
      const grants = grantRows.all(row.file_id);
      const text = [data.title, ...data.people, ...data.expenses.map(expense => expense.description), ...grants.map(grant => grant.file_name)];
      if (!text.some(value => typeof value === "string" && rewrite(value) !== value)) continue;
      targets.push({ category: sharedFilesCategory, id: toId(row.file_id), action: "remove",
        version: stamp(["private shared file", row.file_id, row.body_digest, grants]) });
      // Forget's reviewed scope carries at most 24 targets. Returning 25 makes it fail closed.
      if (targets.length === 25) break;
    }
    return targets.sort(byId);
  }

  const absent = targets => targets.every(target => {
    const fileId = fromId(target.id);
    return !fileExists.get(fileId) && !grantExists.get(fileId);
  });

  if (readOnly) return { review, absent };
  const deleteGrants = db.prepare("DELETE FROM file_grants WHERE file_id = ?");
  const deleteFile = db.prepare("DELETE FROM shared_files WHERE file_id = ?");
  return {
    review,
    absent,
    apply(options, targets) {
      db.exec("BEGIN IMMEDIATE");
      try {
        if (!isDeepStrictEqual(review(options), targets)) throw new Error("The reviewed shared files changed.");
        for (const target of targets) {
          options.signal?.throwIfAborted();
          const fileId = fromId(target.id);
          deleteGrants.run(fileId);
          if (deleteFile.run(fileId).changes !== 1) throw new Error("A reviewed shared file was not removed.");
        }
        if (!absent(targets)) throw new Error("Shared-file cleanup could not be verified.");
        db.exec("COMMIT");
      } catch (error) {
        db.exec("ROLLBACK");
        throw error;
      }
    },
  };
}
