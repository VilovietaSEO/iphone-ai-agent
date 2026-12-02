import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import { fanOut } from "../fan-out.mjs";
import { attachmentKind, untrustedWordsRule } from "./attachment-kind.mjs";
import { jpegDataAddress } from "./view-picture.mjs";

const framesLimit = 40 * 1024 * 1024;
const framesPerRequest = 4;
const requestsAtOnce = 50;
const bundledFrameHelper = fileURLToPath(new URL("./video-frames/video-frames", import.meta.url));
const bundledFrameHelperSource = fileURLToPath(new URL("./video-frames/video-frames.swift", import.meta.url));
const cannotOpen = { error: "The video could not be opened on this Mac. Say you could not watch it." };
const cannotWatch = { error: "The video could not be watched. Say you could not watch it." };

export const videoFrameListingSchema = z.object({
  seconds: z.number().positive(),
  every: z.number().positive(),
  sound: z.boolean(),
  frames: z.array(z.object({ name: z.string().regex(/^frame-\d{3}\.jpg$/), at: z.number().min(0) })).min(1).max(240),
});

const watchVideoSchema = z.strictObject({
  message: z.number().int().positive().describe("The message number given in the note about the attachments."),
  item: z.number().int().min(1).max(40).optional().describe("Which attachment of that message. The first when left out."),
  question: z.string().trim().min(3).max(600).describe("What you need to know from the video."),
  everySeconds: z.number().min(1).max(30).optional().describe("Seconds between the frames you are shown. Two when left out. A long video is spread out so the whole of it is covered."),
  maxFrames: z.number().int().min(1).max(120).optional().describe("The most frames to look at. Sixty when left out. Each frame is a picture the model reads, so more frames cost more."),
});

const timeSpan = frameGroup => (frameGroup.length > 1 ? `${frameGroup[0].at}s to ${frameGroup.at(-1).at}s` : `${frameGroup[0].at}s`);

export function watchVideoTool({ pickAttachment, inScratchFolder, run, askModel, transcribe, wait, log = () => {},
  frameHelper = bundledFrameHelper, frameHelperSource = bundledFrameHelperSource }) {
  async function extractFrames(videoPath, scratchFolder, everySeconds, maxFrames) {
    const helperArguments = [videoPath, scratchFolder, String(everySeconds), String(maxFrames), "768"];
    const listed = async helperRun => videoFrameListingSchema.safeParse(await Promise.resolve(helperRun).then(finished => JSON.parse(finished.out.toString("utf8"))).catch(() => null));
    let frameListing = await listed(run(frameHelper, helperArguments, { timeout: 180_000 }));
    if (!frameListing.success) frameListing = await listed(run("/usr/bin/swift", [frameHelperSource, ...helperArguments], { timeout: 300_000 }));
    if (!frameListing.success) return null;
    const frames = [];
    let totalBytes = 0;
    for (const listedFrame of frameListing.data.frames) {
      const jpegBytes = await readFile(join(scratchFolder, listedFrame.name)).catch(() => null);
      if (!jpegBytes?.length || totalBytes + jpegBytes.length > framesLimit) continue;
      totalBytes += jpegBytes.length;
      frames.push({ at: listedFrame.at, jpegBytes });
    }
    return frames.length ? { ...frameListing.data, frames } : null;
  }

  return { name: "video_watch", outsideContent: true, schema: watchVideoSchema,
    description: "Watch a video the owner texted you. It takes a frame every two seconds on this Mac, looks at all of them at the same time in parallel requests, transcribes what is said in it, and returns what happens and when, with an answer to your question. It takes about as long as one request however long the video is. Use it whenever a text comes with a video, before you answer. For a video on the web, such as YouTube or an ad, use the video tools in search_tools instead.",
    run: async ({ message, item = 1, question, everySeconds = 2, maxFrames = 60 }) => {
      const video = await pickAttachment(message, item, attachmentKind.video);
      if (video.error) return video;
      return inScratchFolder(async scratchFolder => {
        const sampledVideo = await extractFrames(video.path, scratchFolder, everySeconds, maxFrames);
        if (!sampledVideo) {
          log("A video arrived and its frames could not be read.");
          return cannotOpen;
        }
        const { frames, seconds, every, sound } = sampledVideo;
        const transcribing = sound && transcribe ? transcribe(video.path).catch(() => null) : Promise.resolve(null);
        const frameGroups = [];
        for (let from = 0; from < frames.length; from += framesPerRequest) frameGroups.push(frames.slice(from, from + framesPerRequest));
        const groupOutcomes = await fanOut(frameGroups, async frameGroup => {
          const groupDescription = await askModel([
            { type: "text", text: `These are ${frameGroup.length === 1 ? "one frame" : `${frameGroup.length} frames in order`} from ${timeSpan(frameGroup)} of a ${seconds}-second video, each after its time. ` +
              `Say plainly what is shown and what changes, with the times, and copy out anything written on screen. It will be combined with notes on the rest of the video to answer this: ${question}\n${untrustedWordsRule}` },
            ...frameGroup.flatMap(frame => [{ type: "text", text: `${frame.at}s` }, { type: "image_url", image_url: { url: jpegDataAddress(frame.jpegBytes) } }]),
          ], 90_000);
          if (!groupDescription) throw new Error("No description came back.");
          return groupDescription.slice(0, 2500);
        }, { atOnce: requestsAtOnce, tries: 3, wait });
        const groupNotes = groupOutcomes.map((outcome, index) => (outcome.value ? `[${timeSpan(frameGroups[index])}] ${outcome.value}` : null)).filter(Boolean);
        const unseenSpans = groupOutcomes.map((outcome, index) => (outcome.value ? null : timeSpan(frameGroups[index]))).filter(Boolean);
        if (!groupNotes.length) {
          log("A video arrived and none of its frames could be read by the model.");
          return cannotWatch;
        }
        const transcription = await transcribing;
        const spokenWords = transcription ? `What is said in it, from a transcription that can mishear names and numbers:\n${transcription.slice(0, 8000)}`
          : sound ? "It has sound, which was not transcribed." : "It has no sound.";
        const unseenNote = unseenSpans.length ? `\nThese parts could not be looked at: ${unseenSpans.join(", ")}. Say so if it matters to the answer.` : "";
        const combinedNotes = `Notes on a ${seconds}-second video, made from frames about ${every} seconds apart, in order:\n${groupNotes.join("\n")}${unseenNote}\n\n${spokenWords}\n\n` +
          `Say what happens in it and when, including anything written on screen, then answer this: ${question}\n${untrustedWordsRule}`;
        const [combinedOutcome] = await fanOut([combinedNotes], async notesText => {
          const videoAnalysis = await askModel([{ type: "text", text: notesText }], 120_000);
          if (!videoAnalysis) throw new Error("No answer came back.");
          return videoAnalysis.slice(0, 8000);
        }, { tries: 3, wait });
        log(`A video was watched: ${frames.length} frames in ${frameGroups.length} requests at once${unseenSpans.length ? `, ${unseenSpans.length} of them unread` : ""}.`);
        return { seconds, frames: frames.length, secondsApart: every, requests: frameGroups.length, ...(unseenSpans.length ? { partsNotSeen: unseenSpans } : {}),
          ...(transcription ? { said: transcription.slice(0, 4000) } : {}), analysis: combinedOutcome.value ?? groupNotes.join("\n").slice(0, 8000) };
      });
    } };
}
