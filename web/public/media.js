function base64(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.addEventListener("load", () => resolve(reader.result.split(",")[1]));
    reader.addEventListener("error", () => reject(new Error("The attachment could not be read.")));
    reader.readAsDataURL(blob);
  });
}

export async function photoAttachment(file) {
  if (file.size > 20 * 1024 * 1024) throw new Error("Choose a photo smaller than 20 MB.");
  const image = await createImageBitmap(file);
  try {
    const scale = Math.min(1, 1440 / Math.max(image.width, image.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(image.width * scale));
    canvas.height = Math.max(1, Math.round(image.height * scale));
    const draw = canvas.getContext("2d", { alpha: false });
    draw.fillStyle = "#fff";
    draw.fillRect(0, 0, canvas.width, canvas.height);
    draw.drawImage(image, 0, 0, canvas.width, canvas.height);
    const jpeg = await new Promise(resolve => canvas.toBlob(resolve, "image/jpeg", 0.82));
    if (!jpeg || jpeg.size > 2 * 1024 * 1024) throw new Error("That photo could not be prepared.");
    return { kind: "photo", data: await base64(jpeg) };
  } finally {
    image.close();
  }
}

function pcmWave(samples, sampleRate) {
  const buffer = new ArrayBuffer(44 + samples.length * 2);
  const writer = new DataView(buffer);
  const string = (offset, value) => {
    for (let index = 0; index < value.length; index++) writer.setUint8(offset + index, value.charCodeAt(index));
  };
  string(0, "RIFF");
  writer.setUint32(4, buffer.byteLength - 8, true);
  string(8, "WAVEfmt ");
  writer.setUint32(16, 16, true);
  writer.setUint16(20, 1, true);
  writer.setUint16(22, 1, true);
  writer.setUint32(24, sampleRate, true);
  writer.setUint32(28, sampleRate * 2, true);
  writer.setUint16(32, 2, true);
  writer.setUint16(34, 16, true);
  string(36, "data");
  writer.setUint32(40, buffer.byteLength - 44, true);
  for (let index = 0; index < samples.length; index++) {
    const sample = Math.max(-1, Math.min(1, samples[index]));
    writer.setInt16(44 + index * 2, sample * (sample < 0 ? 32768 : 32767), true);
  }
  return new Blob([buffer], { type: "audio/wav" });
}

export async function voiceAttachment(file) {
  if (file.size > 12 * 1024 * 1024) throw new Error("Choose an audio clip smaller than 12 MB.");
  const sampleRate = 16_000;
  const decoder = new AudioContext();
  let audio;
  try { audio = await decoder.decodeAudioData(await file.arrayBuffer()); }
  finally { await decoder.close(); }
  const frames = Math.round(audio.duration * sampleRate);
  if (frames <= 0 || frames > 45 * sampleRate) throw new Error("Use a recording up to 45 seconds long.");
  const offline = new OfflineAudioContext(1, frames, sampleRate);
  const source = offline.createBufferSource();
  source.buffer = audio;
  source.connect(offline.destination);
  source.start();
  const mono = await offline.startRendering();
  return { kind: "voice", data: await base64(pcmWave(mono.getChannelData(0), sampleRate)) };
}

export async function startRecording(onFinished, onError) {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  const stopTracks = () => stream.getTracks().forEach(track => track.stop());
  try {
    const recorder = new MediaRecorder(stream);
    const parts = [];
    let discarded = false;
    let timeout;
    const stop = () => {
      if (recorder.state !== "inactive") recorder.stop();
      stopTracks();
    };
    recorder.addEventListener("dataavailable", event => { if (event.data.size) parts.push(event.data); });
    recorder.addEventListener("stop", () => {
      clearTimeout(timeout);
      stopTracks();
      if (!discarded) onFinished(new Blob(parts, { type: recorder.mimeType }));
    });
    recorder.addEventListener("error", () => { discarded = true; stop(); onError(); });
    recorder.start();
    timeout = setTimeout(stop, 44_000);
    return { stop, discard() { discarded = true; stop(); } };
  } catch (error) {
    stopTracks();
    throw error;
  }
}
