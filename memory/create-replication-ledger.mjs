import { z } from "zod";

const outboxRowSchema = z.strictObject({
  path: z.string(),
  queued_revision: z.number().int().positive(),
  queued_at: z.number().int(),
  attempts: z.number().int().nonnegative(),
});

const replicaRowSchema = z.strictObject({ replica_revision: z.number().int().nonnegative() });
const pathRowSchema = z.strictObject({ path: z.string() });

export function createReplicationLedger({ database, now = Date.now }) {
  const enqueueRow = database.prepare(
    "insert into outbox(path, queued_revision, queued_at, attempts) values (?, ?, ?, 0) " +
    "on conflict(path) do update set queued_revision = excluded.queued_revision, queued_at = excluded.queued_at, attempts = 0 " +
    "where excluded.queued_revision >= outbox.queued_revision");
  const pendingRows = database.prepare("select path, queued_revision, queued_at, attempts from outbox order by queued_at, path");
  const queuedRow = database.prepare("select queued_revision from outbox where path = ?");
  const removeRow = database.prepare("delete from outbox where path = ? and queued_revision = ?");
  const recordRow = database.prepare(
    "insert into replica_state(path, replica_revision) values (?, ?) " +
    "on conflict(path) do update set replica_revision = excluded.replica_revision");
  const replicaRow = database.prepare("select replica_revision from replica_state where path = ?");
  const attemptRow = database.prepare("update outbox set attempts = attempts + 1 where path = ? and queued_revision = ?");
  const knownRows = database.prepare("select path from replica_state union select path from outbox order by path");

  const recordReplicaRevision = (path, revision) => { recordRow.run(path, revision); };

  return {
    enqueue(path, revision) {
      enqueueRow.run(path, revision, now());
    },
    pending() {
      return pendingRows.all().map(row => {
        const parsed = outboxRowSchema.parse({ ...row });
        return { path: parsed.path, queuedRevision: parsed.queued_revision, queuedAt: parsed.queued_at, attempts: parsed.attempts };
      });
    },
    acknowledge(path, queuedRevision, replicaRevision) {
      recordReplicaRevision(path, replicaRevision);
      removeRow.run(path, queuedRevision);
    },
    recordReplicaRevision,
    replicaRevisionOf(path) {
      const row = replicaRow.get(path);
      return row === undefined ? undefined : replicaRowSchema.parse({ ...row }).replica_revision;
    },
    queuedRevisionOf(path) {
      return queuedRow.get(path)?.queued_revision;
    },
    noteAttempt(path, revision) {
      return attemptRow.run(path, revision).changes === 1;
    },
    knownPaths() {
      return knownRows.all().map(row => pathRowSchema.parse({ ...row }).path);
    },
  };
}
