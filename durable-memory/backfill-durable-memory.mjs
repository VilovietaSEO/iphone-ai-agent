const cursorKey = "backfilled_through";

export async function backfillDurableMemory({ readArchive, distill, store, perRun = 3, chunkTurns = 40 }) {
  let cursor = Number(store.readMeta(cursorKey) ?? 0);
  if (!Number.isSafeInteger(cursor) || cursor < 0) throw new Error("Invalid durable memory cursor.");
  let chunks = 0;
  while (chunks < perRun) {
    const exchanges = await readArchive(cursor, chunkTurns);
    if (!exchanges.length) break;
    if (exchanges.some(({ seq }, index) => !Number.isSafeInteger(seq) || seq <= (exchanges[index - 1]?.seq ?? cursor))) {
      throw new Error("Durable memory archive cursor did not move forward.");
    }
    const next = exchanges.at(-1).seq;
    const result = await distill(exchanges, undefined, { checkpoint: { key: cursorKey, expected: cursor, next } });
    if (result.failed) return { chunks, through: cursor, failed: true };
    if (!result.checkpointCommitted) store.writeMeta(cursorKey, next);
    cursor = next;
    chunks++;
    if (exchanges.length < chunkTurns) break;
  }
  return { chunks, through: cursor };
}
