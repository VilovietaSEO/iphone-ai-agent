import assert from "node:assert/strict";
import { mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { z } from "zod";
import { backgroundModel, createImageTools, editModels, generateModels } from "./adapters/fal-images.mjs";
import { createSites } from "./cloud/sites.mjs";

const madeUpKey = "fal-made-up-" + "k7".repeat(12);
const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from("a made-up picture, not a real one")]);
const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from("a made-up photograph")]);
const result = "https://v3.fal.media/files/made-up/result.png";
const noKey = "No image key is set. Alex can text you his FAL key and you save it as FAL_KEY; a key is made at fal.ai.";
const atLimit = "That is the daily limit for generated images. Alex can raise EA_IMAGE_DAILY_LIMIT in the settings file.";

function provider({ answer = () => ({ images: [{ url: result }] }), file = png, status = 200, fails } = {}) {
  const posts = [];
  const downloads = [];
  const request = async (url, options = {}) => {
    if (options.method === "POST") {
      posts.push({ url, headers: options.headers, body: JSON.parse(options.body) });
      if (fails) throw fails;
      return { ok: status === 200, status, json: async () => answer(url), text: async () => `provider detail that names ${madeUpKey}` };
    }
    downloads.push({ url, headers: options.headers });
    return { ok: true, url, headers: new Headers({ "content-type": "image/png", "content-length": String(file.length) }), arrayBuffer: async () => new Uint8Array(file).buffer };
  };
  return { request, posts, downloads };
}

function imageTools(options = {}) {
  const fal = options.fal ?? provider();
  const tools = Object.fromEntries(createImageTools({ key: madeUpKey, request: fal.request, ...options }).map(tool => [tool.name, tool]));
  const call = (name, args) => {
    const parsed = tools[name].schema.safeParse(args);
    return parsed.success ? tools[name].run(parsed.data) : { invalid: true };
  };
  return { ...fal, tools, call };
}

async function projects(t) {
  const base = await realpath(await mkdtemp(join(tmpdir(), "aa-images-")));
  t.after(() => rm(base, { recursive: true, force: true }));
  const sites = createSites({ roots: { artifact: join(base, "artifacts"), site: join(base, "sites") }, env: { HOME: base }, folders: [] });
  const create = sites.tools({ state: {}, run: "conversation", ask: async () => false }).find(tool => tool.name === "site_project_create");
  assert.equal((await create.run({ name: "spring-report", purpose: "artifact", kind: "static", about: "A report page for the spring numbers." })).created, "spring-report");
  return { sites, folder: join(base, "artifacts", "spring-report") };
}

test("image_generate sends each of the four models exactly the request its FAL endpoint takes, once, with the key only in the Authorization header", async () => {
  const { call, posts, downloads, tools } = imageTools();
  assert.deepEqual(Object.keys(tools), ["image_generate", "image_edit", "image_remove_background"]);
  assert.ok(Object.values(tools).every(tool => tool.write === undefined), "none of the image tools is a write tool");
  assert.deepEqual(generateModels, ["fal-ai/nano-banana-pro", "fal-ai/nano-banana-2", "microsoft/mai-image-2.5-pro", "xai/grok-imagine-image/quality/text-to-image"]);

  assert.deepEqual(await call("image_generate", { prompt: "  A paper boat on a pond.  " }), { url: result, model: "fal-ai/nano-banana-pro" });
  assert.deepEqual(posts[0], { url: "https://fal.run/fal-ai/nano-banana-pro", headers: { Authorization: `Key ${madeUpKey}`, "Content-Type": "application/json" },
    body: { prompt: "A paper boat on a pond.", aspect_ratio: "1:1", num_images: 1, output_format: "png", resolution: "2K", safety_tolerance: "4", limit_generations: true } });
  assert.deepEqual(downloads, [{ url: result, headers: undefined }], "the result is fetched from the address FAL returned, without the key");

  await call("image_generate", { prompt: "A paper boat.", model: "fal-ai/nano-banana-2", aspectRatio: "21:9", resolution: "4K", seed: 7 });
  assert.deepEqual(posts[1].url, "https://fal.run/fal-ai/nano-banana-2");
  assert.deepEqual(posts[1].body, { prompt: "A paper boat.", aspect_ratio: "21:9", num_images: 1, output_format: "png", resolution: "4K", safety_tolerance: "4", limit_generations: true, seed: 7 });

  assert.equal((await call("image_generate", { prompt: "A paper boat.", model: "microsoft/mai-image-2.5-pro", aspectRatio: "3:2" })).model, "microsoft/mai-image-2.5-pro");
  assert.deepEqual(posts[2].url, "https://fal.run/microsoft/mai-image-2.5-pro");
  assert.deepEqual(posts[2].body, { prompt: "A paper boat.", aspect_ratio: "3:2", num_images: 1, output_format: "png" }, "MAI takes no resolution, seed or safety options");

  await call("image_generate", { prompt: "A paper boat.", model: "xai/grok-imagine-image/quality/text-to-image", aspectRatio: "19.5:9" });
  await call("image_generate", { prompt: "A paper boat.", model: "xai/grok-imagine-image/quality/text-to-image", resolution: "1K" });
  assert.deepEqual(posts[3].url, "https://fal.run/xai/grok-imagine-image/quality/text-to-image");
  assert.deepEqual(posts[3].body, { prompt: "A paper boat.", aspect_ratio: "19.5:9", num_images: 1, output_format: "png", resolution: "2k" }, "Grok takes its resolution in lower case");
  assert.equal(posts[4].body.resolution, "1k");
  assert.equal(posts.length, 5, "one request each, never a second try");
});

