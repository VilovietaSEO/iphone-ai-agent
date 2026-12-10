import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { once } from "node:events";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { chromium } from "playwright";
import { expenseSplitterHtml } from "../imessage/expense-splitter.mjs";
import { createShareServer } from "./share-server.mjs";
import { openShareStore, shareDigest } from "./share-store.mjs";

const fixture = expenseSplitterHtml({
  title: "Controlled cabin split",
  currency: "USD",
  people: ["Casey", "Robin"],
  expenses: [{ description: "Lunch", minorUnits: 1001, paidBy: 0, splitAmong: [0, 1] }],
});

async function launch(store) {
  const server = createShareServer(store);
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  return {
    url: `http://127.0.0.1:${server.address().port}`,
    close: async () => {
      await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
    },
  };
}

test("the read server enforces share expiration and durable revocation on each fetch", async t => {
  const dataDir = await mkdtemp(join(tmpdir(), "iphone-share-"));
  t.after(() => rm(dataDir, { recursive: true, force: true }));
  let clock = 52_000;
  const now = () => clock;
  const owner = openShareStore({ dataDir, now });
  const first = owner.share(fixture, now() + 60_000);
  const second = owner.share(fixture, now() + 2_000);
  t.after(() => owner.close());
  assert.equal(owner.ownerRead(first.fileId), fixture);
  assert.throws(() => owner.share(fixture + "<script>undefined</script>", now() + 60_000), /exact expense renderer/u);

  let guest = openShareStore({ dataDir, readOnly: true, now });
  let server = await launch(guest);
  t.after(async () => { await server.close(); guest.close(); });
  const get = (path, token) => fetch(server.url + path, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  assert.equal((await get("/file")).status, 404);
  assert.equal((await get("/file", first.fileId)).status, 404);
  assert.equal((await get(`/file?token=${first.token}`)).status, 404);
  assert.equal((await get("/file", "a".repeat(43))).status, 404);
  const share = await get("/file", first.token);
  assert.equal(share.status, 200);
  assert.equal(share.headers.get("cache-control"), "private, no-store");
  assert.equal(await share.text(), fixture);
  clock += 2_000;
  assert.equal((await get("/file", second.token)).status, 404);
  assert.equal(owner.revoke(first.grantId), true);
  assert.equal((await get("/file", first.token)).status, 404);
  await server.close();
  guest.close();
  guest = openShareStore({ dataDir, readOnly: true, now });
  server = await launch(guest);
  assert.equal((await get("/file", first.token)).status, 404);
  assert.equal(owner.ownerRead(first.fileId), fixture);
});

test("an ordinary browser opens the fragment link and loses access on reopening after CLI revocation", async t => {
  const chrome = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
  if (!existsSync(chrome) && !existsSync(chromium.executablePath())) return t.skip("No Chromium browser installed.");
  const dataDir = await mkdtemp(join(tmpdir(), "iphone-files-cli-"));
  t.after(() => rm(dataDir, { recursive: true, force: true }));
  const input = join(dataDir, "expenses.html");
  await writeFile(input, fixture, { mode: 0o600 });
  const cli = fileURLToPath(new URL("../bin/iphone-ai-agent.mjs", import.meta.url));
  const run = (...args) => execFileSync(process.execPath, [cli, "files", ...args], {
    env: { ...process.env, EA_DATA_DIR: dataDir, AA_CONFIG_DIR: dataDir }, encoding: "utf8",
  });
  const expiry = new Date(Date.now() + 60_000).toISOString().replace(/\.\d{3}Z$/u, "Z");
  const result = JSON.parse(run("share", input, expiry, "http://127.0.0.1"));
  const token = new URL(result.link).hash.slice(1);
  const guest = openShareStore({ dataDir, readOnly: true });
  const server = await launch(guest);
  t.after(async () => { await server.close(); guest.close(); });
  const browser = await chromium.launch(existsSync(chrome) ? { executablePath: chrome } : {});
  t.after(() => browser.close());
  const page = await browser.newPage({ locale: "en-US", viewport: { width: 390, height: 844 } });
  page.setDefaultTimeout(4_000);
  const seen = [];
  page.on("request", request => seen.push(request.url()));
  const link = `${server.url}/share#${token}`;
  await page.goto(link);
  const frame = page.frameLocator("#file");
  await frame.getByRole("heading", { name: "Controlled cabin split" }).waitFor();
  assert.match(await frame.locator("#settlements").textContent(), /Robin pays Casey USD\s5\.00/u);
  await frame.getByLabel("Amount").fill("14");
  assert.match(await frame.locator("#settlements").textContent(), /Robin pays Casey USD\s7\.00/u);
  assert.equal(page.url(), server.url + "/share");
  assert.deepEqual(seen, [server.url + "/share", server.url + "/file"]);
  run("revoke", result.grantId);
  await page.goto(link);
  await page.getByText("This link is unavailable. Ask the owner for a new link.").waitFor();
  assert.equal(await page.locator("#file").isVisible(), false);
  const exported = join(dataDir, "still-private.html");
  run("export", result.fileId, exported);
  assert.equal(await readFile(exported, "utf8"), fixture);
});

test("version-one links remain live and CLI-owned after the chat binding migration", async t => {
  const dataDir = await mkdtemp(join(tmpdir(), "iphone-share-upgrade-"));
  t.after(() => rm(dataDir, { recursive: true, force: true }));
  const dir = join(dataDir, "private-files");
  await mkdir(dir, { mode: 0o700 });
  const file = join(dir, "shares.sqlite3");
  await writeFile(file, "", { mode: 0o600, flag: "wx" });
  const db = new DatabaseSync(file);
  db.exec(`
    CREATE TABLE shared_files (
      file_id TEXT PRIMARY KEY, body TEXT NOT NULL CHECK(length(CAST(body AS BLOB)) BETWEEN 1 AND 128000),
      body_digest TEXT NOT NULL CHECK(length(body_digest) = 64), created_at INTEGER NOT NULL
    ) STRICT;
    CREATE TABLE file_grants (
      grant_id TEXT PRIMARY KEY, file_id TEXT NOT NULL REFERENCES shared_files(file_id) ON DELETE RESTRICT,
      token_digest TEXT NOT NULL UNIQUE CHECK(length(token_digest) = 64), created_at INTEGER NOT NULL,
      expires_at INTEGER NOT NULL CHECK(expires_at > created_at), revoked_at INTEGER CHECK(revoked_at >= created_at)
    ) STRICT;
    PRAGMA journal_mode = WAL;
    PRAGMA user_version = 1;
  `);
  const token = "z".repeat(43);
  db.prepare("INSERT INTO shared_files VALUES (?, ?, ?, ?)").run("file", fixture, shareDigest(fixture), 10);
  db.prepare("INSERT INTO file_grants VALUES (?, ?, ?, ?, ?, NULL)").run("grant", "file", shareDigest(token), 10, 50);
  db.close();
  const now = () => 20;
  const listener = openShareStore({ dataDir, readOnly: true, now });
  const migrated = openShareStore({ dataDir, now });
  try {
    assert.equal(listener.guestRead(token), fixture);
    assert.equal(migrated.ownerRead("file"), fixture);
    assert.equal(migrated.revokeForChat("grant", 11), false);
    assert.deepEqual(migrated.linksForChat(11), { links: [], hasMore: false });
    const scoped = migrated.share(fixture, 50, { chatId: 11, fileName: "Old and new.html" });
    assert.equal(listener.guestRead(scoped.token), fixture);
    assert.equal(migrated.revokeForChat(scoped.grantId, 11), true);
    assert.equal(listener.guestRead(scoped.token), undefined);
    assert.equal(migrated.revoke("grant"), true);
    assert.equal(listener.guestRead(token), undefined);
  } finally {
    migrated.close();
    listener.close();
  }
});

test("a failure removing one approved share leaves the reviewed files and grants intact", async t => {
  const dataDir = await mkdtemp(join(tmpdir(), "iphone-share-forget-rollback-"));
  t.after(() => rm(dataDir, { recursive: true, force: true }));
  const writer = openShareStore({ dataDir, now: () => 10 });
  try {
    const first = writer.share(fixture, 50);
    const second = writer.share(fixture, 50);
    const file = join(dataDir, "private-files", "shares.sqlite3");
    const db = new DatabaseSync(file);
    try {
      db.exec("CREATE TRIGGER fail_cleanup BEFORE DELETE ON shared_files WHEN OLD.file_id = " +
        "'" + [first.fileId, second.fileId].sort()[1] + "' BEGIN SELECT RAISE(ABORT, 'fixture write failure'); END");
    } finally { db.close(); }
    const options = { rewrite: value => value.replace("Controlled cabin split", "…"), stamp: value => shareDigest(JSON.stringify(value)) };
    const reviewed = writer.cleanup.review(options);
    assert.equal(reviewed.length, 2);
    assert.throws(() => writer.cleanup.apply(options, reviewed), /fixture write failure/u);
    assert.deepEqual(writer.cleanup.review(options), reviewed);
    assert.equal(writer.guestRead(first.token), fixture);
    assert.equal(writer.guestRead(second.token), fixture);
  } finally { writer.close(); }
});
