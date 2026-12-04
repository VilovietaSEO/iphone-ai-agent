import { durableFactSchema } from "./durable-memory-schema.mjs";
import { durableTextIsSafe } from "./check-durable-text.mjs";
import { normalizeFact } from "./normalize-fact.mjs";

const projection = "f.id, f.fact, f.kind, f.status, f.source, f.quote, f.first_turn as firstTurn, f.last_turn as lastTurn, f.observed_at as observedAt, f.supersedes";
const resultFields = ({ id, fact, kind, status, observedAt, firstTurn, lastTurn }) => ({ id, fact, kind, status, observedAt, firstTurn, lastTurn });
const inputSchema = durableFactSchema.omit({ id: true });
const compareAge = (a, b) => a.observedAt - b.observedAt || (a.lastTurn ?? 0) - (b.lastTurn ?? 0);
const recentReceiptLimit = 80;
const termsOf = query => [...new Set(normalizeFact(query).match(/[\p{L}\p{N}\p{M}]+/gu) ?? [])].slice(0, 32);

export function createDurableStore({ database, now = Date.now, log = () => {} }) {
  const sql = text => database.prepare(text);
  const insert = sql(`insert into durable_facts(fact, fact_key, kind, status, source, quote, first_turn, last_turn, observed_at, supersedes)
    values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
  const duplicate = sql("select id from durable_facts where fact_key = ? and status = 'current'");
  const select = sql(`select ${projection} from durable_facts f where f.id = ?`);
  const historical = sql(`with recursive lineage(id, observed_at, last_turn) as (
    select id, observed_at, last_turn from durable_facts where fact_key = ? and status = 'superseded'
    union
    select f.id, f.observed_at, f.last_turn from durable_facts f join lineage l on f.supersedes = l.id
  ) select id from lineage where observed_at > ? or (observed_at = ? and coalesce(last_turn, 0) >= ?) limit 1`);
  const supersedeRow = sql("update durable_facts set status = 'superseded' where id = ? and status = 'current'");
  const markDoneRow = sql("update durable_facts set status = 'done' where id = ? and status = 'current'");
  const query = sql(`select ${projection} from durable_facts_fts join durable_facts f on f.id = durable_facts_fts.rowid
    where durable_facts_fts match ? and (? or f.status <> 'superseded') and (not ? or f.status = 'current')
      and (? is null or f.kind = ?) and f.observed_at >= ? order by bm25(durable_facts_fts), f.observed_at desc, f.id desc limit ?`);
  const recalled = sql("update durable_facts set recalled = recalled + 1, last_recalled_at = ? where id = ?");
  const summary = sql("select count(*) as count, min(observed_at) as oldest from durable_facts where status = 'current'");
  const exportRows = sql("select id, fact, kind, status, observed_at as observedAt from durable_facts where id > ? order by id limit ?");
  const redactable = sql("select id, fact, quote from durable_facts");
  const deleteRow = sql("delete from durable_facts where id = ?");
  const getMeta = sql("select value from meta where key = ?");
  const putMeta = sql("insert into meta(key, value) values (?, ?) on conflict(key) do update set value = excluded.value");
  let revision = 0;

  function transact(write) {
    database.exec("BEGIN IMMEDIATE");
    try {
      const result = write();
      database.exec("COMMIT");
      return result;
    } catch (error) {
      if (database.isTransaction) database.exec("ROLLBACK");
      throw error;
    }
  }

  function parseInput(value) {
    const checked = inputSchema.parse({ status: "current", quote: null, firstTurn: null, lastTurn: null, supersedes: null, ...value });
    if (!durableTextIsSafe(checked.fact) || (checked.quote && !durableTextIsSafe(checked.quote))) {
      throw new Error("Durable memory detected a credential.");
    }
    return checked;
  }

  function insertFact(value) {
    const key = normalizeFact(value.fact);
    const same = value.status === "current" && duplicate.get(key);
    if (same) return { added: false, id: same.id };
    const row = insert.run(value.fact, key, value.kind, value.status, value.source,
      value.quote, value.firstTurn, value.lastTurn, value.observedAt, value.supersedes);
    return { added: true, id: Number(row.lastInsertRowid) };
  }

  function replaceFact(old, fact) {
    const same = duplicate.get(normalizeFact(fact.fact));
    if (same) return { added: false, id: same.id };
    if (old.observedAt > fact.observedAt) return { added: false, id: old.id };
    supersedeRow.run(old.id);
    return insertFact(fact);
  }

  function writeReceipt({ key, seq }) {
    const old = JSON.parse(getMeta.get(key)?.value ?? "[]");
    if (!Array.isArray(old) || old.some(value => !Number.isSafeInteger(value) || value <= 0)) {
      throw new Error("Invalid durable memory receipt.");
    }
    const turns = [...new Set([...old, seq])].sort((a, b) => b - a).slice(0, recentReceiptLimit);
    putMeta.run(key, JSON.stringify(turns));
  }

  function commitDistillation({ revision: expectedRevision, operations, checkpoint, receipt }) {
    const stale = { added: 0, superseded: 0, stale: true };
    if (revision !== expectedRevision) return stale;
    if (checkpoint && (
      !Number.isSafeInteger(checkpoint.expected) || checkpoint.expected < 0 ||
      !Number.isSafeInteger(checkpoint.next) || checkpoint.next <= checkpoint.expected
    )) throw new Error("Invalid durable memory checkpoint.");
    if (receipt && (!Number.isSafeInteger(receipt.seq) || receipt.seq <= 0)) {
      throw new Error("Invalid durable memory receipt turn.");
    }
    const prepared = operations.map(({ fact, priorId }) => ({
      fact: parseInput({ ...fact, status: "current", supersedes: priorId ?? null }), priorId,
    })).sort((a, b) => compareAge(b.fact, a.fact));

    const result = transact(() => {
      if (checkpoint && Number(getMeta.get(checkpoint.key)?.value ?? 0) !== checkpoint.expected) return stale;
      const predecessors = new Map();
      for (const { priorId } of prepared) {
        if (priorId == null || predecessors.has(priorId)) continue;
        const old = select.get(priorId);
        if (old?.status !== "current") return stale;
        predecessors.set(priorId, durableFactSchema.parse(old));
      }

      const counts = { added: 0, superseded: 0 };
      for (const { fact, priorId } of prepared) {
        if (historical.get(normalizeFact(fact.fact), fact.observedAt, fact.observedAt, fact.lastTurn ?? 0)) continue;
        if (priorId == null) {
          counts.added += Number(insertFact(fact).added);
          continue;
        }
        const old = predecessors.get(priorId);
        if (!old || compareAge(old, fact) > 0) continue;
        if (replaceFact(old, fact).added) {
          counts.superseded++;
          predecessors.delete(priorId);
        }
      }

      if (checkpoint) putMeta.run(checkpoint.key, String(checkpoint.next));
      if (receipt) writeReceipt(receipt);
      return counts;
    });
    if (result.added || result.superseded) revision++;
    return result;
  }

  return {
    commitDistillation,
    add(value) {
      const fact = parseInput(value);
      const result = transact(() => insertFact(fact));
      if (result.added) revision++;
      return result;
    },
    supersede(oldId, value) {
      const fact = parseInput({ ...value, supersedes: oldId, status: "current" });
      const result = transact(() => {
        const row = select.get(oldId);
        if (!row) return { added: false, id: oldId };
        const old = durableFactSchema.parse(row);
        if (old.status !== "current") return { added: false, id: oldId };
        return replaceFact(old, fact);
      });
      if (result.added) revision++;
      return result;
    },
    markDone(id) {
      if (markDoneRow.run(id).changes) revision++;
    },
    search({ query: source, kind = null, since = 0, includeSuperseded = false, limit = 8, currentOnly = false }) {
      const terms = termsOf(source);
      if (!terms.length) return [];
      return query.all(terms.map(term => `"${term}"`).join(" OR "), Number(includeSuperseded), Number(currentOnly),
        kind, kind, since, Math.max(1, Math.min(40, limit))).map(row => resultFields(durableFactSchema.parse(row)));
    },
    markRecalled(ids) {
      if (!ids.length) return;
      transact(() => {
        const at = now();
        for (const id of new Set(ids)) recalled.run(at, id);
      });
    },
    stats() {
      try { return { ...summary.get() }; } catch {
        log("Durable memory stats unavailable.");
        return undefined;
      }
    },
    exportRows: (after, limit) => exportRows.all(after, limit),
    revision: () => revision,
    forget(rewrite) {
      const ids = [];
      for (const { id, fact, quote } of redactable.iterate()) {
        if (fact !== rewrite(fact) || (quote && quote !== rewrite(quote))) ids.push(id);
      }
      if (ids.length) {
        transact(() => { for (const id of ids) deleteRow.run(id); });
        revision++;
      }
      return ids.length;
    },
    readMeta: key => getMeta.get(key)?.value,
    writeMeta: (key, value) => { putMeta.run(key, String(value)); },
  };
}
