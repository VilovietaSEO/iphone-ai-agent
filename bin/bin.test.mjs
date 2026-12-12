import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

const bin = new URL("./iphone-ai-agent.mjs", import.meta.url).pathname;
const { version, scripts } = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));

test("version prints the package version", () => {
  const run = spawnSync(process.execPath, [bin, "version"], { encoding: "utf8" });
  assert.equal(run.status, 0);
  assert.equal(run.stdout.trim(), version);
});

test("no command prints the usage and exits cleanly", () => {
  const run = spawnSync(process.execPath, [bin], { encoding: "utf8" });
  assert.equal(run.status, 0);
  assert.match(run.stdout, /Usage: iphone-ai-agent <command>[\s\S]*install[\s\S]*start[\s\S]*version/);
});

test("an unknown command exits with 2 and shows the usage", () => {
  const run = spawnSync(process.execPath, [bin, "nope"], { encoding: "utf8" });
  assert.equal(run.status, 2);
  assert.match(run.stderr, /Unknown command: nope/);
});

test("the CLI and npm start both use the prepared launch path and installed settings", () => {
  const directory = mkdtempSync(join(tmpdir(), "iphone-agent-bin-"));
  try {
    mkdirSync(join(directory, "bin"));
    mkdirSync(join(directory, "tools"));
    copyFileSync(bin, join(directory, "bin", "iphone-ai-agent.mjs"));
    writeFileSync(join(directory, "package.json"), JSON.stringify({ version, scripts: { start: scripts.start } }));
    writeFileSync(join(directory, "tools", "prepare-launch.sh"), 'prepare_launch() { [ -f "$2" ] && echo prepared; }');
    writeFileSync(join(directory, "main.mjs"), 'console.log(process.env.EA_PROVIDER, process.argv[2]);');
    const env = { ...process.env, AA_CONFIG_DIR: directory };
    delete env.EA_PROVIDER;
    writeFileSync(join(directory, "env"), "EA_PROVIDER=fixture-provider\n");
    const run = spawnSync(process.execPath, [join(directory, "bin", "iphone-ai-agent.mjs"), "start"], { encoding: "utf8", env });
    assert.equal(run.status, 0);
    assert.equal(run.stdout.trim(), "prepared\nfixture-provider run");
    const npm = spawnSync("npm", ["--silent", "start"], { cwd: directory, encoding: "utf8", env });
    assert.equal(npm.status, 0, npm.stderr);
    assert.equal(npm.stdout.trim(), "prepared\nfixture-provider run");
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("the package is publishable and ships its entry point", () => {
  const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
  assert.notEqual(pkg.private, true);
  assert.equal(pkg.bin["iphone-ai-agent"], "bin/iphone-ai-agent.mjs");
  assert.ok(pkg.files.includes("bin"));
  assert.ok(pkg.files.includes("install.sh"));
});

test("the package ships the browser verifier and its shared helper without test files", () => {
  const run = spawnSync("npm", ["pack", "--dry-run", "--json"], { encoding: "utf8", cwd: new URL("../", import.meta.url).pathname });
  assert.equal(run.status, 0);
  const files = JSON.parse(run.stdout)[0].files.map(file => file.path);
  for (const file of ["harness/swift-helper-build.mjs", "tools/browser-test-fixture.mjs",
    "tools/browser-test-run.mjs", "tools/browser-test-window.mjs", "tools/browser-test-window.swift",
    "tools/verify-local-browser.mjs"]) assert.ok(files.includes(file), file);
  assert.deepEqual(files.filter(path => path.endsWith(".test.mjs")), []);
  assert.ok(files.includes(".env.example"));
  assert.ok(files.includes("memory/choose-memory-backend.mjs"));
  assert.ok(files.includes("packets/render-packets.mjs"));
  assert.ok(files.includes("providers/create-completion-client.mjs"));
  assert.ok(files.includes("permission/create-choice-judge.mjs"));
  assert.ok(files.includes("tools/prepare-launch.sh"));
  assert.ok(files.includes("tools/check-playwright.mjs"));
  assert.ok(files.includes("tools/check-locked-packages.mjs"));
});