test("image_generate refuses what a model cannot take before anything is sent or charged", async () => {
  const { call, posts, tools } = imageTools();
  const grok = "xai/grok-imagine-image/quality/text-to-image";
  const refused = [
    [{ prompt: "A boat.", model: "fal-ai/nano-banana-pro", aspectRatio: "2:1" }, /does not take that aspect ratio/],
    [{ prompt: "A boat.", model: "microsoft/mai-image-2.5-pro", aspectRatio: "21:9" }, /does not take that aspect ratio/],
    [{ prompt: "A boat.", model: grok, aspectRatio: "auto" }, /does not take that aspect ratio/],
    [{ prompt: "A boat.", model: grok, aspectRatio: "4:5" }, /does not take that aspect ratio/],
    [{ prompt: "A boat.", model: grok, resolution: "4K" }, /Grok model makes 1K or 2K images and takes no seed/],
    [{ prompt: "A boat.", model: grok, seed: 3 }, /Grok model makes 1K or 2K images and takes no seed/],
    [{ prompt: "A boat.", model: "microsoft/mai-image-2.5-pro", seed: 3 }, /MAI model takes no seed and no resolution/],
    [{ prompt: "A boat.", model: "microsoft/mai-image-2.5-pro", resolution: "2K" }, /MAI model takes no seed and no resolution/],
    [{ prompt: "A boat.", project: "spring-report" }, /both the project and the path/],
    [{ prompt: "A boat.", project: "spring-report", path: "images/boat.png" }, /site tools are switched off/],
  ];
  for (const [args, pattern] of refused) assert.match((await call("image_generate", args)).error, pattern, JSON.stringify(args));
  for (const args of [{ prompt: "" }, { prompt: "   " }, { prompt: "x".repeat(6001) }, { prompt: "A boat.", model: "fal-ai/recraft/v4.1/text-to-vector" }, { prompt: "A boat.", aspectRatio: "7:3" },
    { prompt: "A boat.", resolution: "8K" }, { prompt: "A boat.", seed: 1.5 }, { prompt: "A boat.", imageSize: "square_hd" }, {}]) {
    assert.deepEqual(await call("image_generate", args), { invalid: true }, JSON.stringify(args).slice(0, 80));
  }
  assert.ok(tools.image_generate.schema.safeParse({ prompt: "x".repeat(6000) }).success, "a prompt of exactly 6000 characters is allowed");
  assert.match((await tools.image_generate.run({ prompt: "x".repeat(6001) })).error, /at most 6000 characters/);
  assert.match((await tools.image_generate.run({ prompt: "A boat.", model: "fal-ai/recraft/v4.1/text-to-vector" })).error, /not one this tool can call/);
  assert.equal(posts.length, 0, "a refusal costs nothing");
});

