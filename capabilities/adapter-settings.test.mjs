import assert from "node:assert/strict";
import { chmod, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { readCapabilitySettings } from "./adapter-settings.mjs";

test("startup settings load from disk and reject unknown bindings without logging file contents", async t => {
  const folder = await mkdtemp(join(tmpdir(), "capability-settings-"));
  t.after(() => rm(folder, { recursive: true, force: true }));
  const path = join(folder, "capabilities.json");
  assert.deepEqual(await readCapabilitySettings(), { version: 1, adapters: {}, bindings: {} });
  await writeFile(path, JSON.stringify({ version: 1, bindings: { "calendar.readWindow": null } }));
  assert.deepEqual((await readCapabilitySettings(path)).bindings, { "calendar.readWindow": null });
  await writeFile(path, JSON.stringify({ version: 1, bindings: { "calendar.readWindow": "private-marker" } }));
  await assert.rejects(readCapabilitySettings(path), {
    message: "Invalid capability settings at bindings.calendar.readWindow.",
  });
  await assert.rejects(readCapabilitySettings(folder), /owner-controlled JSON file/u);
  await chmod(path, 0o666);
  await assert.rejects(readCapabilitySettings(path), /owner-controlled JSON file/u);
  await assert.rejects(readCapabilitySettings("relative.json"), /absolute file path/u);
});
