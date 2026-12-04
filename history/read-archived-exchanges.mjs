import { open } from "node:fs/promises";

export async function readArchivedExchanges({ file, after, limit, decode }) {
  let handle;
  try { handle = await open(file, "r"); } catch (error) {
    if (error.code === "ENOENT") return [];
    throw error;
  }
  const seen = new Set();
  const rows = [];
  try {
    for await (const line of handle.readLines()) {
      if (!line) continue;
      let row;
      try { row = decode(JSON.parse(line)); } catch { continue; }
      if (!row || row.seq <= after || seen.has(row.seq)) continue;
      seen.add(row.seq);
      rows.push(row);
      if (rows.length === limit) break;
    }
  } finally {
    await handle.close();
  }
  return rows.sort((left, right) => left.seq - right.seq);
}