test("image_edit sends a project file as a data URI and an https address as it is, in the request each edit model takes", async t => {
  const { sites, folder } = await projects(t);
  await writeFile(join(folder, "cover.png"), png);
  await writeFile(join(folder, "photo.jpg"), jpeg);
  await writeFile(join(folder, "notes.txt"), "Not a picture at all.");
  const { call, posts } = imageTools({ sites });
  assert.deepEqual(editModels, ["fal-ai/nano-banana-pro/edit", "xai/grok-imagine-image/quality/edit", "microsoft/mai-image-2.5-pro/edit"]);

  assert.deepEqual(await call("image_edit", { prompt: "Make the sky overcast. Keep everything else.", images: [{ project: "spring-report", path: "cover.png" }] }),
    { url: result, model: "fal-ai/nano-banana-pro/edit" });
  assert.deepEqual(posts[0].url, "https://fal.run/fal-ai/nano-banana-pro/edit");
  assert.deepEqual(posts[0].body, { prompt: "Make the sky overcast. Keep everything else.", aspect_ratio: "1:1", num_images: 1, output_format: "png",
    image_urls: [`data:image/png;base64,${png.toString("base64")}`], resolution: "2K", safety_tolerance: "4", limit_generations: true });

  const two = [{ project: "spring-report", path: "photo.jpg", role: "source-asset" }, { url: "https://example.com/reference.webp", role: "treatment-reference" }];
  await call("image_edit", { prompt: "Set the boat in the reference's light.", images: two, model: "xai/grok-imagine-image/quality/edit", mode: "reference-conditioned-scene", aspectRatio: "auto", resolution: "1K" });
  assert.deepEqual(posts[1].url, "https://fal.run/xai/grok-imagine-image/quality/edit");
  assert.deepEqual(posts[1].body, { prompt: "Set the boat in the reference's light.", aspect_ratio: "auto", num_images: 1, output_format: "png",
    image_urls: [`data:image/jpeg;base64,${jpeg.toString("base64")}`, "https://example.com/reference.webp"], resolution: "1k" });

  const { call: asJpeg, posts: jpegPosts } = imageTools({ sites, fal: provider({ file: jpeg }) });
  assert.deepEqual(await asJpeg("image_edit", { prompt: "Warm the light a little.", images: [{ url: "https://example.com/portrait.png", role: "prepared-edit-input" }], model: "microsoft/mai-image-2.5-pro/edit",
    aspectRatio: "3:4", outputFormat: "jpeg", project: "spring-report", path: "images/portrait.jpg" }),
  { saved: "images/portrait.jpg", bytes: jpeg.length, project: "spring-report", url: result, model: "microsoft/mai-image-2.5-pro/edit" });
  assert.deepEqual(jpegPosts[0].body, { prompt: "Warm the light a little.", aspect_ratio: "3:4", num_images: 1, output_format: "jpeg", image_url: "https://example.com/portrait.png" },
    "MAI takes one image under image_url and no resolution");
  assert.deepEqual(await readFile(join(folder, "images", "portrait.jpg")), jpeg);

  const one = [{ url: "https://example.com/a.png" }];
  const refused = [
    [{ prompt: "Edit.", images: [...one, ...one] }, /controlled edit takes exactly one/],
    [{ prompt: "Join.", images: one, mode: "multi-reference-composition" }, /at least two images/],
    [{ prompt: "Join.", images: [...one, ...one], mode: "multi-reference-composition", model: "microsoft/mai-image-2.5-pro/edit" }, /MAI edit model takes exactly one image/],
    [{ prompt: "Join.", images: [...one, ...one, ...one, ...one], mode: "multi-reference-composition", model: "xai/grok-imagine-image/quality/edit" }, /at most three images/],
    [{ prompt: "Join.", images: [{ ...one[0], role: "source-asset" }, ...one], mode: "multi-reference-composition" }, /role for every image/],
    [{ prompt: "Scene.", images: [...one, ...one], mode: "reference-conditioned-scene" }, /treatment-reference role/],
    [{ prompt: "Edit.", images: [{ ...one[0], role: "source-asset" }] }, /prepared-edit-input role/],
    [{ prompt: "Edit.", images: one, model: "xai/grok-imagine-image/quality/edit", resolution: "4K" }, /Grok edit model makes 1K or 2K/],
    [{ prompt: "Edit.", images: one, model: "microsoft/mai-image-2.5-pro/edit", resolution: "2K" }, /MAI edit model takes no resolution/],
    [{ prompt: "Edit.", images: one, model: "microsoft/mai-image-2.5-pro/edit", aspectRatio: "21:9" }, /does not take that aspect ratio/],
    [{ prompt: "Edit.", images: one, outputFormat: "webp", project: "spring-report", path: "images/boat.png" }, /must end in \.webp/],
    [{ prompt: "Edit.", images: [{ url: "http://example.com/a.png" }] }, /must start with https:\/\//],
    [{ prompt: "Edit.", images: [{ url: "https://10.0.0.8/a.png" }] }, /must start with https:\/\//],
    [{ prompt: "Edit.", images: [{ url: "https://example.com/a.png", project: "spring-report", path: "cover.png" }] }, /an https address, or as a project and a path/],
    [{ prompt: "Edit.", images: [{ project: "spring-report" }] }, /an https address, or as a project and a path/],
    [{ prompt: "Edit.", images: [{ project: "spring-report", path: "notes.txt" }] }, /not a PNG, JPEG or WebP image/],
    [{ prompt: "Edit.", images: [{ project: "spring-report", path: "missing.png" }] }, /no file at that path/],
    [{ prompt: "Edit.", images: [{ project: "spring-report", path: "../sites/other/cover.png" }] }, /Give a path inside the project/],
    [{ prompt: "Edit.", images: [{ project: "no-such-project", path: "cover.png" }] }, /no site project by that name/],
  ];
  for (const [args, pattern] of refused) assert.match((await call("image_edit", args)).error, pattern, JSON.stringify(args).slice(0, 120));
  assert.deepEqual(await call("image_edit", { prompt: "Edit.", images: [] }), { invalid: true });
  assert.equal(posts.length, 2, "none of the refused edits reached FAL");
});

test("image_remove_background sends one image and reads the single-image shape of the answer", async t => {
  const { sites, folder } = await projects(t);
  await writeFile(join(folder, "icon.png"), png);
  const cutOut = "https://v3.fal.media/files/made-up/cut-out.png";
  const fal = provider({ answer: () => ({ image: { url: cutOut, content_type: "image/png" } }) });
  const { call, posts, downloads } = imageTools({ sites, fal });
  assert.deepEqual(await call("image_remove_background", { image: { project: "spring-report", path: "icon.png" }, project: "spring-report", path: "icon-clear.png" }),
    { saved: "icon-clear.png", bytes: png.length, project: "spring-report", url: cutOut, model: backgroundModel });
  assert.deepEqual(posts[0], { url: "https://fal.run/fal-ai/bria/background/remove", headers: { Authorization: `Key ${madeUpKey}`, "Content-Type": "application/json" },
    body: { image_url: `data:image/png;base64,${png.toString("base64")}` } });
  assert.deepEqual(await call("image_remove_background", { image: { url: "https://example.com/icon.png" } }), { url: cutOut, model: "fal-ai/bria/background/remove" });
  assert.deepEqual(posts[1].body, { image_url: "https://example.com/icon.png" });
  assert.deepEqual(downloads.map(item => item.url), [cutOut, cutOut]);
  assert.match((await call("image_remove_background", { image: { url: "https://example.com/icon.png" }, project: "spring-report", path: "icon.webp" })).error, /must end in \.png/);

  const listShaped = imageTools({ fal: provider({ answer: () => ({ images: [{ url: cutOut }] }) }) });
  assert.match((await listShaped.call("image_remove_background", { image: { url: "https://example.com/icon.png" } })).error, /answered without an image/,
    "the list shape the other endpoints use is not this endpoint's answer");
  const single = imageTools({ fal: provider({ answer: () => ({ image: { url: cutOut } }) }) });
  assert.match((await single.call("image_generate", { prompt: "A boat." })).error, /answered without an image/);
  const plain = imageTools({ fal: provider({ answer: () => ({ images: [{ url: "http://v3.fal.media/files/made-up/result.png" }] }) }) });
  assert.match((await plain.call("image_generate", { prompt: "A boat." })).error, /answered without an image/, "only an https result address is accepted");
});

test("with no image key every image tool says how to add one and sends nothing", async () => {
  for (const key of ["", undefined]) {
    const fal = provider();
    const tools = Object.fromEntries(createImageTools({ key, request: fal.request }).map(tool => [tool.name, tool]));
    assert.deepEqual(await tools.image_generate.run({ prompt: "A boat." }), { error: noKey });
    assert.deepEqual(await tools.image_edit.run({ prompt: "Edit.", images: [{ url: "https://example.com/a.png" }] }), { error: noKey });
    assert.deepEqual(await tools.image_remove_background.run({ image: { url: "https://example.com/a.png" } }), { error: noKey });
    assert.deepEqual(await tools.image_generate.run({ prompt: "A boat.", model: "microsoft/mai-image-2.5-pro", seed: 1 }), { error: noKey }, "the missing key is reported before anything else");
    assert.equal(fal.posts.length + fal.downloads.length, 0);
  }
});

test("the daily limit counts every request FAL may have charged for, across the three tools, and starts again on the next local day", async () => {
  let clock = new Date(2026, 11, 1, 9, 0).getTime();
  const recorded = [];
  const fal = provider();
  const { call, posts } = imageTools({ fal, dailyLimit: 3, now: () => clock, ledger: { record: entry => recorded.push(entry) } });
  assert.equal((await call("image_generate", { prompt: "One." })).url, result);
  assert.equal((await call("image_edit", { prompt: "Two.", images: [{ url: "https://example.com/a.png" }] })).url, result);
  assert.match((await call("image_generate", { prompt: "Refused.", model: "microsoft/mai-image-2.5-pro", seed: 1 })).error, /MAI model/, "a refusal is not counted");
  clock += 10 * 3_600_000;
  assert.equal((await call("image_generate", { prompt: "Three.", model: "fal-ai/nano-banana-2" })).url, result);
  assert.deepEqual(await call("image_generate", { prompt: "Four." }), { error: atLimit });
  assert.deepEqual(await call("image_edit", { prompt: "Four.", images: [{ url: "https://example.com/a.png" }] }), { error: atLimit });
  assert.deepEqual(await call("image_remove_background", { image: { url: "https://example.com/a.png" } }), { error: atLimit });
  assert.equal(posts.length, 3, "nothing is sent once the limit is reached");
  assert.deepEqual(recorded, [{ kind: "images", model: "fal-ai/nano-banana-pro" }, { kind: "images", model: "fal-ai/nano-banana-pro/edit" }, { kind: "images", model: "fal-ai/nano-banana-2" }],
    "each image FAL made is recorded once, with its model");
  clock += 6 * 3_600_000;
  assert.equal((await call("image_generate", { prompt: "A new day." })).url, result, "the count is per local day");
  assert.equal(posts.length, 4);

  const turnedAway = imageTools({ fal: provider({ status: 500 }), dailyLimit: 1 });
  for (let attempt = 0; attempt < 3; attempt++) assert.match((await turnedAway.call("image_generate", { prompt: "A boat." })).error, /HTTP 500\)\. Nothing was retried/);
  assert.equal(turnedAway.posts.length, 3, "a request FAL plainly turned away does not use up the day");
  const silent = imageTools({ fal: provider({ fails: new Error("socket hang up") }), dailyLimit: 1 });
  assert.match((await silent.call("image_generate", { prompt: "A boat." })).error, /may or may not have been made and charged for/);
  assert.deepEqual(await silent.call("image_generate", { prompt: "A boat." }), { error: atLimit }, "a request with no answer may have been charged, so it counts");
  assert.equal(silent.posts.length, 1);
  assert.equal(createImageTools({ key: madeUpKey }).length, 3, "the limit defaults to 50 and needs no ledger or site tools");
});

test("a result is saved into the project it is for with exactly the bytes FAL served, under the project's own path and size rules", async t => {
  const { sites, folder } = await projects(t);
  const { call, posts } = imageTools({ sites });
  assert.deepEqual(await call("image_generate", { prompt: "A paper boat on a pond.", project: "spring-report", path: "images/boat.png" }),
    { saved: "images/boat.png", bytes: png.length, project: "spring-report", url: result, model: "fal-ai/nano-banana-pro" });
  assert.ok((await readFile(join(folder, "images", "boat.png"))).equals(png), "the saved file is byte for byte what was downloaded");
  assert.deepEqual((await sites.readBinary("spring-report", "images/boat.png")).bytes, png);

  const before = posts.length;
  for (const [path, pattern] of [["images/boat.jpg", /must end in \.png/], ["../boat.png", /Give a path inside the project/], [".git/boat.png", /\.git folder belongs to git/]]) {
    assert.match((await call("image_generate", { prompt: "A boat.", project: "spring-report", path })).error, pattern);
  }
  assert.match((await call("image_generate", { prompt: "A boat.", project: "no-such-project", path: "boat.png" })).error, /no site project by that name/);
  assert.equal(posts.length, before, "a place the image cannot be saved is refused before FAL is asked");

  assert.deepEqual(await sites.writeBinary("spring-report", "big.png", Buffer.alloc(15_000_001)), { error: "That image is larger than 15 MB." });
  assert.equal(await sites.placeProblem("spring-report", "images/next.png"), null);
  assert.match(await sites.placeProblem("spring-report", "a/../b.png"), /Give a path inside the project/);
  const large = Buffer.concat([png, Buffer.alloc(15_000_000)]);
  const big = await imageTools({ sites, fal: provider({ file: large }) }).call("image_generate", { prompt: "A boat.", project: "spring-report", path: "images/large.png" });
  assert.deepEqual(big, { url: result, model: "fal-ai/nano-banana-pro", warning: "The image was made but not saved: That image is larger than 15 MB." },
    "an image that was paid for is never lost: when it cannot be saved its address still comes back");
  const wrongKind = await imageTools({ sites, fal: provider({ file: jpeg }) }).call("image_generate", { prompt: "A boat.", project: "spring-report", path: "images/other.png" });
  assert.match(wrongKind.warning, /something other than the PNG image asked for/);
  assert.equal(wrongKind.url, result);
  assert.deepEqual((await sites.readBinary("spring-report", "images/other.png")).error, "There is no file at that path.");
});

test("the image key never appears in anything an image tool returns, whatever FAL or the network does", async t => {
  const { sites } = await projects(t);
  const outcomes = [];
  const collect = async (options, name, args) => {
    const tools = imageTools({ sites, ...options });
    const outcome = await tools.call(name, args);
    outcomes.push(outcome);
    return outcome;
  };
  const boat = { prompt: "A paper boat on a pond." };
  assert.equal((await collect({}, "image_generate", { ...boat, project: "spring-report", path: "boat.png" })).saved, "boat.png");
  assert.equal((await collect({}, "image_edit", { prompt: "Edit.", images: [{ project: "spring-report", path: "boat.png" }] })).url, result);
  assert.equal((await collect({ fal: provider({ answer: () => ({ image: { url: result } }) }) }, "image_remove_background", { image: { url: "https://example.com/a.png" } })).url, result);
  for (const status of [400, 401, 403, 422, 429, 500]) assert.match((await collect({ fal: provider({ status }) }, "image_generate", boat)).error, new RegExp(`HTTP ${status}`));
  assert.match((await collect({ fal: provider({ fails: new Error(`request to https://fal.run failed with header Authorization: Key ${madeUpKey}`) }) }, "image_generate", boat)).error, /FAL did not answer/);
  assert.match((await collect({ fal: provider({ answer: () => { throw new Error(`bad body ${madeUpKey}`); } }) }, "image_generate", boat)).error, /answered without an image/);
  assert.match((await collect({ fal: provider({ answer: () => ({ detail: `Invalid key ${madeUpKey}`, images: [] }) }) }, "image_generate", boat)).error, /answered without an image/);
  const lost = provider();
  const plain = lost.request;
  lost.request = async (url, options = {}) => {
    if (options.method === "POST") return plain(url, options);
    throw new Error(`download failed for a request that carried ${madeUpKey}`);
  };
  assert.deepEqual(await collect({ fal: lost }, "image_generate", boat),
    { url: result, model: "fal-ai/nano-banana-pro", warning: "The image was made but could not be downloaded from FAL, so it was not checked or saved. The link may still open." });
  outcomes.push(await createImageTools({ key: madeUpKey, dailyLimit: 1, request: provider().request })[0].run(boat));
  assert.equal(outcomes.length, 14);
  assert.ok(!JSON.stringify(outcomes).includes(madeUpKey), "no result, warning or error carries the key");
  assert.ok(!JSON.stringify(createImageTools({ key: madeUpKey }).map(tool => [tool.name, tool.description, z.toJSONSchema(tool.schema, { io: "input" })])).includes(madeUpKey),
    "what the model is shown of the tools carries no key either");
});
