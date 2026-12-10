import { constants } from "node:fs";
import { open } from "node:fs/promises";
import { maxShareBytes } from "./share-store.mjs";

export async function readShareFile(file) {
  const handle = await open(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const stat = await handle.stat();
    if (!stat.isFile() || stat.size > maxShareBytes) throw new Error("Choose a regular expense HTML file within the size limit.");
    const bytes = Buffer.alloc(maxShareBytes + 1);
    let position = 0;
    while (position < bytes.length) {
      const { bytesRead } = await handle.read(bytes, position, bytes.length - position, position);
      if (!bytesRead) break;
      position += bytesRead;
    }
    if (position > maxShareBytes) throw new Error("File is too large.");
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes.subarray(0, position));
  } finally { await handle.close(); }
}

export function shareOrigin(value, { local = false } = {}) {
  const url = new URL(value);
  const loopback = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  if (!(url.protocol === "https:" || (local && loopback && url.protocol === "http:")) ||
      url.username || url.password || url.pathname !== "/" || url.search || url.hash) {
    throw new Error(local ? "Choose a bare HTTPS origin, or HTTP localhost for a local test." : "Choose a bare HTTPS origin.");
  }
  return url.origin;
}
