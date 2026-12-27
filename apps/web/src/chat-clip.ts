import type { CreateAskVaenyxMessageRequest } from "@vaenyx/contracts";

export type ChatClip = NonNullable<CreateAskVaenyxMessageRequest["clip"]>;
export const clipAccept = ",.wav,.mp3,.m4a,.ogg,.flac,.mp4,.mov,.webm";
export function clipType(file: { name: string; type: string }) {
  if (file.type.startsWith("audio/")) return "audio";
  if (file.type.startsWith("video/") || /\.(mp4|mov|webm)$/i.test(file.name)) return "video";
  return /\.(mp3|m4a|wav|ogg|flac)$/i.test(file.name) ? "audio" : null;
}

function encode(bytes: Uint8Array | Uint8ClampedArray) {
  let text = "";
  for (let i = 0; i < bytes.length; i += 8192)
    text += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(text);
}

function waitFor(video: HTMLVideoElement, event: string, signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    const dispose = () => {
      clearTimeout(timeout);
      video.removeEventListener(event, success);
      video.removeEventListener("error", fail);
      signal.removeEventListener("abort", fail);
    };
    const success = () => { dispose(); resolve(); };
    const fail = () => { dispose(); reject(new Error("decode")); };
    const timeout = window.setTimeout(fail, 12000);
    video.addEventListener(event, success);
    video.addEventListener("error", fail);
    signal.addEventListener("abort", fail, { once: true });
    if (signal.aborted) fail();
  });
}

// Decode on the sending device. Never upload the original container or its metadata.
export async function prepareClip(file: Blob, movie: boolean, signal: AbortSignal,
  progress: (label: string) => void, zh: boolean): Promise<ChatClip> {
  const limit = zh ? "请选择 2 分钟、64 MB 以内的片段。" : "Choose a clip up to 2 minutes and 64 MB.";
  const failure = zh ? "无法读取完整音视频，请尝试 WAV、MP3 或 MP4（H.264/AAC）。" :
    "Could not read the full clip. Try WAV, MP3 or MP4 (H.264/AAC).";
  if (file.size > 64 * 1024 * 1024) throw new Error(limit);
  const media = document.createElement(movie ? "video" : "audio") as HTMLVideoElement;
  const url = URL.createObjectURL(file);
  try {
    media.muted = true;
    media.preload = "auto";
    if (movie) media.playsInline = true;
    const ready = waitFor(media, "loadeddata", signal);
    media.src = url;
    await ready;
    const seconds = media.duration;
    if (seconds > 120) throw new Error(limit);
    if (!Number.isFinite(seconds) || seconds <= 0) throw new Error(failure);
    const clip: ChatClip = { seconds, frames: [] };
    progress(zh ? "正在读取声音…" : "Reading Audio…");
    const audio = new OfflineAudioContext(1, 1, 24000);
    const buffer = await file.arrayBuffer();
    signal.throwIfAborted();
    const decoded = await audio.decodeAudioData(buffer).catch(() => null);
    if (decoded) {
      if (Math.abs(decoded.duration - seconds) > 0.5) throw new Error(failure);
      const channels = Array.from({length: decoded.numberOfChannels}, (_, n) => decoded.getChannelData(n));
      const samples = new Int16Array(Math.min(decoded.length, 120 * 24000));
      for (let i = 0; i < samples.length; i++) {
        let sum = 0;
        for (const channel of channels) sum += channel[i]!;
        samples[i] = Math.max(-32768, Math.min(32767, Math.round(32767 * sum / channels.length)));
      }
      clip.pcm = encode(new Uint8Array(samples.buffer));
    } else if (!movie || !("audioTracks" in media) ||
        (media.audioTracks as {length:number}).length !== 0) {
      throw new Error(failure);
    }
    if (movie) {
      const canvas = document.createElement("canvas");
      canvas.width = 320;
      canvas.height = 180;
      const ctx = canvas.getContext("2d", { willReadFrequently: true });
      if (!ctx || !media.videoWidth || !media.videoHeight) throw new Error(failure);
      const scale = Math.min(320 / media.videoWidth, 180 / media.videoHeight);
      const w = Math.round(media.videoWidth * scale);
      const h = Math.round(media.videoHeight * scale);
      const count = Math.min(24, Math.max(2, Math.round(seconds)));
      for (let i = 0; i < count; i++) {
        signal.throwIfAborted();
        progress((zh ? "提取画面 " : "Sampling Video ") + (i + 1) + "/" + count);
        const sought = waitFor(media, "seeked", signal);
        media.currentTime = (i + 0.5) * seconds / count;
        await sought;
        ctx.fillRect(0, 0, 320, 180);
        ctx.drawImage(media, (320 - w) / 2, (180 - h) / 2, w, h);
        clip.frames.push(encode(ctx.getImageData(0, 0, 320, 180).data));
      }
    }
    signal.throwIfAborted();
    return clip;
  } catch (error) {
    throw new Error(error instanceof Error && error.message === limit ? limit : failure, { cause: error });
  } finally {
    media.removeAttribute("src");
    media.load();
    URL.revokeObjectURL(url);
  }
}
