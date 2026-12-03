export const repeatCeiling = 4;

const kilobytes = bytes => (bytes >= 1_000_000 ? `${(bytes / 1_000_000).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1000))} KB`);

export function createLargeResultGate({ limit }) {
  const warned = new Set();
  return {
    check(key, encoded) {
      const bytes = Buffer.byteLength(encoded);
      if (bytes <= limit) return null;
      if (warned.has(key)) {
        if (bytes <= limit * repeatCeiling) return null;
        return { error: `That result is ${kilobytes(bytes)}, more than can be loaded even when asked for again. Narrow the request.` };
      }
      warned.add(key);
      return {
        large: true, loaded: false, bytes, approxTokens: Math.ceil(bytes / 4), preview: encoded.slice(0, 500),
        note: `This result is about ${kilobytes(bytes)}, more than is usually loaded, so it was not. Narrow the request (a shorter range, fewer fields, one page), or repeat exactly the same call to load all of it.`,
      };
    },
  };
}
