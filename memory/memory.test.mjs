import assert from "node:assert/strict";
import test from "node:test";
import { runMemoryPortContract } from "./run-memory-port-contract.mjs";

function createReferencePort({ honorsBaseRevision = true } = {}) {
  const notes = new Map();
  return {
    async call(name, args) {
      const found = notes.get(args.path);
      if (name === "memory_get") return found ? { ok: true, note: { path: `${args.path}.md`, ...found } } : { ok: false, error: "note not found" };
      if (name !== "memory_put") throw new Error(`unexpected tool ${name}`);
      if (honorsBaseRevision && found && args.baseRevision !== undefined && args.baseRevision !== found.revision) return { ok: false, conflict: true };
      const revision = (found?.revision ?? 0) + 1;
      notes.set(args.path, { content: args.content, revision });
      return { ok: true, note: { path: `${args.path}.md`, revision } };
    },
  };
}

runMemoryPortContract({ test, assert, createPort: createReferencePort });

const collectContract = createPort => {
  const collected = [];
  runMemoryPortContract({ test: (name, run) => collected.push({ name, run }), assert, createPort });
  return collected;
};

test("the contract runner registers exactly seven tests", () => {
  assert.equal(collectContract(createReferencePort).length, 7);
});

test("a port that ignores baseRevision fails the stale-revision test and only that one", async () => {
  const failed = [];
  for (const { name, run } of collectContract(() => createReferencePort({ honorsBaseRevision: false }))) {
    await run().catch(() => failed.push(name));
  }
  assert.equal(failed.length, 1);
  assert.match(failed[0], /old revision is a conflict/);
});
