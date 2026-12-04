import { constants, open, opendir, realpath } from "node:fs/promises";
import { join, relative, sep } from "node:path";
import { isCredentialFilename } from "../adapters/local-files.mjs";

const skippedDirectories = new Set([".git", "node_modules", ".next", ".vercel", ".ssh", ".gnupg", ".aws"]);
const maxEntries = 5_000;
const maxFileBytes = 256_000;
const maxSearchBytes = 12_000_000;
const maxExcerpt = 240;
const decoder = new TextDecoder("utf-8", { fatal: true });
const skippedName = name => skippedDirectories.has(name.toLowerCase()) || isCredentialFilename(name);

async function readProjectText(file, buffer) {
  let handle;
  try {
    handle = await open(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    const info = await handle.stat();
    if (!info.isFile()) return {};
    if (info.size > buffer.length - 1) return { tooLarge: true };
    let bytes = 0;
    while (bytes < buffer.length) {
      const { bytesRead } = await handle.read(buffer, bytes, buffer.length - bytes, bytes);
      if (!bytesRead) break;
      bytes += bytesRead;
    }
    if (bytes === buffer.length) return { tooLarge: true };
    const data = buffer.subarray(0, bytes);
    return { bytes, text: data.includes(0) ? undefined : decoder.decode(data) };
  } catch (error) {
    return { unreadable: !(error instanceof TypeError) };
  } finally {
    await handle?.close();
  }
}

export async function searchProjectFiles({ projectRoot, directory, closed, query, caseSensitive, limit, redact }) {
  if (relative(projectRoot, directory).split(sep).some(skippedName)) {
    return { error: "That directory is excluded from project search." };
  }
  const directories = [directory];
  const buffer = Buffer.allocUnsafe(maxFileBytes + 1);
  const needle = caseSensitive ? query : query.toLowerCase();
  const matches = [];
  let seen = 0;
  let bytes = 0;
  let skippedLarge = 0;
  let unreadable = 0;
  const result = truncated => ({ matches, truncated, skippedLarge, unreadable });
  while (directories.length) {
    const next = directories.pop();
    const current = await realpath(next).catch(() => null);
    if (current !== next || closed?.(current)) {
      unreadable++;
      continue;
    }
    const dir = await opendir(current).catch(() => null);
    if (!dir) {
      unreadable++;
      continue;
    }
    for await (const entry of dir) {
      if (++seen > maxEntries || bytes >= maxSearchBytes) return result(true);
      const name = join(dir.path, entry.name);
      if (closed?.(name) || skippedName(entry.name)) continue;
      if (entry.isDirectory()) directories.push(name);
      if (!entry.isFile()) continue;
      const file = await readProjectText(name, buffer);
      skippedLarge += Number(Boolean(file.tooLarge));
      unreadable += Number(Boolean(file.unreadable));
      bytes += file.bytes ?? 0;
      if (file.text === undefined) continue;
      for (const [index, line] of file.text.split(/\r?\n/).entries()) {
        const offset = (caseSensitive ? line : line.toLowerCase()).indexOf(needle);
        if (offset < 0) continue;
        if (matches.length === limit) return result(true);
        const start = Math.max(0, offset - 60);
        matches.push({ path: relative(projectRoot, name), line: index + 1,
          text: redact(line).slice(start, start + maxExcerpt) });
      }
    }
  }
  return result(false);
}
