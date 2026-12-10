import { createHmac, randomBytes } from "node:crypto";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { writeFileAtomically } from "../memory/write-file-atomically.mjs";

const maxRequests = 12;
const headRequests = 3;

export function createContextInspection({ dir, now = Date.now, log = () => {} }) {
  const key = randomBytes(32);
  let turn = 0;
  let pending;
  let writing;
  let warned = false;

  const part = (section, content, versioned = true) => ({
    section, bytes: Buffer.byteLength(content),
    ...(versioned ? { version: createHmac("sha256", key).update(section).update("\0").update(content).digest("hex").slice(0, 24) } : {}),
  });

  function publish(record) {
    pending = record;
    writing ??= (async () => {
      while (pending !== undefined) {
        const next = pending;
        pending = undefined;
        try {
          await mkdir(dir, { recursive: true, mode: 0o700 });
          await writeFileAtomically(join(dir, "reply-context.json"), JSON.stringify(next, null, 2) + "\n");
          warned = false;
        } catch {
          if (!warned) {
            warned = true;
            try { log("Reply context diagnostics could not be written."); } catch { /* Keep replies independent of diagnostics. */ }
          }
        }
      }
    })().finally(() => {
      writing = undefined;
      if (pending !== undefined) {
        const next = pending;
        pending = undefined;
        publish(next);
      }
    });
  }

  return {
    begin() {
      const number = ++turn;
      const at = now();
      const requests = [];
      let total = 0;
      return {
        part,
        observe({ messages: composed, classify, skills, route }) {
          let round;
          return ({ messages, tools, provider, attempt = 1 }) => {
            if (number !== turn) return;
            round ??= ++total;
            const sections = new Map();
            for (const [index, message] of messages.entries()) {
              const content = typeof message.content === "string" ? message.content
                : Array.isArray(message.content) ? JSON.stringify(message.content) : "";
              const { section, details = [], versioned = false } = classify(composed[index] ?? message);
              const entry = sections.get(section) ?? { section, messages: 0, bytes: 0, versions: [], details: [] };
              entry.messages++;
              const observed = part(section, content, versioned);
              entry.bytes += observed.bytes;
              if (observed.version && entry.versions.length < 8) entry.versions.push(observed.version);
              entry.details.push(...details.slice(0, Math.max(0, 20 - entry.details.length)));
              sections.set(section, entry);
            }
            const request = { round, attempt, route, provider, tools: tools.length, skills,
              sections: [...sections.values()].map(({ versions, details, ...entry }) => ({
                ...entry, ...(versions.length ? { versions } : {}), ...(details.length ? { details } : {}),
              })) };
            if (requests.length >= maxRequests) requests.splice(headRequests, 1);
            requests.push(request);
            publish({ at: new Date(at).toISOString(), totalRounds: total, requests });
          };
        },
      };
    },
    drain: async () => { while (writing) await writing; },
  };
}
