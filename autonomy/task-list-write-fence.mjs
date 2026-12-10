import { workAffectsTaskList } from "../privacy/reviewed-work-cleanup.mjs";

export function createTaskListWriteFence(isHeld = () => false) {
  let generation = 0;
  let writing;

  return {
    async write(load, update) {
      if (writing) return false;
      const started = generation;
      const fresh = async () => {
        const { state } = await load();
        return started === generation && !isHeld() && !workAffectsTaskList(state.forgetPlan) ? state : undefined;
      };
      writing = Promise.resolve().then(async () => {
        const state = await fresh();
        if (!state) return false;
        return update(state, fresh);
      });
      try {
        return await writing;
      } finally {
        writing = undefined;
      }
    },
    async drain() {
      generation++;
      await writing?.catch(() => {});
    },
  };
}
