export const replicaAction = Object.freeze({ push: "push", pull: "pull", localWins: "localWins", nothing: "nothing" });

export function decideReplicaAction({ localExists, pending, replicaRevision, recordedReplicaRevision }) {
  if (replicaRevision === undefined) return localExists ? replicaAction.push : replicaAction.nothing;
  if (!localExists) return replicaAction.pull;
  const unchanged = replicaRevision === recordedReplicaRevision;
  if (pending) return unchanged ? replicaAction.push : replicaAction.localWins;
  return unchanged ? replicaAction.nothing : replicaAction.pull;
}
