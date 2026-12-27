import { createHash } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createCanvas, ImageData } from "@napi-rs/canvas";
import type { CreateAskVaenyxMessageRequest } from "@vaenyx/contracts";

export type ChatClip = NonNullable<CreateAskVaenyxMessageRequest["clip"]>;
export class ClipError extends Error {
  constructor(readonly en: string, readonly zh: string) { super(en); }
}
export function clipFingerprint(clip: ChatClip): string {
  const hash = createHash("sha256").update(String(clip.seconds) + ":").update(clip.pcm ?? "");
  for (const frame of clip.frames) hash.update(":" + frame);
  return hash.digest("hex");
}
export function checkClip(clip: ChatClip) {
  const pcm = clip.pcm ? Buffer.from(clip.pcm, "base64") : null;
  if (!Number.isFinite(clip.seconds) || clip.seconds <= 0 || clip.seconds > 120 || (!pcm && !clip.frames.length) ||
      (pcm && (!pcm.length || pcm.length > 120 * 48000 || pcm.length % 2 ||
        Math.abs(pcm.length / 48000 - clip.seconds) > 0.5 ||
        pcm.toString("base64") !== clip.pcm)) ||
      clip.frames.length > 24 || clip.frames.some(frame =>
        frame.length !== 307200 || Buffer.from(frame, "base64").toString("base64") !== frame || frame.endsWith("=")))
    throw new ClipError("Invalid clip. Choose a shorter file.", "片段格式有误，请换一个短片段。");
}

function wave(samples: Buffer) {
  const header = Buffer.alloc(44);
  header.write("RIFF");
  header.writeUInt32LE(36 + samples.length, 4);
  header.write("WAVEfmt ", 8);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(24000, 24);
  header.writeUInt32LE(48000, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write("data", 36);
  header.writeUInt32LE(samples.length, 40);
  return Buffer.concat([header, samples]);
}

// Only fixed-size pixels and mono PCM cross the boundary. No client file
// paths, URLs, compressed containers or codecs are opened on the server.
export async function withClipFiles<T>(clip: ChatClip, use: (input: object[]) => Promise<T>) {
  checkClip(clip);
  const dir = mkdtempSync(join(tmpdir(), "vaenyx-turn-"));
  try {
    const input: object[] = [];
    const save = (name: string, data: Buffer) => {
      const path = join(dir, name);
      writeFileSync(path, data, { flag: "wx", mode: 0o600 });
      return path;
    };
    const audio = clip.pcm ? Buffer.from(clip.pcm, "base64") : null;
    if (audio) input.push({ type: "localAudio", path: save("sound.wav", wave(audio)) });
    const duration = audio ? audio.length / 48000 : clip.seconds;
    for (const [i, pixels] of clip.frames.entries()) {
      const canvas = createCanvas(320, 180);
      const bytes = new Uint8ClampedArray(Buffer.from(pixels, "base64"));
      canvas.getContext("2d").putImageData(new ImageData(bytes, 320, 180), 0, 0);
      input.push({ type: "text", text: ((i + 0.5) * duration / clip.frames.length).toFixed(2) + " s" },
        { type: "localImage", path: save(i + ".png", canvas.toBuffer("image/png")) });
    }
    return await use(input);
  } finally {
    rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
  }
}
