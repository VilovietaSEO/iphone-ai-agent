export const maxMediaBytes = 2 * 1024 * 1024;
export const maxMediaBase64 = Math.ceil(maxMediaBytes / 3) * 4;

function validWave(bytes) {
  // The client sends a 16 kHz mono, 16-bit PCM WAV with a 44-byte header.
  return bytes.length > 44 && bytes.length <= 44 + 45 * 16_000 * 2 && bytes.length % 2 === 0 &&
    bytes.toString("ascii", 0, 4) === "RIFF" && bytes.readUInt32LE(4) === bytes.length - 8 &&
    bytes.toString("ascii", 8, 16) === "WAVEfmt " && bytes.readUInt32LE(16) === 16 &&
    bytes.readUInt16LE(20) === 1 && bytes.readUInt16LE(22) === 1 && bytes.readUInt32LE(24) === 16_000 &&
    bytes.readUInt32LE(28) === 32_000 && bytes.readUInt16LE(32) === 2 && bytes.readUInt16LE(34) === 16 &&
    bytes.toString("ascii", 36, 40) === "data" && bytes.readUInt32LE(40) === bytes.length - 44;
}

export function decodeWebMedia({ kind, data }) {
  if (data.length > maxMediaBase64 || !/^[A-Za-z0-9+/]+={0,2}$/.test(data)) return;
  const bytes = Buffer.from(data, "base64");
  if (bytes.length > maxMediaBytes || bytes.toString("base64") !== data) return;
  if (kind === "photo" && bytes.length > 12 && bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255 &&
      bytes.at(-2) === 255 && bytes.at(-1) === 217) return { kind, bytes };
  if (kind === "voice" && validWave(bytes)) return { kind, bytes };
}

export function prepareWebMedia(transcribe) {
  return async ({ text, mediaKind, mediaData }, signal) => {
    if (mediaKind === "voice") {
      let words;
      try { words = await transcribe?.bytes(mediaData, "wav", signal); } catch { /* Report this in the web reply. */ }
      signal.throwIfAborted();
      if (!words) return { error: "I couldn’t transcribe that recording. Try another recording or send a text message." };
      return { text: [text, "Voice note transcription (may contain errors):", words.slice(0, 12_000)].filter(Boolean).join("\n") };
    }
    if (mediaKind === "photo") {
      return {
        text: text || "Describe what is visible in this photo.",
        imageData: "data:image/jpeg;base64," + Buffer.from(mediaData).toString("base64"),
      };
    }
    return { text };
  };
}
