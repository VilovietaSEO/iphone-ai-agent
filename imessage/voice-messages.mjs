import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm, stat } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";

export const voiceModel = "openai/whisper-large-v3-turbo";
export const voiceNote = "[This arrived as a voice message. What follows is the transcription, which can mishear names and numbers.]";
export const voiceUnread = "[A voice message arrived and its words could not be read. Say so in one line and ask for it as a text.]";
export const transcriptionAddress = "https://openrouter.ai/api/v1/audio/transcriptions";

const textLimit = 12_000;
const sendLimit = 15 * 1024 * 1024;
const soundName = /\.(?:caf|m4a|mp3|wav|aac|aiff?|amr|ogg|opus|flac)$/i;
const isRecord = value => value !== null && typeof value === "object" && !Array.isArray(value);
const isSound = ({ uti = "", mime = "", name = "" }) =>
  uti === "com.apple.coreaudio-format" || /audio/i.test(uti) || /^audio\//i.test(mime) || soundName.test(name);
const fromHome = (path, home) => (path === "~" ? home : path.startsWith("~/") ? join(home, path.slice(2)) : path);

export const runProgram = (file, args, { input, signal, timeout = 20_000 } = {}) => new Promise(resolve => {
  const failed = { code: 1, out: Buffer.alloc(0) };
  let child;
  try {
    child = spawn(file, args, { stdio: ["pipe", "pipe", "ignore"], signal, timeout, env: { PATH: "/usr/bin:/bin", HOME: process.env.HOME } });
  } catch {
    resolve(failed);
    return;
  }
  const chunks = [];
  let size = 0;
  child.stdout.on("data", chunk => {
    size += chunk.length;
    if (size <= 8_000_000) chunks.push(chunk);
  });
  child.on("error", () => resolve(failed));
  child.on("close", code => resolve({ code: code ?? 1, out: Buffer.concat(chunks) }));
  child.stdin.on("error", () => {});
  child.stdin.end(input ?? "");
});

const attachmentsOf = id =>
  "select m.is_audio_message, coalesce(a.uti, ''), coalesce(a.mime_type, ''), hex(coalesce(a.filename, '')), hex(coalesce(a.user_info, x'')), " +
  "case when a.rowid is null then 0 else 1 end from message m left join message_attachment_join j on j.message_id = m.rowid " +
  `left join attachment a on a.rowid = j.attachment_id where m.rowid = ${id};`;

function listedSounds(row, home) {
  if (!isRecord(row) || !Array.isArray(row.attachments)) return [];
  return row.attachments.filter(item => isRecord(item) && item.missing !== true && item.is_sticker !== true).map(item => ({
    uti: typeof item.uti === "string" ? item.uti : "", mime: typeof item.mime_type === "string" ? item.mime_type : "",
    name: [item.original_path, item.filename, item.transfer_name].find(value => typeof value === "string" && value) ?? "",
    path: [item.original_path, item.filename].find(value => typeof value === "string" && value) ?? "",
  })).filter(item => item.path && isSound(item)).map(item => fromHome(item.path, home));
}

export function createTranscriber({ key, model = voiceModel, request = fetch, run = runProgram, onUsage } = {}) {
  async function transcribeBytes(sound, format, signal) {
    if (!sound.length || sound.length > sendLimit) return null;
    const limit = AbortSignal.timeout(120_000);
    const response = await request(transcriptionAddress, {
      method: "POST", redirect: "error",
      headers: { authorization: "Bearer " + key, "content-type": "application/json" },
      signal: signal ? AbortSignal.any([signal, limit]) : limit,
      body: JSON.stringify({ model, input_audio: { data: Buffer.from(sound).toString("base64"), format } }),
    });
    if (response?.ok !== true) return null;
    const body = await response.json();
    if (isRecord(body?.usage)) onUsage?.(body.usage);
    return typeof body?.text === "string" && body.text.trim() ? body.text.trim() : null;
  }
  async function transcribe(path, signal) {
    const folder = await mkdtemp(join(tmpdir(), "aa-voice-"));
    try {
      const made = join(folder, "voice.m4a");
      const converted = await run("/usr/bin/afconvert", ["-f", "m4af", "-d", "aac", "-b", "32000", "-c", "1", path, made], { signal, timeout: 60_000 });
      if (converted.code !== 0) return null;
      return await transcribeBytes(await readFile(made), "m4a", signal);
    } finally {
      await rm(folder, { recursive: true, force: true });
    }
  }
  return Object.assign(transcribe, { bytes: transcribeBytes });
}

