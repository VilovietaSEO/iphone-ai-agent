const transcriptByteLimit = 600_000;
const unavailable = "The Zoom transcript is unavailable.";
const tooLarge = "The Zoom transcript exceeds the download size limit.";
const providerHost = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)*zoom\.(?:us|com)$/;
const transcriptMark = /^(?:transcript|vtt)$/i;
const envelopeFields = ["structuredContent", "result", "content", "data"];

function zoomUrl(value) {
  if (typeof value !== "string" || !value || value.length > 16_000) return null;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password && !url.port && providerHost.test(url.hostname)
      ? url.href : null;
  } catch {
    return null;
  }
}

function transcriptUrl(found) {
  let remaining = 128;
  function find(value, depth = 0, transcriptFile = false) {
    if (remaining-- <= 0 || depth > 8 || value === undefined || value === null) return null;
    if (typeof value === "string") {
      if (value.length > transcriptByteLimit) return null;
      try { return find(JSON.parse(value), depth + 1, transcriptFile); } catch { return null; }
    }
    if (Array.isArray(value)) {
      for (const item of value) {
        if (remaining <= 0) break;
        const url = find(item, depth + 1, transcriptFile);
        if (url) return url;
      }
      return null;
    }
    if (typeof value !== "object" || value.isError === true || value.ok === false) return null;
    if (value.type === "text") return find(value.text, depth + 1, transcriptFile);
    const explicit = zoomUrl(value.transcript_download_url ?? value.transcriptDownloadUrl);
    if (explicit) return explicit;
    const marked = [value.file_type, value.file_extension].some(field => typeof field === "string" && transcriptMark.test(field));
    if (transcriptFile || marked) {
      const url = zoomUrl(value.download_url ?? value.downloadUrl);
      if (url) return url;
    }
    // Only descend into known result envelopes and explicitly named recording metadata.
    for (const field of envelopeFields) {
      if (value[field] === undefined) continue;
      const url = find(value[field], depth + 1, transcriptFile);
      if (url) return url;
    }
    const files = value.transcript_files ?? value.transcriptFiles;
    const recordings = value.recording_files ?? value.recordingFiles;
    return (files === undefined ? null : find(files, depth + 1, true)) ??
      (value.transcript === undefined ? null : find(value.transcript, depth + 1, true)) ??
      (recordings === undefined ? null : find(recordings, depth + 1));
  }
  return find(found);
}

const timestamp = "(?:[0-9]{2,}:)?[0-5][0-9]:[0-5][0-9]\\.[0-9]{3}";
const cueTiming = new RegExp("^(" + timestamp + ")[ \\t]+-->[ \\t]+(" + timestamp + ")(?:[ \\t]+([^\\n]*))?$");
const seconds = value => value.split(":").reduce((time, part) => time * 60 + Number(part), 0);
const percentage = value => /^[0-9]+(?:\.[0-9]+)?%$/.test(value) && Number(value.slice(0, -1)) <= 100;

function alignedSetting(value, validOffset, alignments) {
  const [offset, alignment, extra] = value.split(",");
  return extra === undefined && validOffset(offset) && (alignment === undefined || alignments.includes(alignment));
}

const cueSettings = new Map([
  ["vertical", value => value === "rl" || value === "lr"],
  ["line", value => alignedSetting(value, offset => /^-?[0-9]+$/.test(offset) || percentage(offset), ["start", "center", "end"])],
  ["position", value => alignedSetting(value, percentage, ["line-left", "center", "line-right"])],
  ["size", percentage],
  ["align", value => ["start", "center", "end", "left", "right"].includes(value)],
  ["region", value => /^[^ \t\f\r\n]+$/.test(value)],
]);

function validCueSettings(tail = "") {
  if (tail.includes("-->")) return false;
  const seen = new Set();
  for (const setting of tail.split(/[ \t]+/)) {
    if (!setting) continue;
    const separator = setting.indexOf(":");
    const name = setting.slice(0, separator);
    if (separator < 0 || seen.has(name) || !cueSettings.get(name)?.(setting.slice(separator + 1))) return false;
    seen.add(name);
  }
  return true;
}

function speechFromVtt(text) {
  if (text.includes("\0")) return "";
  const [header, ...blocks] = text.replace(/\r\n?/g, "\n").split(/\n[ \t]*\n/);
  if (!/^WEBVTT(?:[ \t][^\n]*)?$/.test(header) || header.includes("-->")) return "";
  const cues = [];
  for (const block of blocks) {
    const lines = block.replace(/^\n+|\n+$/g, "").split("\n");
    if (!lines[0] || /^NOTE(?:[ \t]|$)/.test(lines[0])) continue;
    if (/^(?:STYLE|REGION)[ \t]*$/.test(lines[0]) && cues.length === 0) continue;
    const index = lines[0].includes("-->") ? 0 : 1;
    const timing = cueTiming.exec(lines[index]);
    if (!timing || !validCueSettings(timing[3])) return "";
    const end = seconds(timing[2]);
    if (!Number.isFinite(end) || seconds(timing[1]) >= end) return "";
    const cue = lines.slice(index + 1).map(line => line.trim()).filter(Boolean).join("\n");
    if (cue.replace(/<[^<>\n]*>/g, "").trim()) cues.push(cue);
  }
  return cues.join("\n");
}

function cancelBody(body) {
  if (body) void body.cancel().catch(() => {});
}

export async function readZoomTranscript(found, { download, signal, byteLimit = transcriptByteLimit }) {
  const link = transcriptUrl(found);
  if (!link || !Number.isSafeInteger(byteLimit) || byteLimit <= 0) return { error: unavailable };
  const limit = Math.min(byteLimit, transcriptByteLimit);
  try {
    signal?.throwIfAborted();
    const response = await download(link, { redirect: "error", signal });
    if (!response?.ok || response.redirected || (response.url && !zoomUrl(response.url))) {
      cancelBody(response?.body);
      return { error: unavailable };
    }
    const stated = response.headers?.get("content-length");
    if (stated != null && !/^\d+$/.test(stated)) {
      cancelBody(response.body);
      return { error: unavailable };
    }
    if (stated != null && Number(stated) > limit) {
      cancelBody(response.body);
      return { error: tooLarge };
    }
    if (!response.body) return { error: unavailable };
    const reader = response.body.getReader();
    const bytes = new Uint8Array(limit);
    let length = 0;
    let ended = false;
    const cancel = () => cancelBody(reader);
    signal?.addEventListener("abort", cancel, { once: true });
    try {
      for (;;) {
        signal?.throwIfAborted();
        const { done, value } = await reader.read();
        if (done) { ended = true; break; }
        if (!(value instanceof Uint8Array)) return { error: unavailable };
        if (value.byteLength > limit - length) return { error: tooLarge };
        bytes.set(value, length);
        length += value.byteLength;
      }
    } finally {
      signal?.removeEventListener("abort", cancel);
      if (!ended) cancel();
      reader.releaseLock();
    }
    signal?.throwIfAborted();
    const text = speechFromVtt(new TextDecoder("utf-8", { fatal: true }).decode(bytes.subarray(0, length)));
    return text ? { text } : { error: unavailable };
  } catch {
    return { error: unavailable };
  }
}
