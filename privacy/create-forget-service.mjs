import { openShareStore } from "../files/share-store.mjs";
import { sharedFilesCategory } from "../files/shared-file-cleanup.mjs";
import { isDeepStrictEqual } from "node:util";
import { createForgetCoordinator } from "./forget-plan.mjs";
import { openForgetMatcher } from "./forget-matcher.mjs";
import { reviewWorkerContext } from "./reviewed-context-cleanup.mjs";

const byTarget = (a, b) => (a.category + a.id).localeCompare(b.category + b.id);
const retained = ["backups", "logs", "outside_services", "shared_copies"];
const allTargets = reviewed => Object.values(reviewed).flat().sort(byTarget);

export function createForgetService({ dataDir, durableMemory, transcript, autonomy, now }) {
  if (!durableMemory || !transcript || !autonomy) return undefined;
  const { reviewedWorkCleanup: work, reviewedPacketCleanup: packet } = autonomy;

  function withSharedFiles(operation, { readOnly = true, ifMissing } = {}) {
    let store;
    try { store = openShareStore({ dataDir, readOnly }); }
    catch (error) { if (readOnly && error.code === "ENOENT") return ifMissing; throw error; }
    try { return operation(store.cleanup); } finally { store.close(); }
  }

  async function review(state, rewrite, stamp, signal) {
    signal?.throwIfAborted();
    const options = { state, rewrite, stamp, signal };
    const context = reviewWorkerContext(state, rewrite, stamp).map(patch => patch.target);
    const memory = durableMemory.store.reviewMatchingFacts(rewrite, stamp);
    const sharedFiles = withSharedFiles(cleanup => cleanup.review(options), { ifMissing: [] });
    const [workTargets, packetTargets, archive] = await Promise.all([
      work.reviewMatching(options), packet.review(options), transcript.reviewCleanup(options),
    ]);
    return { work: workTargets, packet: packetTargets, context, memory, archive, sharedFiles };
  }

  function sourceLinkedSelector(matcher, base) {
    const linked = durableMemory.store.reviewedParaphrases(matcher.rewriter(base));
    return linked.length ? [...base, ...matcher.selectorFor(linked)] : base;
  }

  async function prepare(state, selector, signal) {
    const matcher = await openForgetMatcher(dataDir);
    const { stamp, rewriter } = matcher;
    if (!isDeepStrictEqual(sourceLinkedSelector(matcher, selector.slice(0, 1)), selector)) {
      throw new Error("Source-linked wording changed.");
    }
    const rewrite = rewriter(selector);
    return { stamp, rewrite, reviewed: await review(state, rewrite, stamp, signal) };
  }

  return createForgetCoordinator({
    now,
    async inspect({ subject, state, signal }) {
      const matcher = await openForgetMatcher(dataDir, { provision: true });
      const { stamp, selectorFor, rewriter } = matcher;
      const selector = sourceLinkedSelector(matcher, selectorFor([subject]));
      const reviewed = await review(state, rewriter(selector), stamp, signal);
      return { selector, scope: { complete: true, targets: allTargets(reviewed), limits: retained } };
    },
    async revalidate({ plan, state, signal }) {
      const { reviewed } = await prepare(state, plan.selector, signal);
      return { complete: true, targets: allTargets(reviewed), limits: retained };
    },
    async apply({ plan, state, commitWorkerCleanup, signal }) {
      await durableMemory.fenceReviewedSources(async () => {
        const { stamp, rewrite, reviewed } = await prepare(state, plan.selector, signal);
        if (!isDeepStrictEqual(allTargets(reviewed), plan.scope.targets)) throw new Error("The reviewed scope changed.");
        const options = { state, stamp, rewrite, signal, commitWorkerCleanup };
        if (reviewed.work.length) await work.apply({ ...options, targets: reviewed.work });
        if (reviewed.sharedFiles.length) {
          withSharedFiles(cleanup => cleanup.apply(options, reviewed.sharedFiles), { readOnly: false });
        }
        if (reviewed.context.length) await commitWorkerCleanup(latest => {
          const patches = reviewWorkerContext(latest, rewrite, stamp);
          if (!isDeepStrictEqual(patches.map(patch => patch.target), reviewed.context)) {
            throw new Error("The reviewed context changed.");
          }
          for (const patch of patches) patch.write();
        });
        if (reviewed.archive.length) await transcript.applyReviewedCleanup({ ...options, targets: reviewed.archive });
        if (reviewed.packet.length) await packet.apply({ ...options, targets: reviewed.packet });
        if (reviewed.memory.length) await durableMemory.removeReviewedFacts(reviewed.memory, stamp);
      });
    },
    async verify({ plan, state, signal }) {
      const { stamp, rewriter } = await openForgetMatcher(dataDir);
      const rewrite = rewriter(plan.selector);
      await transcript.verifyInterruptedCleanup({ stamp, signal });
      await packet.verifyInterruptedCleanup({ stamp, signal });
      if (allTargets(await review(state, rewrite, stamp, signal)).length) return { complete: false, targets: [] };
      const selectedWork = plan.scope.targets.filter(target => work.owns(target));
      const selectedSharedFiles = plan.scope.targets.filter(item => item.category === sharedFilesCategory);
      if (selectedSharedFiles.length && !withSharedFiles(cleanup => cleanup.absent(selectedSharedFiles), { ifMissing: false })) {
        return { complete: false, targets: [] };
      }
      const selectedMemory = plan.scope.targets.filter(item => item.category === "memory");
      if (selectedWork.length && !(await work.verify({ state, targets: selectedWork, stamp })).complete) {
        return { complete: false, targets: [] };
      }
      if (selectedMemory.length && !(await durableMemory.verifyReviewedFacts(selectedMemory)).complete) {
        return { complete: false, targets: [] };
      }
      return { complete: true, targets: plan.scope.targets };
    },
  });
}
