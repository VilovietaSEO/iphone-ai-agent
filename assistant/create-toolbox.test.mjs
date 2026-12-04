import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { createToolbox } from "./create-toolbox.mjs";

const tool = (name, description, fields = {}, kind = "read") => ({ name, kind, description,
  inputSchema: { type: "object", properties: Object.fromEntries(Object.entries(fields).map(([key, text]) => [key, { type: "string", description: text }])) } });
const catalog = [
  tool("facebook_video_transcribe", "Transcribe the speech in a public Facebook video or reel.", { url: "The Facebook video address." }),
  tool("facebook_ad_search", "Search the Meta Ad Library for a brand's ads."),
  tool("extract_url", "Read one web page and return its content as text.", { url: "The page address." }),
  tool("youtube_transcribe", "Get the transcript of a YouTube video."),
  tool("instagram_media_download", "Download an Instagram post or reel.", { includeTranscript: "Set true to also return the spoken transcript." }),
  tool("linkedin_profile", "Read a LinkedIn profile."),
  tool("crm_deal_upsert", "Create or update a deal.", {}, "write"),
];

test("a search finds the right tool from its name, its description and its arguments", () => {
  const box = createToolbox({ catalog: () => catalog });
  const first = query => box.find(query).tools[0]?.name;
  assert.equal(first("transcribe this Facebook video"), "facebook_video_transcribe");
  assert.equal(first("transcript of an Instagram reel"), "instagram_media_download", "found through the description of one of its arguments");
  assert.equal(first("read someone's LinkedIn"), "linkedin_profile");
  assert.equal(first("linkedin-profile"), "linkedin_profile", "a bare name is taken as that tool");
  assert.deepEqual(box.find("zzz qqq").tools, []);
  assert.deepEqual(box.find("select:youtube-transcribe, extract_url ,nope"), { tools: [catalog[3], catalog[2]], unknown: ["nope"] });
  assert.deepEqual(box.find("deal", 5, item => item.kind === "read").tools, [], "a search only returns what this run may load");
  assert.deepEqual(box.names(item => item.kind === "write"), ["crm_deal_upsert"]);
  assert.equal(box.find("facebook", 1).tools.length, 1);
});

test("tools used lately stay loaded across a restart, saved in order, and fall away when they go unused", async () => {
  const dir = await mkdtemp(join(tmpdir(), "aa-tools-"));
  const clock = { now: Date.parse("2026-12-01T15:00:00Z") };
  const box = createToolbox({ catalog: () => catalog, dir, now: () => clock.now, keep: 2 });
  await box.ready();
  box.touch(["extract_url", "not_a_tool"]);
  clock.now += 1000;
  box.touch(["linkedin_profile"]);
  clock.now += 1000;
  box.touch(["youtube_transcribe"]);
  assert.deepEqual(box.loaded().map(item => item.name), ["linkedin_profile", "youtube_transcribe"], "only the most recently used are kept");
  await box.settled();

  const restarted = createToolbox({ catalog: () => catalog, dir, now: () => clock.now, keep: 2 });
  await restarted.ready();
  assert.deepEqual(restarted.loaded().map(item => item.name), ["linkedin_profile", "youtube_transcribe"]);
  clock.now += 3 * 86_400_000;
  assert.deepEqual(restarted.loaded(), [], "a tool not used for three days is no longer loaded");
});

test("restoring the loaded-tool cache skips malformed and duplicate rows", async t => {
  const dir = await mkdtemp(join(tmpdir(), "aa-tools-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const now = 1_000;
  await writeFile(join(dir, "tools-loaded.json"), `{
    "version": 1,
    "used": [
      ["extract_url", 900],
      null,
      {"0": "linkedin_profile", "1": 950},
      ["youtube_transcribe", 1e400],
      ["facebook_ad_search", "990"],
      ["facebook_video_transcribe", 990, "extra"],
      ["instagram_media_download"],
      ["", 990],
      ["extract_url", 100],
      ["linkedin_profile", 950]
    ]
  }`);

  const box = createToolbox({
    catalog: () => [...catalog, tool("", "")],
    dir,
    now: () => now,
    idleMs: 200,
  });
  const ready = box.ready();
  assert.equal(box.ready(), ready);
  await ready;
  assert.deepEqual(box.loaded().map(item => item.name), ["extract_url", "linkedin_profile"]);
});
