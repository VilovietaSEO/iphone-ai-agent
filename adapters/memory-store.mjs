import { boundHistory } from "../history/compaction.mjs";
import { stateSchema } from "../autonomy/schedules.mjs";

const isRecord = value => value !== null && typeof value === "object" && !Array.isArray(value);

export const ownerContextPath = "executive-text/owner-context-v1";

const validOwnerContext = content => typeof content === "string" && Buffer.byteLength(content) <= 4000;

async function readOwnerContextNote(mcp, vault) {
  const result = await mcp.call("memory_get", { vault, path: ownerContextPath });
  if (!result?.ok || result.note?.path?.replace(/\.md$/, "") !== ownerContextPath || !validOwnerContext(result.note.content)) {
    throw new Error("Owner context is missing or invalid.");
  }
  return { content: result.note.content, revision: result.note.revision };
}

export async function loadOwnerContext(mcp, vault) {
  return (await readOwnerContextNote(mcp, vault)).content.trim();
}

export async function openOwnerContext(mcp, vault) {
  let content = await loadOwnerContext(mcp, vault);
  let hidden = false;
  async function read() {
    const note = await readOwnerContextNote(mcp, vault);
    if (!Number.isSafeInteger(note.revision) || note.revision < 1) throw new Error("Owner context revision is unavailable.");
    return note;
  }

  return {
    current: () => hidden ? "" : content,
    suppress: () => { hidden = true; },
    async restoreVisibility(matches) {
      const current = (await read()).content;
      if (!matches(current)) throw new Error("Owner context changed during cleanup verification.");
      content = current.trim();
      hidden = false;
    },
    read,
    async write(replacement, revision) {
      if (!validOwnerContext(replacement) || !Number.isSafeInteger(revision) || revision < 1) {
        throw new Error("Owner context replacement is invalid.");
      }
      const latest = await read();
      if (latest.revision !== revision) throw new Error("Owner context changed after review.");
      // Stop supplying the previous text before a write whose result could be uncertain.
      content = "";
      await mcp.call("memory_put", { vault, path: ownerContextPath, content: replacement, baseRevision: revision });
      const saved = await read();
      if (saved.revision <= revision || saved.content !== replacement) throw new Error("Owner context replacement could not be verified.");
      content = saved.content.trim();
      return saved;
    },
  };
}

export async function ensureOwnerContext(mcp, vault, content) {
  const found = await mcp.call("memory_get", { vault, path: ownerContextPath });
  if (found?.ok === true) return "existing";
  if (found?.ok !== false || found.error !== "note not found") throw new Error("Owner context could not be checked.");
  const written = await mcp.call("memory_put", { vault, path: ownerContextPath, content: content.trim().slice(0, 3500),
    title: "iPhone AI Agent owner context", props: { embed: false } });
  if (written?.ok === false) throw new Error("Owner context could not be written.");
  await loadOwnerContext(mcp, vault);
  return "created";
}

const workerStateMessages = {
  "state-unavailable": "iPhone AI Agent state unavailable.",
  "state-invalid": "iPhone AI Agent state is invalid for this configuration.",
  "state-write-unconfirmed": "iPhone AI Agent state write unconfirmed.",
};

export class WorkerStateError extends Error {
  constructor(code) {
    super(workerStateMessages[code]);
    this.code = code;
  }
}

export function isWorkerStateUnavailable(error) {
  return error instanceof WorkerStateError && (error.code === "state-unavailable" || error.code === "state-invalid");
}

