import { createHash, randomUUID } from "node:crypto";
import { closeSync, constants, fstatSync, lstatSync, mkdirSync, openSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { credentialFree } from "../packets/check-packet-usable.mjs";
import {
  actorSchema, approvalSchema, artifactRefSchema, backendSchema, boundedJsonSchema,
  effectSchema, maximumArtifactBytes, maximumOperations, operationFrameSchema, operationOutcomeSchema,
  operationReceiptSchema, operationRefSchema, runCodeSchema, runIdSchema, runReceiptSchema,
  runResultSchema, sequenceSchema, sourceSchema,
} from "./run-contract.mjs";

const schemaVersion = 1;
const maximumArtifacts = 8;
const schema = `
CREATE TABLE harness_runs (
  run_id TEXT PRIMARY KEY,
  actor_hash TEXT NOT NULL,
  request_json TEXT NOT NULL,
  backend TEXT NOT NULL CHECK (backend IN ('local', 'remote')),
  source TEXT NOT NULL,
  source_hash TEXT NOT NULL,
  request_hash TEXT NOT NULL,
  started_at INTEGER NOT NULL CHECK (started_at >= 0)
) STRICT;
CREATE TABLE harness_run_receipts (
  run_id TEXT PRIMARY KEY REFERENCES harness_runs(run_id),
  receipt_json TEXT NOT NULL
) STRICT;
CREATE TABLE harness_operations (
  operation_id TEXT PRIMARY KEY,
  run_id TEXT NOT NULL REFERENCES harness_runs(run_id),
  sequence INTEGER NOT NULL CHECK (sequence BETWEEN 1 AND ${maximumOperations}),
  name TEXT NOT NULL,
  effect TEXT NOT NULL CHECK (effect IN ('read', 'write')),
  args_json TEXT NOT NULL,
  binding_json TEXT NOT NULL,
  args_hash TEXT NOT NULL,
  digest TEXT NOT NULL,
  UNIQUE(run_id, sequence)
) STRICT;
CREATE TABLE harness_operation_events (
  event_id INTEGER PRIMARY KEY,
  operation_id TEXT NOT NULL REFERENCES harness_operations(operation_id),
  stage TEXT NOT NULL CHECK (stage IN ('request', 'claim', 'settle')),
  receipt_json TEXT NOT NULL,
  claim_id TEXT,
  retained_result_json TEXT,
  CHECK ((stage = 'claim' AND retained_result_json IS NULL)
     OR (stage = 'settle' AND claim_id IS NULL)
     OR (stage = 'request' AND claim_id IS NULL AND retained_result_json IS NULL)),
  UNIQUE(operation_id, stage)
) STRICT;
CREATE TABLE harness_artifacts (
  artifact_id TEXT PRIMARY KEY,
  run_id TEXT NOT NULL REFERENCES harness_runs(run_id),
  digest TEXT NOT NULL,
  media_type TEXT NOT NULL,
  bytes BLOB NOT NULL CHECK (length(bytes) <= ${maximumArtifactBytes})
) STRICT;
CREATE INDEX harness_artifacts_run_idx ON harness_artifacts(run_id);
`;

function canonicalJson(value) {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (value !== null && typeof value === "object") {
    return `{${Object.keys(value).sort().map(key => `${JSON.stringify(key)}:${canonicalJson(value[key])}`).join(",")}}`;
  }
  return JSON.stringify(value);
}

const hash = value => createHash("sha256").update(value).digest("hex");

function operationDigest({ runId, sequence, name, effect, argsHash, bindingJson }) {
  return hash(canonicalJson({ runId, sequence, name, effect, argsHash, bindingHash: hash(bindingJson) }));
}

function assertOperationDigest(record) {
  if (hash(record.argsJson) !== record.argsHash || operationDigest(record) !== record.digest) {
    throw new Error("Stored harness operation failed its digest check.");
  }
}

function assertPrivate(stat, kind) {
  const typeMatches = kind === "directory" ? stat.isDirectory() : stat.isFile() && stat.nlink === 1;
  const owner = typeof process.getuid === "function" ? process.getuid() : stat.uid;
  if (!typeMatches || stat.uid !== owner || (stat.mode & 0o077)) {
    throw new Error("The harness store requires a private owner-controlled directory and database.");
  }
}

function openDatabase(dataDir) {
  const folder = join(realpathSync(dataDir), "harness-runs");
  mkdirSync(folder, { mode: 0o700, recursive: true });
  assertPrivate(lstatSync(folder), "directory");
  const file = join(folder, "runs.sqlite3");
  const handle = openSync(file, constants.O_CREAT | constants.O_RDWR | constants.O_NOFOLLOW | constants.O_NONBLOCK, 0o600);
  try { assertPrivate(fstatSync(handle), "file"); } finally { closeSync(handle); }
  for (const suffix of ["-wal", "-shm", "-journal"]) {
    const stat = lstatSync(file + suffix, { throwIfNoEntry: false });
    if (stat) assertPrivate(stat, "file");
  }
  const db = new DatabaseSync(file, { allowExtension: false });
  try {
    db.exec("PRAGMA busy_timeout = 1500; PRAGMA foreign_keys = ON; PRAGMA secure_delete = ON");
    db.exec("PRAGMA journal_mode = WAL; PRAGMA synchronous = FULL");
    write(db, () => {
      const { user_version: version } = db.prepare("PRAGMA user_version").get();
      if (version > schemaVersion) throw new Error("This harness database was created by a newer version.");
      if (version < 1) db.exec(`${schema} PRAGMA user_version = ${schemaVersion};`);
    });
    return db;
  } catch (error) {
    db.close();
    throw error;
  }
}

function write(db, fn) {
  db.exec("BEGIN IMMEDIATE");
  try {
    const result = fn();
    db.exec("COMMIT");
    return result;
  } catch (error) {
    if (db.isTransaction) db.exec("ROLLBACK");
    throw error;
  }
}

const runFields = `run_id AS runId, actor_hash AS actorHash, request_json AS requestJson,
  backend, source, source_hash AS sourceHash, request_hash AS requestHash, started_at AS startedAt`;
const operationFields = `run_id AS runId, operation_id AS operationId, sequence, name, effect,
  args_json AS argsJson, binding_json AS bindingJson, args_hash AS argsHash, digest`;
const matchReceipt = row => row && operationReceiptSchema.parse(JSON.parse(row.receiptJson));

export function createHarnessRunStore({ dataDir, now = Date.now, scrub = value => value }) {
  const db = openDatabase(dataDir);
  const statement = text => db.prepare(text);
  const insertRun = statement(`INSERT INTO harness_runs
    (run_id, actor_hash, request_json, backend, source, source_hash, request_hash, started_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)`);
  const runByActor = statement(`SELECT ${runFields} FROM harness_runs WHERE run_id = ? AND actor_hash = ?`);
  const insertRunReceipt = statement("INSERT INTO harness_run_receipts (run_id, receipt_json) VALUES (?, ?)");
  const runReceipt = statement("SELECT receipt_json AS receiptJson FROM harness_run_receipts WHERE run_id = ?");
  const operationAt = statement(`SELECT ${operationFields} FROM harness_operations WHERE run_id = ? AND sequence = ?`);
  const insertOperation = statement(`INSERT INTO harness_operations
    (operation_id, run_id, sequence, name, effect, args_json, binding_json, args_hash, digest)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`);
  const operationEvent = statement(`SELECT receipt_json AS receiptJson, claim_id AS claimId,
    retained_result_json AS retainedResultJson FROM harness_operation_events WHERE operation_id = ? AND stage = ?`);
  const insertEvent = statement(`INSERT INTO harness_operation_events
    (operation_id, stage, receipt_json, claim_id, retained_result_json) VALUES (?, ?, ?, ?, ?)`);
  const unsettledEffects = statement(`SELECT 1 FROM harness_operations o
    JOIN harness_operation_events claim ON claim.operation_id = o.operation_id AND claim.stage = 'claim'
    LEFT JOIN harness_operation_events settled ON settled.operation_id = o.operation_id AND settled.stage = 'settle'
    WHERE o.run_id = ? AND o.effect = 'write' AND claim.claim_id IS NOT NULL
      AND (settled.event_id IS NULL OR json_extract(settled.receipt_json, '$.outcome') = 'unknown')
    LIMIT 1`);
  const listEvents = statement(`SELECT e.receipt_json AS receiptJson
    FROM harness_operations o JOIN harness_operation_events e ON e.operation_id = o.operation_id
    WHERE o.run_id = ? ORDER BY e.event_id LIMIT ${3 * maximumOperations}`);
  const insertArtifact = statement(`INSERT INTO harness_artifacts
    (artifact_id, run_id, digest, media_type, bytes) VALUES (?, ?, ?, ?, ?)`);
  const artifactMetadata = statement(`SELECT artifact_id AS artifactId, digest, media_type AS mediaType, length(bytes) AS bytes
    FROM harness_artifacts WHERE run_id = ? AND artifact_id = ?`);
  const artifactBytes = statement("SELECT bytes FROM harness_artifacts WHERE run_id = ? AND artifact_id = ?");
  const countArtifacts = statement("SELECT count(*) AS count FROM harness_artifacts WHERE run_id = ?");

  function access(runId, actor) {
    const row = runByActor.get(runIdSchema.parse(runId), hash(canonicalJson(actorSchema.parse(actor))));
    if (!row) throw new Error("Harness run is unavailable for this actor.");
    return row;
  }

  function assertWritable(runId) {
    if (runReceipt.get(runId)) throw new Error("Harness run has already finished.");
  }

  function privateText(value) {
    if (!credentialFree(value) || scrub(value) !== value) throw new Error("Harness data contains a registered credential.");
    return value;
  }

  function checkPrivateJson(value) {
    const remaining = [value];
    while (remaining.length) {
      const current = remaining.pop();
      if (typeof current === "string") {
        privateText(current);
      } else if (Array.isArray(current)) {
        for (const child of current) remaining.push(child);
      } else if (current !== null && typeof current === "object") {
        for (const [key, child] of Object.entries(current)) {
          privateText(key);
          remaining.push(child);
        }
      }
    }
  }

  function privateJson(value) {
    checkPrivateJson(value);
    return privateText(canonicalJson(value));
  }

  function operation(record) {
    assertOperationDigest(record);
    const { argsJson, bindingJson, ...identity } = record;
    return { ...identity, args: JSON.parse(argsJson), binding: JSON.parse(bindingJson) };
  }

  function exactOperation(input) {
    const ref = operationRefSchema.parse(input.ref);
    const row = access(ref.runId, input.actor);
    const stored = operationAt.get(ref.runId, ref.sequence);
    if (!stored || stored.operationId !== ref.operationId || stored.digest !== ref.digest) {
      throw new Error("Harness operation identity no longer matches.");
    }
    assertOperationDigest(stored);
    return { ...stored, actorHash: row.actorHash };
  }

  function toEvent(stored, approval, outcome, resultHash = null) {
    const { runId, operationId, sequence, digest, actorHash, name, effect, argsHash } = stored;
    return operationReceiptSchema.parse({
      runId, operationId, sequence, digest, actorHash, name, effect, argsHash,
      approval, outcome, resultHash, at: now(),
    });
  }

  function checkedOperationReceipt(stored, event) {
    const receipt = matchReceipt(event);
    for (const key of ["runId", "operationId", "sequence", "digest", "actorHash", "name", "effect", "argsHash"]) {
      if (receipt[key] !== stored[key]) throw new Error("Stored harness operation receipt does not match its operation.");
    }
    return receipt;
  }

  function replay(stored) {
    const settled = operationEvent.get(stored.operationId, "settle");
    if (settled) {
      const receipt = checkedOperationReceipt(stored, settled);
      if (settled.retainedResultJson === null) return { state: receipt.outcome, receipt };
      const result = boundedJsonSchema.parse(JSON.parse(settled.retainedResultJson));
      if (receipt.outcome !== "confirmed" || hash(privateJson(result)) !== receipt.resultHash) {
        throw new Error("Retained harness result failed its receipt digest check.");
      }
      return { state: receipt.outcome, receipt, result };
    }
    const claim = operationEvent.get(stored.operationId, "claim");
    if (claim) return { state: claim.claimId ? "unknown" : "blocked", receipt: checkedOperationReceipt(stored, claim) };
    return null;
  }

  function checkedRunRequest(run) {
    if (hash(run.requestJson) !== run.requestHash || hash(run.source) !== run.sourceHash) {
      throw new Error("Stored harness run failed its digest check.");
    }
    return runCodeSchema.parse(JSON.parse(run.requestJson));
  }

  function readRunReceipt(run) {
    const row = runReceipt.get(run.runId);
    if (!row) return null;
    const receipt = runReceiptSchema.parse(JSON.parse(row.receiptJson));
    for (const key of ["runId", "actorHash", "backend", "sourceHash", "startedAt"]) {
      if (receipt[key] !== run[key]) throw new Error("Stored harness run receipt does not match its run.");
    }
    if (receipt.language !== checkedRunRequest(run).language) {
      throw new Error("Stored harness run receipt does not match its run.");
    }
    const resultHash = receipt.result === undefined ? null : hash(privateJson(receipt.result));
    if (resultHash !== receipt.resultHash) throw new Error("Stored harness run receipt result failed its digest check.");
    return receipt;
  }

  return {
    createRun({ actor, request, backend, source }) {
      const actorHash = hash(canonicalJson(actorSchema.parse(actor)));
      const checked = runCodeSchema.parse(request);
      const selected = backendSchema.parse(backend);
      if (checked.backend !== "auto" && checked.backend !== selected) throw new Error("Harness backend does not match the request.");
      const code = privateText(sourceSchema.parse(source ?? (typeof checked.code === "string" ? checked.code : undefined)));
      if (typeof checked.code === "string" && checked.code !== code) throw new Error("Harness source does not match the request.");
      const requestJson = privateJson(checked);
      const record = {
        runId: randomUUID(), actorHash, request: checked, backend: selected, source: code,
        sourceHash: hash(code), requestHash: hash(requestJson), startedAt: now(),
      };
      insertRun.run(record.runId, actorHash, requestJson, selected, code, record.sourceHash, record.requestHash, record.startedAt);
      return record;
    },

    readRun({ runId, actor }) {
      const { requestJson, ...stored } = access(runId, actor);
      return { ...stored, request: checkedRunRequest({ requestJson, ...stored }) };
    },

    recordOperation({ runId, actor, frame, effect, binding = null }) {
      const { sequence, name, args } = operationFrameSchema.parse(frame);
      const effectType = effectSchema.parse(effect);
      const bindingJson = privateJson(boundedJsonSchema.parse(binding));
      const argsJson = privateJson(args);
      const argsHash = hash(argsJson);
      const digest = operationDigest({ runId, sequence, name, effect: effectType, argsHash, bindingJson });
      return write(db, () => {
        const { actorHash } = access(runId, actor);
        const present = operationAt.get(runId, sequence);
        if (present) {
          if (present.digest !== digest) throw new Error("Harness operation sequence was reused with different inputs.");
          return operation(present);
        }
        assertWritable(runId);
        if (sequence > 1 && !operationAt.get(runId, sequence - 1)) throw new Error("Harness operation sequence is out of order.");
        const operationId = randomUUID();
        insertOperation.run(operationId, runId, sequence, name, effectType, argsJson, bindingJson, argsHash, digest);
        const recorded = { operationId, runId, sequence, name, effect: effectType, argsJson, bindingJson, argsHash, digest };
        const pending = toEvent({ ...recorded, actorHash }, "pending", "pending");
        insertEvent.run(operationId, "request", canonicalJson(pending), null, null);
        return operation(recorded);
      });
    },

    readOperation({ runId, actor, sequence }) {
      access(runId, actor);
      const record = operationAt.get(runId, sequenceSchema.parse(sequence));
      return record ? operation(record) : null;
    },

    claimOperation({ actor, ref, approval }) {
      const decision = approvalSchema.parse(approval);
      return write(db, () => {
        const stored = exactOperation({ actor, ref });
        const previous = replay(stored);
        if (previous) return previous;
        assertWritable(ref.runId);
        const outcome = decision === "denied" ? "blocked" : "claimed";
        const claimId = outcome === "claimed" ? randomUUID() : null;
        const receipt = toEvent(stored, decision, outcome);
        insertEvent.run(ref.operationId, "claim", canonicalJson(receipt), claimId, null);
        return { state: outcome, ...(claimId ? { claimId } : {}), receipt };
      });
    },

    settleOperation({ actor, ref, claimId, outcome, result, retainResult = false }) {
      const accepted = operationOutcomeSchema.parse(outcome);
      const id = runIdSchema.parse(claimId);
      if (typeof retainResult !== "boolean") throw new Error("Harness result retention must be selected explicitly.");
      if (retainResult && (accepted !== "confirmed" || result === undefined)) {
        throw new Error("Only a confirmed harness result can be retained.");
      }
      const checked = result === undefined ? undefined : boundedJsonSchema.parse(result);
      const resultJson = checked === undefined ? null : retainResult ? privateJson(checked) : canonicalJson(checked);
      const resultHash = resultJson === null ? null : hash(resultJson);
      const retained = retainResult ? resultJson : null;
      return write(db, () => {
        const stored = exactOperation({ actor, ref });
        const claim = operationEvent.get(ref.operationId, "claim");
        if (claim?.claimId !== id) throw new Error("Harness operation has no matching dispatch claim.");
        const alreadySettled = operationEvent.get(ref.operationId, "settle");
        if (alreadySettled) {
          const existing = checkedOperationReceipt(stored, alreadySettled);
          if (existing.outcome !== accepted || existing.resultHash !== resultHash
            || alreadySettled.retainedResultJson !== retained) throw new Error("Harness operation has a different terminal receipt.");
          return existing;
        }
        const receipt = toEvent(stored, checkedOperationReceipt(stored, claim).approval, accepted, resultHash);
        insertEvent.run(ref.operationId, "settle", canonicalJson(receipt), null, retained);
        return receipt;
      });
    },

    readAudit({ runId, actor }) {
      access(runId, actor);
      return listEvents.all(runId).map(matchReceipt);
    },

    writeArtifact({ actor, runId, mediaType, bytes }) {
      if (!(bytes instanceof Uint8Array) || bytes.byteLength > maximumArtifactBytes) {
        throw new Error("Harness artifact exceeds the byte limit or is not binary data.");
      }
      const payload = Buffer.from(bytes);
      if (mediaType === "text/plain") privateText(payload.toString("utf8"));
      if (mediaType === "application/json") {
        let decoded;
        try {
          decoded = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(payload);
          JSON.parse(decoded);
        } catch {
          throw new Error("Harness JSON artifact is not valid UTF-8 JSON.");
        }
        privateText(decoded);
        // Syntax was validated. Visit the original tokens so overwritten object members are checked too.
        let start = decoded.indexOf('"');
        while (start !== -1) {
          let end = start + 1;
          for (; decoded[end] !== '"'; end++) {
            if (decoded[end] === "\\") end++;
          }
          privateText(JSON.parse(decoded.slice(start, end + 1)));
          start = decoded.indexOf('"', end + 1);
        }
      }
      const ref = artifactRefSchema.parse({
        artifactId: randomUUID(), digest: hash(payload), mediaType, bytes: payload.byteLength,
      });
      return write(db, () => {
        access(runId, actor);
        assertWritable(runId);
        if (countArtifacts.get(runId).count >= maximumArtifacts) throw new Error("Harness run has reached its artifact limit.");
        insertArtifact.run(ref.artifactId, runId, ref.digest, ref.mediaType, payload);
        return ref;
      });
    },

    readArtifact({ actor, runId, ref }) {
      access(runId, actor);
      const checked = artifactRefSchema.parse(ref);
      const metadata = artifactMetadata.get(runId, checked.artifactId);
      if (!metadata || canonicalJson(metadata) !== canonicalJson(checked)) {
        throw new Error("Harness artifact is unavailable for this run or does not match its reference.");
      }
      const bytes = Buffer.from(artifactBytes.get(runId, checked.artifactId).bytes);
      if (bytes.byteLength !== checked.bytes || hash(bytes) !== checked.digest) throw new Error("Harness artifact failed its digest check.");
      return bytes;
    },

    finishRun({ actor, runId, outcome, result }) {
      const checked = result === undefined ? undefined : runResultSchema.parse(result);
      const resultHash = checked === undefined ? null : hash(privateJson(checked));
      return write(db, () => {
        const run = access(runId, actor);
        const previous = readRunReceipt(run);
        if (previous) {
          if (previous.outcome !== outcome || previous.resultHash !== resultHash) throw new Error("Harness run has a different terminal receipt.");
          return previous;
        }
        if (outcome !== "unknown" && unsettledEffects.get(runId)) {
          throw new Error("Harness run still has an unknown effect and requires an unknown outcome.");
        }
        if (outcome === "completed" && !checked) throw new Error("A completed harness run requires a result.");
        for (const ref of checked?.artifacts ?? []) {
          const saved = artifactMetadata.get(runId, ref.artifactId);
          if (!saved || canonicalJson(saved) !== canonicalJson(ref)) throw new Error("Harness result references an unapproved artifact.");
        }
        const receipt = runReceiptSchema.parse({
          runId, actorHash: run.actorHash, backend: run.backend, language: checkedRunRequest(run).language,
          sourceHash: run.sourceHash, startedAt: run.startedAt, finishedAt: now(), outcome, resultHash,
          ...(checked === undefined ? {} : { result: checked }),
        });
        insertRunReceipt.run(runId, canonicalJson(receipt));
        return receipt;
      });
    },

    readReceipt({ actor, runId }) {
      return readRunReceipt(access(runId, actor));
    },

    close() {
      db.close();
    },
  };
}
