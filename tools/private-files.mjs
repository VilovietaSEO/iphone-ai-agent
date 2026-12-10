import { mkdir, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { createShareServer } from "../files/share-server.mjs";
import { openShareStore } from "../files/share-store.mjs";
import { readShareFile } from "../files/share-input.mjs";
import { sentExpenseAttachment } from "../files/messages-source.mjs";

const usage = `Usage:
  iphone-ai-agent files share <generated-expense.html> <UTC-expiration> <HTTPS-origin>
  iphone-ai-agent files share-message <chat-rowid> <exact-file-name.html> <UTC-expiration> <HTTPS-origin>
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

async function main([command, ...args]) {
  const expected = { share: 3, "share-message": 4, revoke: 1, export: 2, serve: 1 };
  if (!Object.hasOwn(expected, command) || args.length !== expected[command]) throw new Error(usage);
  const dataDir = process.env.EA_DATA_DIR || join(homedir(), "Library/Application Support/Executive Text Data");
  const creating = command === "share" || command === "share-message";
  if (creating) await mkdir(dataDir, { mode: 0o700, recursive: true });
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
    if (creating) {
      const [until, destination] = args.slice(-2);
      const origin = originOf(destination);
      if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/u.test(until)) throw new Error("Enter the expiration in UTC, including seconds and Z.");
      const expiresAt = Date.parse(until);
      if (!Number.isFinite(expiresAt) || new Date(expiresAt).toISOString() !== until.replace(/Z$/u, ".000Z")) {
        throw new Error("Enter a valid UTC expiration.");
      }
      const body = command === "share" ? await readShareFile(args[0])
        : (await sentExpenseAttachment({ chatId: Number(args[0]), name: args[1] })).body;
      const { grantId, fileId, token } = store.share(body, expiresAt);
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
