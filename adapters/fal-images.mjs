import { z } from "zod";

const endpoint = "https://fal.run/";
export const generateModels = ["fal-ai/nano-banana-pro", "fal-ai/nano-banana-2", "microsoft/mai-image-2.5-pro", "xai/grok-imagine-image/quality/text-to-image"];
export const editModels = ["fal-ai/nano-banana-pro/edit", "xai/grok-imagine-image/quality/edit", "microsoft/mai-image-2.5-pro/edit"];
export const backgroundModel = "fal-ai/bria/background/remove";
const nano = ["fal-ai/nano-banana-pro", "fal-ai/nano-banana-2"];
const usualRatios = ["auto", "21:9", "16:9", "3:2", "4:3", "5:4", "1:1", "4:5", "3:4", "2:3", "9:16"];
const maiRatios = ["auto", "1:1", "4:3", "3:4", "16:9", "9:16", "3:2", "2:3"];
const grokRatios = ["2:1", "20:9", "19.5:9", "16:9", "4:3", "3:2", "1:1", "2:3", "3:4", "9:16", "9:19.5", "9:20", "1:2"];
const allRatios = [...new Set([...usualRatios, ...grokRatios])].sort();
const modes = ["controlled-edit", "multi-reference-composition", "reference-conditioned-scene"];
const roles = ["source-asset", "prepared-edit-input", "treatment-reference", "identity-reference"];
const endings = { png: [".png"], jpeg: [".jpg", ".jpeg"], webp: [".webp"] };
const mostDownload = 25_000_000;
const pngStart = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

const noKey = "No image key is set. Alex can text you his FAL key and you save it as FAL_KEY; a key is made at fal.ai.";
const limitReached = "That is the daily limit for generated images. Alex can raise EA_IMAGE_DAILY_LIMIT in the settings file.";
const noSites = "The site tools are switched off, so an image cannot be saved into or read from a project. Use https addresses and leave out the project and path.";
const badRatio = "That model does not take that aspect ratio.";
const unanswered = "FAL did not answer, so the image may or may not have been made and charged for. Nothing was retried. Tell Alex before trying again.";
const noImage = "FAL answered without an image. It may still have charged for the request. Nothing was retried. Tell Alex before trying again.";
const notFetched = "The image was made but could not be downloaded from FAL, so it was not checked or saved. The link may still open.";

const formatOf = data => (data.length > 12 && data.subarray(0, 8).equals(pngStart) ? "png"
  : data.length > 12 && data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff ? "jpeg"
  : data.length > 12 && data.toString("latin1", 0, 4) === "RIFF" && data.toString("latin1", 8, 12) === "WEBP" ? "webp" : null);

const takesRatio = (model, ratio) => (model.startsWith("microsoft/") ? maiRatios
  : model.startsWith("xai/") ? [...grokRatios, ...(model.endsWith("/edit") ? ["auto"] : [])] : usualRatios).includes(ratio);

