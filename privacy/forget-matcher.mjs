import { createHmac, randomBytes } from "node:crypto";
import { constants } from "node:fs";
import { open } from "node:fs/promises";
import { join } from "node:path";
import { forgetSelectorSchema } from "./forget-plan.mjs";

const tokens = value => [...value.matchAll(/[\p{L}\p{M}\p{N}]+/gu)];
const normalize = value => value.normalize("NFKC").toLowerCase();
const replacement = "[…]";

export function createForgetMatcher(key) {
  const stamp = value => createHmac("sha256", key).update(JSON.stringify(value)).digest("hex");
  const phraseDigest = words => stamp(["forget phrase", words]);
  const selectorFor = phrases => {
    const sealed = new Map();
    for (const phrase of phrases) {
      const words = tokens(phrase).map(([word]) => normalize(word));
      if (!words.length || words.length > 30) throw new Error("Forget needs a short identifying phrase.");
      const digest = phraseDigest(words);
      sealed.set(digest, { words: words.length, digest });
    }
    return forgetSelectorSchema.parse([...sealed.values()]);
  };

  function rewriter(selector) {
    const groups = new Map();
    for (const { words, digest } of forgetSelectorSchema.parse(selector)) {
      if (!groups.has(words)) groups.set(words, new Set());
      groups.get(words).add(digest);
    }
    return value => {
      if (typeof value !== "string" || !value) return value;
      const located = tokens(value);
      const words = located.map(([word]) => normalize(word));
      const spans = [];
      for (let index = 0; index < words.length; index++) {
        let last = index;
        for (const [size, digests] of groups) {
          const end = located[index + size - 1];
          if (end && size > last - index && !/[\r\n]/u.test(value.slice(located[index].index, end.index)) &&
              digests.has(phraseDigest(words.slice(index, index + size)))) {
            last = index + size;
          }
        }
        if (last === index) continue;
        const from = located[index].index;
        const to = located[last - 1].index + located[last - 1][0].length;
        const prior = spans.at(-1);
        if (prior && from < prior.to) prior.to = Math.max(to, prior.to);
        else spans.push({ from, to });
      }
      if (!spans.length) return value;
      let offset = 0;
      let result = "";
      for (const { from, to } of spans) {
        result += value.slice(offset, from) + (to - from < replacement.length ? "…" : replacement);
        offset = to;
      }
      return result + value.slice(offset);
    };
  }
  return { stamp, selectorFor, rewriter };
}

export async function openForgetMatcher(dataDir, { provision = false } = {}) {
  const path = join(dataDir, "forget.key");
  if (provision) {
    const handle = await open(path, "wx", 0o600).catch(error => {
      if (error.code !== "EEXIST") throw error;
    });
    if (handle) {
      try {
        await handle.writeFile(randomBytes(32));
        await handle.sync();
      } finally {
        await handle.close();
      }
    }
  }
  const handle = await open(path, constants.O_RDONLY | constants.O_NONBLOCK | constants.O_NOFOLLOW);
  try {
    const info = await handle.stat();
    if (!info.isFile() || info.nlink !== 1 || info.uid !== process.getuid() || (info.mode & 0o077) !== 0 || info.size !== 32) {
      throw new Error("The Forget scope key could not be verified.");
    }
    return createForgetMatcher(await handle.readFile());
  } finally {
    await handle.close();
  }
}
