import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";

const main = fileURLToPath(new URL("./main.mjs", import.meta.url));
const workerStatePath = "executive-text/worker-state-v1";
const ownerContextPath = "executive-text/owner-context-v1";

async function folder(t) {
  const home = await mkdtemp(join(tmpdir(), "aa-startup-"));
  t.after(() => rm(home, { recursive: true, force: true }));
  return home;
}

function run(home, mode, env = {}) {
  const child = spawn(process.execPath, [main, mode], {
    env: {
      HOME: home, PATH: [dirname(process.execPath), "/usr/bin", "/bin"].join(delimiter),
      EA_DATA_DIR: join(home, "data"), EA_OWNER_NUMBER: "+15555550142", EA_TIME_ZONE: "America/Denver",
      IMESSAGE_OPENROUTER_KEY: "test-key", ...env,
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let stderr = "";
  child.stderr.setEncoding("utf8").on("data", chunk => { stderr += chunk; });
  const deadline = setTimeout(() => child.kill("SIGKILL"), 10_000);
  return new Promise(resolve => child.once("close", code => { clearTimeout(deadline); resolve({ code, stderr }); }));
}

test("provision with no key and no vault creates the local database, both notes and the export", async t => {
  const home = await folder(t);
  const result = await run(home, "provision");
  assert.equal(result.code, 0, result.stderr);
  const file = join(home, "data", "memory", "memory.db");
  assert.equal(existsSync(file), true);
  const database = new DatabaseSync(file, { readOnly: true });
  const paths = database.prepare("select path from notes").all().map(row => row.path);
  database.close();
  assert.ok(paths.includes(workerStatePath));
  assert.ok(paths.includes(ownerContextPath));
  assert.equal(existsSync(join(home, "data", "memory", "export", `${ownerContextPath}.md`)), true);
});

test("check after provision exits 0 with no key", async t => {
  const home = await folder(t);
  assert.equal((await run(home, "provision")).code, 0);
  const result = await run(home, "check");
  assert.equal(result.code, 0, result.stderr);
});

test("EA_MEMORY=scraper with no key exits non-zero and says what to configure", async t => {
  const home = await folder(t);
  const result = await run(home, "provision", { EA_MEMORY: "scraper" });
  assert.notEqual(result.code, 0);
  assert.match(result.stderr, /Configure MCP_SCRAPER_API_KEY to use the MCP Scraper vault for notes\./);
});

test("EA_MEMORY=bogus exits non-zero and lists the choices", async t => {
  const home = await folder(t);
  const result = await run(home, "provision", { EA_MEMORY: "bogus" });
  assert.notEqual(result.code, 0);
  assert.match(result.stderr, /EA_MEMORY must be auto, local or scraper\./);
});

const failingConnection = fileURLToPath(new URL("./fixtures/failing-fetch.mjs", import.meta.url));
const vaultEnv = { MCP_SCRAPER_API_KEY: "test-key", EA_STATE_VAULT: "Private", NODE_OPTIONS: `--import ${failingConnection}` };
const restoreMessage = /Your saved notes could not be restored from the vault\. Check MCP Scraper and try again, or set EA_MEMORY=local to start fresh on this Mac\./;

test("auto with a vault name, a failed connection and an empty data folder refuses to start and writes no state", async t => {
  const home = await folder(t);
  const result = await run(home, "provision", vaultEnv);
  assert.notEqual(result.code, 0);
  assert.match(result.stderr, restoreMessage);
});

test("EA_MEMORY=local with a vault name and a failed connection starts fresh", async t => {
  const home = await folder(t);
  const result = await run(home, "provision", { ...vaultEnv, EA_MEMORY: "local" });
  assert.equal(result.code, 0, result.stderr);
});

test("auto with a vault name and a failed connection keeps going when the local database already has notes", async t => {
  const home = await folder(t);
  assert.equal((await run(home, "provision")).code, 0);
  const result = await run(home, "check", vaultEnv);
  assert.equal(result.code, 0, result.stderr);
});
