import { goalSchema } from "../autonomy/goals/goal.mjs";

export function createWorkerGoals(database) {
  const select = database.prepare("SELECT goal_id, payload FROM worker_goals WHERE state_path = ? ORDER BY position");
  const upsert = database.prepare(`
    INSERT INTO worker_goals (state_path, goal_id, position, payload) VALUES (?, ?, ?, ?)
    ON CONFLICT (state_path, goal_id) DO UPDATE SET position = excluded.position, payload = excluded.payload
    WHERE worker_goals.position <> excluded.position OR worker_goals.payload <> excluded.payload
  `);
  const remove = database.prepare("DELETE FROM worker_goals WHERE state_path = ? AND goal_id = ?");
  return {
    read(path) {
      return select.all(path).map(({ goal_id, payload }) => {
        const goal = goalSchema.parse(JSON.parse(payload));
        if (goal.id !== goal_id) throw new Error("Stored goal ID does not match its row.");
        return goal;
      });
    },
    replace(path, goals) {
      const removed = new Set(select.all(path).map(row => row.goal_id));
      const seen = new Set();
      for (const [position, goal] of goals.entries()) {
        if (seen.has(goal.id)) throw new Error("Duplicate goal ID.");
        seen.add(goal.id);
        removed.delete(goal.id);
        upsert.run(path, goal.id, position, JSON.stringify(goal));
      }
      for (const id of removed) remove.run(path, id);
    },
  };
}
