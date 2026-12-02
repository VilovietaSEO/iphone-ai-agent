import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";
import { attachmentKind, untrustedWordsRule } from "./attachment-kind.mjs";

const pictureLimit = 6 * 1024 * 1024;
const cannotSee = { error: "The picture could not be viewed. Say you could not see it." };

export const jpegDataAddress = jpegBytes => `data:image/jpeg;base64,${jpegBytes.toString("base64")}`;

const viewPictureSchema = z.strictObject({
  message: z.number().int().positive().describe("The message number given in the note about the attachments."),
  item: z.number().int().min(1).max(40).optional().describe("Which attachment of that message. The first when left out."),
  question: z.string().trim().min(3).max(400).describe("What you need to know from the picture."),
});

export function viewPictureTool({ pickAttachment, inScratchFolder, run, askModel, log = () => {} }) {
  return { name: "attachment_view", outsideContent: true, schema: viewPictureSchema,
    description: "Look at a picture the owner texted you and get back what it shows: the scene, the people, any words in it. Use it whenever a text comes with a picture, before you answer, and again with a sharper question when the first look is not enough. It also works for a picture from an earlier message, by that message's number.",
    run: async ({ message, item = 1, question }) => {
      const picture = await pickAttachment(message, item, attachmentKind.picture);
      if (picture.error) return picture;
      return inScratchFolder(async scratchFolder => {
        const jpegPath = join(scratchFolder, "picture.jpg");
        const conversion = await run("/usr/bin/sips", ["-s", "format", "jpeg", "-s", "formatOptions", "80", "-Z", "1568", picture.path, "--out", jpegPath], { timeout: 60_000 });
        const jpegBytes = conversion.code === 0 ? await readFile(jpegPath).catch(() => null) : null;
        if (!jpegBytes?.length || jpegBytes.length > pictureLimit) {
          log("A picture arrived and could not be opened on this Mac.");
          return { error: "The picture could not be opened on this Mac. Say you could not see it and ask for it again." };
        }
        try {
          const description = (await askModel([
            { type: "text", text: `Describe this picture for someone who cannot see it, then answer this: ${question}\n${untrustedWordsRule}` },
            { type: "image_url", image_url: { url: jpegDataAddress(jpegBytes) } }], 90_000)).slice(0, 4000);
          log(description ? "A picture was looked at." : "A picture was sent to the model and nothing came back.");
          return description ? { description } : cannotSee;
        } catch {
          log("A picture could not be looked at: the model request failed.");
          return cannotSee;
        }
      });
    } };
}
