import { mkdtemp, rm, stat } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { attachmentKind } from "./attachment-kind.mjs";
import { viewPictureTool } from "./view-picture.mjs";
import { runProgram } from "./voice-messages.mjs";
import { watchVideoTool } from "./watch-video.mjs";

const placeholder = "￼";
const pictureName = /\.(?:heic|heif|jpe?g|png|gif|webp|tiff?|bmp)$/i;
const videoName = /\.(?:mov|mp4|m4v|3gp)$/i;
const ownerNumber = /^\+[1-9][0-9]{7,14}$/;
const fromHome = (path, home) => (path === "~" ? home : path.startsWith("~/") ? join(home, path.slice(2)) : path);
const kindOf = ({ uti, mime, name }) => (/^image\//i.test(mime) || /image|heic|jpeg|png|gif/i.test(uti) || pictureName.test(name) ? attachmentKind.picture
  : /^video\//i.test(mime) || /movie|video|mpeg-4|quicktime/i.test(uti) || videoName.test(name) ? attachmentKind.video : null);
const counted = (attachments, kind) => {
  const number = attachments.filter(attachment => attachment.kind === kind).length;
  return number ? `${number} ${kind}${number === 1 ? "" : "s"}` : "";
};

const ownerAttachmentsQuery = (messageId, owner) =>
  "select coalesce(a.uti, ''), coalesce(a.mime_type, ''), hex(coalesce(a.filename, '')), hex(coalesce(a.transfer_name, '')) " +
  "from message m join handle h on h.rowid = m.handle_id join message_attachment_join j on j.message_id = m.rowid " +
  `join attachment a on a.rowid = j.attachment_id where m.rowid = ${messageId} and m.is_from_me = 0 and h.id = '${owner}' order by a.rowid;`;

export const mediaNote = (messageId, attachments, hasWords) => {
  const summary = [counted(attachments, attachmentKind.picture), counted(attachments, attachmentKind.video)].filter(Boolean).join(" and ");
  const numbered = attachments.map((attachment, index) => `${index + 1} ${attachment.kind}`).join(", ");
  return `[This text came with ${summary}${hasWords ? "" : " and no words"}. In message ${messageId} they are: ${numbered}. ` +
    "Look before you answer: attachment_view shows you a picture and video_watch plays a video.]";
};

export function createMedia({
  owner, database, home = homedir(), run = runProgram, transcribe, tries = 4, pause = 700, fileTries = 8,
  wait = ms => new Promise(resolve => setTimeout(resolve, ms)), log = () => {}, frameHelper, frameHelperSource,
} = {}) {
  if (!ownerNumber.test(owner ?? "")) throw new Error("Invalid assistant owner number.");
  const messagesDatabase = database ?? join(home, "Library/Messages/chat.db");

  async function ownerAttachments(messageId, signal) {
    if (!Number.isSafeInteger(messageId) || messageId <= 0) return null;
    const queried = await run("/usr/bin/sqlite3", ["-readonly", messagesDatabase, ownerAttachmentsQuery(messageId, owner)], { signal });
    if (queried.code !== 0) return null;
    const attachmentRows = queried.out.toString("utf8").split("\n").filter(Boolean).map(line => line.split("|")).filter(fields => fields.length === 4);
    const viewable = attachmentRows
      .map(([uti, mime, path, name]) => ({ uti, mime, path: fromHome(Buffer.from(path, "hex").toString("utf8"), home), name: Buffer.from(name, "hex").toString("utf8") }))
      .map(attachment => ({ ...attachment, kind: kindOf({ ...attachment, name: attachment.name || attachment.path }) }))
      .filter(attachment => attachment.kind && attachment.path);
    return { viewable, listed: attachmentRows.length };
  }

  async function find(watchEvent, ownerWords = "", { signal } = {}) {
    const hinted = !ownerWords || (typeof watchEvent?.text === "string" && watchEvent.text.includes(placeholder)) ||
      (Array.isArray(watchEvent?.attachments) && watchEvent.attachments.length > 0);
    let viewable = [];
    for (let attempt = 0; attempt < (hinted ? tries : 1); attempt += 1) {
      if (attempt) await wait(pause);
      if (signal?.aborted) return null;
      const ownerMessage = await ownerAttachments(watchEvent?.id, signal);
      viewable = ownerMessage?.viewable ?? [];
      if (viewable.length || ownerMessage?.listed) break;
    }
    if (!viewable.length) return null;
    log(`A text arrived with ${viewable.length === 1 ? "an attachment" : `${viewable.length} attachments`} the assistant can look at.`);
    return { text: async () => `${ownerWords}${ownerWords ? "\n\n" : ""}${mediaNote(watchEvent.id, viewable, Boolean(ownerWords))}` };
  }

  async function arrived(path) {
    for (let attempt = 0; attempt < fileTries; attempt += 1) {
      if (attempt) await wait(1_000);
      if (await stat(path).then(file => file.isFile() && file.size > 0, () => false)) return true;
    }
    return false;
  }

  async function pickAttachment(messageId, position, kind) {
    const ownerMessage = await ownerAttachments(messageId);
    if (ownerMessage === null) return { error: "The Messages database could not be read, so the attachment is out of reach." };
    const { viewable } = ownerMessage;
    const attachment = viewable[position - 1];
    if (!attachment) return { error: viewable.length ? `That message has ${viewable.length} attachment${viewable.length === 1 ? "" : "s"} to look at. Choose one of them.` : "That message has no picture or video from the owner." };
    if (attachment.kind !== kind) return { error: kind === attachmentKind.picture ? "That one is a video. Play it with video_watch." : "That one is a picture. Look at it with attachment_view." };
    if (!await arrived(attachment.path)) return { error: "The file has not finished arriving on this Mac. Try again in a moment, or ask for it to be sent again." };
    return attachment;
  }

  async function inScratchFolder(work) {
    const scratchFolder = await mkdtemp(join(tmpdir(), "aa-media-"));
    try { return await work(scratchFolder); } finally { await rm(scratchFolder, { recursive: true, force: true }); }
  }

  function tools({ complete }) {
    const askModel = async (content, timeoutMs) => {
      const reply = await complete([{ role: "user", content }], [], { signal: AbortSignal.timeout(timeoutMs) });
      return String(reply?.content ?? "").trim();
    };
    return [
      viewPictureTool({ pickAttachment, inScratchFolder, run, askModel, log }),
      watchVideoTool({ pickAttachment, inScratchFolder, run, askModel, transcribe, wait, log, frameHelper, frameHelperSource }),
    ];
  }

  return { find, tools, ownerAttachments };
}