export function memoryStore(mcp, { vault, path, owner, zone, localState }) {
  const address = { vault, path };
  const normalizedPath = value => typeof value === "string" && value.replace(/\.md$/, "") === path.replace(/\.md$/, "");
  const hasNoteProof = ({ conflict, note }) => (conflict === undefined || conflict === false) &&
    isRecord(note) && normalizedPath(note.path) && Number.isSafeInteger(note.revision) && note.revision > 0;

  function decode(result) {
    if (!isRecord(result) || result.ok !== true) throw new WorkerStateError("state-unavailable");
    const { note } = result;
    if (!hasNoteProof(result) ||
        typeof note.content !== "string" || Buffer.byteLength(note.content) > 85_000) {
      throw new WorkerStateError("state-invalid");
    }
    let raw;
    try {
      raw = JSON.parse(note.content);
      if (result.goals?.length) {
        if (!raw?.autonomy || !Array.isArray(raw.autonomy.goals) || raw.autonomy.goals.length) {
          throw new Error("Conflicting worker goal snapshots.");
        }
        raw.autonomy.goals = result.goals;
      }
    } catch {
      throw new WorkerStateError("state-invalid");
    }
    const state = stateSchema.safeParse(raw);
    if (!state.success || state.data.owner !== owner || state.data.zone !== zone) {
      throw new WorkerStateError("state-invalid");
    }
    return { state: state.data, revision: note.revision };
  }

  async function lookup() {
    try {
      if (localState) {
        const local = localState.get();
        if (local.ok || local.error !== "note not found" || !localState.readLegacy) return local;
        const legacy = await localState.readLegacy(address);
        if (legacy?.ok !== true) return legacy;
        const latest = localState.get();
        if (latest.ok) return latest;
        const { state } = decode(legacy);
        try {
          await save(state);
        } catch (error) {
          if (!localState.get().ok) throw error;
        }
        return localState.get();
      }
      return mcp.callWhole ? await mcp.callWhole("memory_get", address) : await mcp.call("memory_get", address);
    } catch {
      throw new WorkerStateError("state-unavailable");
    }
  }

  async function load() {
    return decode(await lookup());
  }

  async function save(state, revision) {
    const snapshot = structuredClone(stateSchema.parse(state));
    const goals = localState ? snapshot.autonomy?.goals : undefined;
    if (goals) snapshot.autonomy.goals = [];
    const fits = () => Buffer.byteLength(JSON.stringify(snapshot)) <= 85_000;
    for (const receipts of [snapshot.emailHeartbeat?.seen, snapshot.activity, snapshot.autonomy?.lookups,
      snapshot.autonomy?.changes]) {
      while (receipts?.length && !fits()) receipts.shift();
    }
    // The gate owns the bounds and expiry of its admission keys and delivery receipts.
    const gateLog = snapshot.autonomy?.gate?.log;
    while (gateLog?.length && !fits()) {
      const legacy = gateLog.findIndex(row => row.deliveryKey === undefined &&
        row.deliveryOutcome === undefined && row.deliveryAt === undefined);
      if (legacy < 0) break;
      gateLog.splice(legacy, 1);
    }
    if (!fits()) {
      for (const task of snapshot.tasks) {
        while (task.recentNotices?.length > 1 && !fits()) task.recentNotices.shift();
      }
    }
    if (!fits()) {
      // Full scheduled-task definitions and open TODOs take precedence over
      // verbatim old chat at the vault size boundary.
      const old = [];
      while (snapshot.history.length > 2 && !fits()) old.push(snapshot.history.shift());
      if (old.length) {
        const retained = snapshot.history;
        const bridge = { ...snapshot, history: [...old, ...retained] };
        boundHistory(bridge, Date.now(), retained.length);
        snapshot.history = bridge.history;
        snapshot.checkpoint = bridge.checkpoint;
      }
    }
    if (!fits()) throw new Error("iPhone AI Agent state exceeds its size limit.");
    const content = JSON.stringify(snapshot);
    let result;
    try {
      result = localState
        ? localState.put({ content, baseRevision: revision ?? 0, goals: goals ?? [] })
        : await mcp.call("memory_put", { ...address, content,
        ...(revision === undefined ? { title: "iPhone AI Agent worker state", props: { embed: false } } : { baseRevision: revision }),
      });
    } catch {
      throw new WorkerStateError("state-write-unconfirmed");
    }
    if (isRecord(result) && result.ok === false && result.conflict === true) {
      throw new Error("iPhone AI Agent state revision changed.");
    }
    if (!isRecord(result) || result.ok !== true || !hasNoteProof(result)) {
      throw new WorkerStateError("state-write-unconfirmed");
    }
    if (goals) snapshot.autonomy.goals = goals;
    const acknowledgedRevision = result.note.revision;
    if (revision === undefined || acknowledgedRevision > revision) return { state: snapshot, revision: acknowledgedRevision };
    // Secure vaults can acknowledge a replacement without returning a higher
    // revision. This state has one serialized writer, so verify exact readback.
    if (acknowledgedRevision === revision) {
      const readback = await load();
      if (readback.revision >= revision && JSON.stringify(readback.state) === content) return readback;
    }
    throw new WorkerStateError("state-write-unconfirmed");
  }

  return {
    load, save,
    async provision(cursor) {
      const initial = stateSchema.safeParse({ version: 1, owner, zone, cursor, tasks: [], history: [] });
      if (!initial.success) throw new WorkerStateError("state-invalid");
      const result = await lookup();
      if (result?.ok === true) return { ...decode(result), outcome: "existing" };
      if (result?.ok !== false || result.error !== "note not found") throw new WorkerStateError("state-unavailable");
      try {
        const written = await save(initial.data);
        const readback = await load();
        if (written.revision === readback.revision && JSON.stringify(written.state) === JSON.stringify(readback.state)) {
          return { ...readback, outcome: "created" };
        }
      } catch {
        throw new WorkerStateError("state-write-unconfirmed");
      }
      throw new WorkerStateError("state-write-unconfirmed");
    },
  };
}