export function createVoiceMessages({
  database, home = homedir(), run = runProgram, transcribe, tries = 3, pause = 600, fileTries = 6,
  wait = ms => new Promise(resolve => setTimeout(resolve, ms)), log = () => {}, missingOpenRouterKey = false,
} = {}) {
  const place = database ?? join(home, "Library/Messages/chat.db");

  async function lookup(id, signal) {
    if (!Number.isSafeInteger(id) || id <= 0) return null;
    const found = await run("/usr/bin/sqlite3", ["-readonly", place, attachmentsOf(id)], { signal });
    if (found.code !== 0) return null;
    const rows = found.out.toString("utf8").split("\n").filter(Boolean).map(line => line.split("|"));
    if (!rows.length || rows.some(fields => fields.length !== 6)) return null;
    const attachments = rows.filter(fields => fields[5] === "1").map(([, uti, mime, name, info]) => ({
      uti, mime, name: Buffer.from(name, "hex").toString("utf8"), info: Buffer.from(info, "hex"),
    }));
    const sounds = attachments.filter(isSound);
    const voice = rows[0][0] === "1" || sounds.length > 0;
    return { voice, attachments: attachments.length, sounds: (voice && !sounds.length ? attachments : sounds) };
  }

  async function appleWords(info, signal) {
    if (!info.length) return null;
    const read = await run("/usr/bin/plutil", ["-extract", "audio-transcription", "raw", "-o", "-", "-"], { input: info, signal });
    const words = read.code === 0 ? read.out.toString("utf8").trim() : "";
    return words || null;
  }

  async function present(paths) {
    for (let attempt = 0; attempt < fileTries; attempt += 1) {
      if (attempt) await wait(1_000);
      for (const path of paths) {
        if (await stat(path).then(found => found.isFile() && found.size > 0, () => false)) return path;
      }
    }
    return null;
  }

  async function find(row, { signal } = {}) {
    const listed = listedSounds(row, home);
    let found = null;
    for (let attempt = 0; attempt < tries; attempt += 1) {
      if (attempt) await wait(pause);
      if (signal?.aborted) return null;
      found = await lookup(row?.id, signal);
      if (found === null) break;
      if (found.voice) {
        for (const sound of found.sounds) {
          const words = await appleWords(sound.info, signal);
          if (words) return { text: async () => say(words, "Apple's transcription") };
        }
      } else if (found.attachments > 0 && !listed.length) {
        return null;
      }
    }
    if (!found?.voice && !listed.length) return null;
    const paths = [...new Set([...(found?.sounds ?? []).map(sound => fromHome(sound.name, home)).filter(Boolean), ...listed])];
    return {
      async text() {
        if (!transcribe) {
          if (missingOpenRouterKey) return "[A voice message arrived and its words could not be read because no OpenRouter key is configured. Say so in one line and ask for it as a text.]";
          log("A voice message arrived without a transcription, and transcribing is off.");
          return voiceUnread;
        }
        const path = await present(paths);
        const words = path ? await transcribe(path, signal).catch(() => null) : null;
        if (words) return say(words, "its own transcription");
        log("A voice message arrived and could not be transcribed.");
        return voiceUnread;
      },
    };
  }

  function say(words, source) {
    log(`A voice message was read from ${source}.`);
    const kept = words.length <= textLimit ? words : `${words.slice(0, textLimit)}\n[The runtime cut this transcription off here at 12,000 characters.]`;
    return `${voiceNote}\n${kept}`;
  }

  return { find };
}
