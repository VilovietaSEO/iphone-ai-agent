import { constants } from "node:fs";
import { mkdir, open, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { createShareServer } from "../files/share-server.mjs";
import { maxShareBytes, openShareStore } from "../files/share-store.mjs";

const usage = `Usage:
  iphone-ai-agent files share <generated-expense.html> <UTC-expiration> <HTTPS-origin>
  iphone-ai-agent files revoke <grant-id>
  iphone-ai-agent files export <file-id> <output.html>
  iphone-ai-agent files serve <loopback-port>`;

function originOf(value) {
  const url = new URL(value);
  const isLoopback = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  if (!(url.protocol === "https:" || (isLoopback && url.protocol === "http:")) ||
      url.username || url.password || url.pathname !== "/" || url.search || url.hash) {
    throw new Error("Choose a bare HTTPS origin, or HTTP localhost for a local test.");
  }
  return url.origin;
}

async function readShareFile(file) {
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

async function main([command, ...args]) {
  const expected = { share: 3, revoke: 1, export: 2, serve: 1 };
  if (!Object.hasOwn(expected, command) || args.length !== expected[command]) throw new Error(usage);
  const dataDir = process.env.EA_DATA_DIR || join(homedir(), "Library/Application Support/Executive Text Data");
  if (command === "share") await mkdir(dataDir, { mode: 0o700, recursive: true });
  const store = openShareStore({ dataDir, readOnly: command === "serve" || command === "export" });
  if (command === "serve") {
    const port = Number(args[0]);
    if (!/^\d{1,5}$/u.test(args[0]) || port < 1 || port > 65535) {
      store.close();
      throw new Error("Choose a loopback port from 1 to 65535.");
    }
    const server = createShareServer({ guestRead: store.guestRead });
    server.once("close", () => store.close());
    server.once("error", () => { store.close(); console.error("The private Files listener could not start."); process.exitCode = 1; });
    server.listen(port, "127.0.0.1", () => console.log(`Private Files listening on http://127.0.0.1:${port}`));
    return;
  }
  try {
    if (command === "share") {
      const [file, until, destination] = args;
      const origin = originOf(destination);
      if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/u.test(until)) throw new Error("Enter the expiration in UTC, including seconds and Z.");
      const expiresAt = Date.parse(until);
      if (!Number.isFinite(expiresAt) || new Date(expiresAt).toISOString() !== until.replace(/Z$/u, ".000Z")) {
        throw new Error("Enter a valid UTC expiration.");
      }
      const { grantId, fileId, token } = store.share(await readShareFile(file), expiresAt);
      console.log(JSON.stringify({ fileId, grantId, expiresAt: until, link: `${origin}/share#${token}` }));
    } else if (command === "revoke") {
      if (!store.revoke(args[0])) throw new Error("No active grant matches that ID.");
      console.log("Link revoked.");
    } else {
      const body = store.ownerRead(args[0]);
      if (body === undefined) throw new Error("The private file could not be found.");
      await writeFile(args[1], body, { flag: "wx", mode: 0o600 });
      console.log("Private file exported.");
    }
  } finally {
    store.close();
  }
}

try {
  await main(process.argv.slice(2));
} catch (error) {
  console.error(error instanceof SyntaxError ? "The selected file could not be verified." : error.message);
  process.exitCode = 1;
}