function publicAddress(given) {
  let address;
  try { address = new URL(given); } catch { return null; }
  const open = address.protocol === "https:" && !address.username && !address.password && address.hostname.includes(".") && !/^[\d.]+$|^\[/.test(address.hostname);
  return open ? address.href : null;
}

export function generatePayload({ prompt, model = generateModels[0], aspectRatio = "1:1", resolution, seed }) {
  const words = String(prompt ?? "").trim();
  if (!words) return { error: "Give the prompt for the image." };
  if (words.length > 6000) return { error: "A prompt is at most 6000 characters." };
  if (!generateModels.includes(model)) return { error: `That model is not one this tool can call. Use one of: ${generateModels.join(", ")}.` };
  if (!takesRatio(model, aspectRatio)) return { error: badRatio };
  const size = resolution ?? "2K";
  const payload = { prompt: words, aspect_ratio: aspectRatio, num_images: 1, output_format: "png" };
  if (nano.includes(model)) return { model, payload: { ...payload, resolution: size, safety_tolerance: "4", limit_generations: true, ...(seed === undefined ? {} : { seed }) } };
  if (model.startsWith("xai/")) {
    if (size === "4K" || seed !== undefined) return { error: "The Grok model makes 1K or 2K images and takes no seed." };
    return { model, payload: { ...payload, resolution: size.toLowerCase() } };
  }
  if (seed !== undefined || resolution !== undefined) return { error: "The MAI model takes no seed and no resolution. Leave both out." };
  return { model, payload };
}

export function editPayload({ prompt, model = editModels[0], mode = "controlled-edit", aspectRatio = "1:1", resolution, outputFormat = "png", images, addresses }) {
  const words = String(prompt ?? "").trim();
  if (!words) return { error: "Give the prompt for the edit." };
  if (words.length > 6000) return { error: "A prompt is at most 6000 characters." };
  if (!editModels.includes(model)) return { error: `That model is not one this tool can call. Use one of: ${editModels.join(", ")}.` };
  const count = images.length;
  const given = images.map(image => image.role).filter(Boolean);
  if (mode === "controlled-edit" && count !== 1) return { error: "A controlled edit takes exactly one prepared image." };
  if (mode === "multi-reference-composition" && count < 2) return { error: "A multi-reference composition takes at least two images." };
  if (model.startsWith("microsoft/") && count !== 1) return { error: "The MAI edit model takes exactly one image." };
  if (model.startsWith("xai/") && count > 3) return { error: "The Grok edit model takes at most three images." };
  if (given.length && given.length !== count) return { error: "Give a role for every image, in the same order, or for none." };
  if (mode === "reference-conditioned-scene" && !given.includes("treatment-reference")) return { error: "A reference-conditioned scene needs an image with the treatment-reference role." };
  if (mode === "controlled-edit" && given.length && given[0] !== "prepared-edit-input") return { error: "The image of a controlled edit has the prepared-edit-input role." };
  if (!takesRatio(model, aspectRatio)) return { error: badRatio };
  const size = resolution ?? "2K";
  if (model.startsWith("xai/") && size === "4K") return { error: "The Grok edit model makes 1K or 2K images." };
  if (model.startsWith("microsoft/") && resolution !== undefined) return { error: "The MAI edit model takes no resolution. Leave it out." };
  if (!addresses) return { model };
  const common = { prompt: words, aspect_ratio: aspectRatio, num_images: 1, output_format: outputFormat };
  return { model, payload: model.startsWith("fal-ai/") ? { ...common, image_urls: addresses, resolution: size, safety_tolerance: "4", limit_generations: true }
    : model.startsWith("xai/") ? { ...common, image_urls: addresses, resolution: size.toLowerCase() } : { ...common, image_url: addresses[0] } };
}

export function createImageTools({ key, credentials, sites, request = fetch, ledger, dailyLimit = 50, now = Date.now }) {
  const keyNow = () => credentials?.value("FAL_KEY") || key;
  const made = { day: "", count: 0 };
  const today = () => {
    const at = new Date(now());
    return `${at.getFullYear()}-${at.getMonth() + 1}-${at.getDate()}`;
  };
  const madeToday = () => {
    if (made.day !== today()) Object.assign(made, { day: today(), count: 0 });
    return made.count;
  };
  const closed = () => (!keyNow() ? { error: noKey } : madeToday() >= dailyLimit ? { error: limitReached } : null);

  async function destination(project, path, format) {
    if (project === undefined && path === undefined) return {};
    if (project === undefined || path === undefined) return { error: "Give both the project and the path to save the image, or neither to get a link only." };
    if (!sites) return { error: noSites };
    if (!endings[format].some(ending => path.toLowerCase().endsWith(ending))) return { error: `The path must end in ${endings[format].join(" or ")} to match the image.` };
    const problem = await sites.placeProblem(project, path);
    return problem ? { error: problem } : { project, path };
  }

  async function source(image) {
    if (image.url !== undefined && image.project === undefined && image.path === undefined) {
      const address = publicAddress(image.url);
      return address ? { address } : { error: "A source image's address must start with https:// and name a public site." };
    }
    if (image.url !== undefined || image.project === undefined || image.path === undefined) return { error: "Give each source image as an https address, or as a project and a path, not both." };
    if (!sites) return { error: noSites };
    const held = await sites.readBinary(image.project, image.path);
    if (held.error) return held;
    const format = formatOf(held.bytes);
    return format ? { address: `data:image/${format};base64,${held.bytes.toString("base64")}` } : { error: "That file is not a PNG, JPEG or WebP image." };
  }

  async function fetched(url) {
    try {
      const response = await request(url, { redirect: "follow", signal: AbortSignal.timeout(300_000) });
      if (!response.ok || (response.url && !response.url.startsWith("https://"))) return null;
      if (Number(response.headers?.get("content-length") ?? 0) > mostDownload) return null;
      const data = Buffer.from(await response.arrayBuffer());
      return data.length > mostDownload ? null : data;
    } catch { return null; }
  }

  async function produce({ model, payload, format, single = false, save }) {
    const shut = closed();
    if (shut) return shut;
    const day = made.day;
    made.count += 1;
    let response;
    try {
      response = await request(endpoint + model, { method: "POST", headers: { Authorization: `Key ${keyNow()}`, "Content-Type": "application/json" },
        body: JSON.stringify(payload), signal: AbortSignal.timeout(300_000) });
    } catch { return { error: unanswered }; }
    if (!response.ok) {
      if (made.day === day) made.count -= 1;
      const status = Number.isInteger(response.status) ? response.status : 0;
      return { error: status === 401 || status === 403 ? `FAL refused the request (HTTP ${status}). The key in FAL_KEY may be wrong, or the FAL account may be out of credit.`
        : status === 422 ? "FAL did not accept that request (HTTP 422). Check the prompt, the model and its options. Nothing was retried."
          : `FAL could not make the image (HTTP ${status}). Nothing was retried.` };
    }
    let result;
    try { result = await response.json(); } catch { return { error: noImage }; }
    const image = single ? result?.image : Array.isArray(result?.images) ? result.images[0] : null;
    const url = typeof image?.url === "string" && publicAddress(image.url) ? image.url : null;
    if (!url) return { error: noImage };
    ledger?.record({ kind: "images", model });
    const data = await fetched(url);
    if (!data) return { url, model, warning: notFetched };
    if (formatOf(data) !== format) return { url, model, warning: `FAL returned something other than the ${format.toUpperCase()} image asked for, so it was not saved. Look at the link before using it.` };
    if (!save.project) return { url, model };
    const kept = await sites.writeBinary(save.project, save.path, data);
    return kept.error ? { url, model, warning: `The image was made but not saved: ${kept.error}` } : { saved: save.path, bytes: kept.bytes, project: save.project, url, model };
  }

  const project = z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).max(48).optional().describe("The artifact or site project to save the image into. Leave out, with path, to get a link only.");
  const path = z.string().min(1).max(200).optional().describe("Where in that project to save it, such as images/cover.png. Its ending must match the image's format.");
  const prompt = z.string().trim().min(1).max(6000);
  const aspectRatio = z.enum(allRatios).optional().describe("The default is 1:1. The Nano Banana models take auto, 21:9, 16:9, 3:2, 4:3, 5:4, 1:1, 4:5, 3:4, 2:3 and 9:16; MAI takes auto, 1:1, 4:3, 3:4, 16:9, 9:16, 3:2 and 2:3; Grok takes 2:1, 20:9, 19.5:9, 16:9, 4:3, 3:2, 1:1, 2:3, 3:4, 9:16, 9:19.5, 9:20 and 1:2, and auto when editing.");
  const resolution = z.enum(["1K", "2K", "4K"]).optional();
  const sourceImage = {
    url: z.string().min(12).max(2000).optional().describe("The image's https address, such as the address an earlier image tool returned."),
    project: z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).max(48).optional().describe("The project that holds the image file, given with path in place of url."),
    path: z.string().min(1).max(200).optional().describe("The image file's path inside that project: a PNG, JPEG or WebP of at most 15 MB."),
  };
  const costs = "Each call costs Alex money at FAL's price and is sent once, never retried.";
  const returns = "Returns the image's https address, which view_image can look at and which can be texted as a link, and the saved path and size when a project and path were given.";

  return [
    { name: "image_generate",
      schema: z.strictObject({ prompt: prompt.describe("The whole composed prompt, at most 6000 characters."),
        model: z.enum(generateModels).optional().describe("The default is fal-ai/nano-banana-pro."), aspectRatio,
        resolution: resolution.describe("The default is 2K for the Nano Banana and Grok models. Grok makes 1K or 2K only. Leave it out for MAI."),
        seed: z.number().int().optional().describe("Only the Nano Banana models take a seed."), project, path }),
      description: `Make one new PNG image from a prompt through FAL. ${costs} ${returns}`,
      run: async ({ project: name, path: given, ...asked }) => {
        const shut = closed();
        if (shut) return shut;
        const built = generatePayload(asked);
        if (built.error) return built;
        const save = await destination(name, given, "png");
        if (save.error) return save;
        return produce({ ...built, format: "png", save });
      } },
    { name: "image_edit",
      schema: z.strictObject({ prompt: prompt.describe("What to change or compose, and what must stay as it is, at most 6000 characters."),
        images: z.array(z.strictObject({ ...sourceImage, role: z.enum(roles).optional().describe("What this image is for. Give a role for every image or for none.") })).min(1).max(8)
          .describe("The source images, each an https address or a file already in a project."),
        model: z.enum(editModels).optional().describe("The default is fal-ai/nano-banana-pro/edit. Grok takes at most three images; MAI takes exactly one."),
        mode: z.enum(modes).optional().describe("controlled-edit, the default, changes one prepared image. multi-reference-composition joins two or more source images. reference-conditioned-scene makes a new scene from references and needs a treatment-reference role."),
        aspectRatio, resolution: resolution.describe("The default is 2K for the Nano Banana and Grok models. Grok makes 1K or 2K only. Leave it out for MAI."),
        outputFormat: z.enum(["png", "jpeg", "webp"]).optional().describe("The default is png."), project, path }),
      description: `Edit one image, join several, or make a new scene from reference images through FAL. ${costs} ${returns}`,
      run: async ({ project: name, path: given, images, outputFormat = "png", ...asked }) => {
        const shut = closed();
        if (shut) return shut;
        const checked = editPayload({ ...asked, outputFormat, images });
        if (checked.error) return checked;
        const save = await destination(name, given, outputFormat);
        if (save.error) return save;
        const addresses = [];
        for (const image of images) {
          const found = await source(image);
          if (found.error) return found;
          addresses.push(found.address);
        }
        return produce({ ...editPayload({ ...asked, outputFormat, images, addresses }), format: outputFormat, save });
      } },
    { name: "image_remove_background",
      schema: z.strictObject({ image: z.strictObject(sourceImage).describe("The image to cut out, as an https address or a file already in a project."), project, path }),
      description: `Remove the background from one image through FAL and get back a PNG with a transparent background. ${costs} ${returns}`,
      run: async ({ image, project: name, path: given }) => {
        const shut = closed();
        if (shut) return shut;
        const save = await destination(name, given, "png");
        if (save.error) return save;
        const found = await source(image);
        if (found.error) return found;
        return produce({ model: backgroundModel, payload: { image_url: found.address }, format: "png", single: true, save });
      } },
  ];
}
