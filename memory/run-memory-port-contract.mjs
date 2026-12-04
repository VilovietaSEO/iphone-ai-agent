import { createPacketStore } from "../packets/create-packet-store.mjs";
import { contextPacketSpecs, packetNames } from "../packets/packet-registry.mjs";
import { memoryStore } from "../adapters/memory-store.mjs";
import { memoryGetResultSchema, memoryNoteNotFound, memoryPutArgumentsSchema, memoryPutResultSchema, memoryTool } from "./memory-port.mjs";

const vault = "Private";
const owner = "+15551234567";
const zone = "America/Denver";

export function runMemoryPortContract({ test, assert, createPort }) {
  const get = (port, path) => port.call(memoryTool.get, { vault, path });
  const put = (port, args) => port.call(memoryTool.put, { vault, ...memoryPutArgumentsSchema.parse(args) });

  test("memory port: a note that was never written is reported as not found", async () => {
    const result = memoryGetResultSchema.parse(await get(await createPort(), "contract/missing"));
    assert.deepEqual(result, { ok: false, error: memoryNoteNotFound });
  });

  test("memory port: a note comes back with the bytes that were written and both results match their schemas", async () => {
    const port = await createPort();
    const content = "# Note\n\n- é — “quoted” 日本語\n";
    const written = memoryPutResultSchema.parse(await put(port, { path: "contract/round-trip", content }));
    assert.equal(written.ok, true);
    const read = memoryGetResultSchema.parse(await get(port, "contract/round-trip"));
    assert.equal(read.ok, true);
    assert.equal(read.note.content, content);
    assert.equal(read.note.revision, written.note.revision);
  });

  test("memory port: the revision goes up by one with every write", async () => {
    const port = await createPort();
    const revisions = [];
    for (const content of ["one", "two", "three"]) {
      const written = await put(port, { path: "contract/revisions", content });
      revisions.push(memoryPutResultSchema.parse(written).note.revision);
    }
    assert.deepEqual(revisions, [revisions[0], revisions[0] + 1, revisions[0] + 2]);
    assert.equal(revisions[0], 1);
  });

  test("memory port: a write based on an old revision is a conflict and changes nothing", async () => {
    const port = await createPort();
    const first = await put(port, { path: "contract/conflict", content: "first" });
    await put(port, { path: "contract/conflict", content: "second", baseRevision: first.note.revision });
    const stale = memoryPutResultSchema.parse(await put(port, { path: "contract/conflict", content: "third", baseRevision: first.note.revision }));
    assert.deepEqual(stale, { ok: false, conflict: true });
    const read = await get(port, "contract/conflict");
    assert.equal(read.note.content, "second");
    assert.equal(read.note.revision, first.note.revision + 1);
  });

  test("memory port: returned paths end in .md", async () => {
    const port = await createPort();
    const written = await put(port, { path: "contract/suffix", content: "text" });
    assert.match(written.note.path, /\.md$/);
    assert.match((await get(port, "contract/suffix")).note.path, /\.md$/);
  });

  test("memory port: the packet store loads, writes, snapshots and reads a snapshot back", async () => {
    const store = createPacketStore(await createPort(), { vault });
    const loaded = await store.loadAll();
    assert.deepEqual(Object.keys(loaded).sort(), [...packetNames].sort());
    assert.equal(loaded.soul.content, contextPacketSpecs.soul.template);
    assert.equal(loaded.soul.revision, 0);
    const written = await store.write("agents", "# AGENTS\n\n- Check twice.\n", 0);
    assert.equal(written.revision, 1);
    assert.deepEqual(await store.read("agents"), written);
    await store.snapshot(0, { agents: written.content }, 1_000);
    assert.deepEqual(await store.readSnapshot(0), { at: 1_000, notes: { agents: written.content } });
  });

  test("memory port: the worker state is provisioned, saved and loaded", async () => {
    const store = memoryStore(await createPort(), { vault, path: "contract/worker-state", owner, zone });
    const created = await store.provision(5);
    assert.equal(created.outcome, "created");
    assert.equal(created.state.cursor, 5);
    const saved = await store.save({ ...created.state, cursor: 6 }, created.revision);
    assert.equal(saved.revision, created.revision + 1);
    const loaded = await store.load();
    assert.equal(loaded.state.cursor, 6);
    assert.equal(loaded.revision, saved.revision);
    assert.equal((await store.provision(9)).outcome, "existing");
  });
}
