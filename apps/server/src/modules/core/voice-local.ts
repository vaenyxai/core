// Local voice (v2b, Owner decision 2026-07-23): fully offline TTS through
// Piper — a small neural engine that runs on the CPU, no key, no cloud, no
// per-use cost. One ~150 MB base download (engine + one Chinese + one English
// voice) into userdata/tts; extra English voices download individually on
// pick (~60 MB each). The voice is chosen per utterance by the text's
// language. Deliberately OUTSIDE the database folder so backups stay small.
import { spawn } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { encodePinyin } from "./voice-pinyin.js";
import { createWriteStream, existsSync, mkdirSync, rmSync } from "node:fs";
import { readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";

// Pinned versions: the 2023.11.14-2 engine release, and a voice pack pinned to
// a COMMIT rather than the v1.0.0 tag. v1.0.0 predates the only Chinese voice
// with a licence we can stand behind (see the catalogue below); a commit sha
// is as immutable as a tag and available today, where a newer tag is not.
const PIPER_ZIP_URL =
  "https://github.com/rhasspy/piper/releases/download/2023.11.14-2/piper_windows_amd64.zip";
const VOICES_REVISION = "ea046e8458f6acd997706d6e6066a022b42f6fb1";
const VOICES_BASE_URL = `https://huggingface.co/rhasspy/piper-voices/resolve/${VOICES_REVISION}`;

export interface LocalVoiceInfo {
  id: string;
  lang: "zh" | "en";
  label: string;
}

interface LocalVoice extends LocalVoiceInfo {
  // Repo path fragment under the voice pack (…/<path>/<id>.onnx[.json]).
  path: string;
}

// The catalogue the settings dropdowns show. Defaults ship with the base
// install; the rest download on pick.
//
// LICENCES ARE PART OF THE CHOICE HERE, not a footnote. A product that is
// about to be open source, and that families install on their own machines,
// does not point them at model weights whose terms nobody can state:
//   * chaowen  — CC0, and therefore the Chinese default (Oskar, 2026-08-07).
//   * huayan   — its model card says "License: Unknown". Kept so an instance
//     that already downloaded it keeps working, and marked in the list so
//     nobody picks it without knowing.
//   * xiao_ya  — checked and REJECTED: non-commercial only (data-baker), and
//     it needs Piper's Python build for g2pW, which is not what ships here.
// Verified against the pinned revision on 2026-08-07; chaowen's card names
// OHF-Voice/voice-datasets as its source and CC0 as its licence, while noting
// it was finetuned from xiao_ya — we take the publisher's stated licence, as
// we do for every other dependency.
const VOICE_CATALOG: LocalVoice[] = [
  {
    id: "zh_CN-chaowen-medium",
    lang: "zh",
    label: "Chaowen (Female)",
    path: "zh/zh_CN/chaowen/medium",
  },
  {
    id: "zh_CN-huayan-medium",
    lang: "zh",
    label: "Huayan (Female) — licence unknown, not recommended",
    path: "zh/zh_CN/huayan/medium",
  },
  {
    id: "en_US-amy-medium",
    lang: "en",
    label: "Amy (Female)",
    path: "en/en_US/amy/medium",
  },
  {
    id: "en_US-ryan-medium",
    lang: "en",
    label: "Ryan (Male)",
    path: "en/en_US/ryan/medium",
  },
  {
    id: "en_US-lessac-medium",
    lang: "en",
    label: "Lessac (Female)",
    path: "en/en_US/lessac/medium",
  },
  {
    id: "en_US-joe-medium",
    lang: "en",
    label: "Joe (Male)",
    path: "en/en_US/joe/medium",
  },
];

const PINYIN_VOICE_ID = "zh_CN-chaowen-medium";
export const DEFAULT_ZH_VOICE = PINYIN_VOICE_ID;
export const DEFAULT_EN_VOICE = "en_US-amy-medium";

export function localVoiceCatalogEntry(id: string): LocalVoice | null {
  return VOICE_CATALOG.find((voice) => voice.id === id) ?? null;
}

// userdata/tts — a sibling of userdata/db, so database backups (which copy
// the db + library only) never swallow the model files.
export function localTtsRoot(dataDirectory: string): string {
  return resolve(dataDirectory, "..", "tts");
}

function piperExecutable(dataDirectory: string): string {
  return resolve(localTtsRoot(dataDirectory), "piper", "piper.exe");
}

function voicePath(dataDirectory: string, voiceId: string): string {
  return resolve(localTtsRoot(dataDirectory), "voices", `${voiceId}.onnx`);
}

export function isVoiceDownloaded(
  dataDirectory: string,
  voiceId: string,
): boolean {
  return existsSync(voicePath(dataDirectory, voiceId));
}

/** Any downloaded voice of this language, preferring the one asked for. */
export function firstDownloadedVoice(
  dataDirectory: string,
  lang: "zh" | "en",
  preferred?: string,
): string | null {
  if (preferred && isVoiceDownloaded(dataDirectory, preferred)) {
    const entry = localVoiceCatalogEntry(preferred);
    if (entry?.lang === lang) return preferred;
  }
  return (
    VOICE_CATALOG.find(
      (voice) =>
        voice.lang === lang && isVoiceDownloaded(dataDirectory, voice.id),
    )?.id ?? null
  );
}

// "Installed" means the engine plus a voice it can actually use — NOT the two
// ids that happen to be the defaults today. Written as the defaults, it broke
// the moment the Chinese default moved from huayan to chaowen: an instance
// with the engine and both original voices on disk suddenly reported nothing
// installed at all, and the local option vanished from the Speaking row
// (found 2026-08-07, testing something else entirely). A default is a
// preference; a download is a fact.
export function isLocalTtsInstalled(dataDirectory: string): boolean {
  if (!existsSync(piperExecutable(dataDirectory))) return false;
  return VOICE_CATALOG.some((voice) =>
    isVoiceDownloaded(dataDirectory, voice.id),
  );
}

// One in-memory download at a time; `installed`/`downloaded` are always
// re-checked from disk so status survives a server restart mid-way.
type InstallPhase = "idle" | "downloading" | "ready" | "error";

const installState: {
  status: InstallPhase;
  progress: number;
  detail: string | null;
} = { status: "idle", progress: 0, detail: null };

export function getLocalTtsStatus(dataDirectory: string): {
  installed: boolean;
  status: InstallPhase;
  progress: number;
  detail: string | null;
  voices: (LocalVoiceInfo & { downloaded: boolean })[];
} {
  const installed = isLocalTtsInstalled(dataDirectory);
  return {
    installed,
    status:
      installed && installState.status !== "downloading"
        ? "ready"
        : installState.status,
    progress:
      installed && installState.status !== "downloading"
        ? 100
        : installState.progress,
    detail: installState.detail,
    voices: VOICE_CATALOG.map(({ id, lang, label }) => ({
      id,
      lang,
      label,
      downloaded: isVoiceDownloaded(dataDirectory, id),
    })),
  };
}

export async function downloadFile(
  url: string,
  destination: string,
  onBytes: (received: number, total: number | null) => void,
  signal?: AbortSignal,
): Promise<void> {
  const response = await fetch(url, { redirect: "follow", ...(signal ? {signal} : {}) });
  if (!response.ok || !response.body) {
    throw new Error(`Download failed (${response.status}) for ${url}`);
  }
  const total = Number.parseInt(
    response.headers.get("content-length") ?? "",
    10,
  );
  let received = 0;
  const counter = new Transform({
    transform(chunk: Buffer, _encoding, callback) {
      received += chunk.length;
      onBytes(received, Number.isFinite(total) ? total : null);
      callback(null, chunk);
    },
  });
  // Write to a .part file first; only a fully-downloaded file gets its real
  // name, so a crash mid-download never leaves a plausible-looking model.
  const partial = `${destination}.part`;
  await pipeline(
    Readable.fromWeb(response.body as import("node:stream/web").ReadableStream),
    counter,
    createWriteStream(partial),
  );
  await rename(partial, destination);
}

function extractZip(zipPath: string, into: string): Promise<void> {
  // Windows 10+ ships bsdtar as tar.exe, which extracts zip archives; no
  // extra dependency needed for the one archive we ever touch.
  return new Promise((resolvePromise, rejectPromise) => {
    const child = spawn("tar", ["-xf", zipPath, "-C", into], {
      stdio: "ignore",
    });
    child.on("error", rejectPromise);
    child.on("exit", (code) => {
      if (code === 0) resolvePromise();
      else rejectPromise(new Error(`Archive extraction failed (${code}).`));
    });
  });
}

interface InstallStep {
  label: string;
  weight: number;
  run: (onFraction: (fraction: number) => void) => Promise<void>;
}

function voiceDownloadStep(
  dataDirectory: string,
  voice: LocalVoice,
): InstallStep {
  const voicesDirectory = resolve(localTtsRoot(dataDirectory), "voices");
  return {
    label: `Voice ${voice.label}`,
    weight: 63,
    run: async (onFraction) => {
      mkdirSync(voicesDirectory, { recursive: true });
      for (const extension of [".onnx", ".onnx.json"]) {
        const isModel = extension === ".onnx";
        await downloadFile(
          `${VOICES_BASE_URL}/${voice.path}/${voice.id}${extension}`,
          resolve(voicesDirectory, `${voice.id}${extension}`),
          (received, total) => {
            if (isModel) onFraction(total ? received / total : 0);
          },
        );
      }
    },
  };
}

function runInstall(steps: InstallStep[]): void {
  installState.status = "downloading";
  installState.progress = 0;
  installState.detail = "Starting download…";
  void (async () => {
    const totalWeight = steps.reduce((sum, step) => sum + step.weight, 0);
    let doneWeight = 0;
    try {
      for (const step of steps) {
        installState.detail = `Downloading: ${step.label}`;
        await step.run((fraction) => {
          const bounded = Math.max(0, Math.min(1, fraction));
          installState.progress = Math.round(
            ((doneWeight + step.weight * bounded) / totalWeight) * 100,
          );
        });
        doneWeight += step.weight;
        installState.progress = Math.round((doneWeight / totalWeight) * 100);
      }
      installState.status = "ready";
      installState.progress = 100;
      installState.detail = null;
    } catch (error) {
      installState.status = "error";
      installState.detail =
        error instanceof Error ? error.message : "Download failed.";
    }
  })();
}

// Kick off (or ignore, if already running/finished) the base install: the
// engine plus whichever default voices are asked for, with byte-level
// progress.
//
// LANGUAGES ARE ASKED FOR SEPARATELY (2026-08-08). The engine is 21 MB and
// each voice is 60 MB, so "both" is 141 MB and one language is 81 MB — a real
// difference on the installer's component page, where Chinese and English are
// two separate ticks. The engine is shared, so ticking a SECOND language adds
// 60 MB, not 81: whatever computes a total has to know that.
//
// Defaults to both, which is what every existing caller means and what a
// bilingual household needs — speech picks its voice from the language of the
// sentence, so a machine with only one voice goes silent on the other.
export function startLocalTtsInstall(
  dataDirectory: string,
  languages: ("en" | "zh")[] = ["zh", "en"],
): void {
  if (installState.status === "downloading") return;
  const root = localTtsRoot(dataDirectory);
  mkdirSync(root, { recursive: true });
  const steps: InstallStep[] = [];
  if (!existsSync(piperExecutable(dataDirectory))) {
    steps.push({
      label: "Speech engine",
      weight: 21,
      run: async () => {
        const zipPath = resolve(root, "piper.zip");
        await downloadFile(PIPER_ZIP_URL, zipPath, () => undefined);
        await extractZip(zipPath, root);
        await rm(zipPath, { force: true });
        if (!existsSync(piperExecutable(dataDirectory))) {
          throw new Error("Engine archive did not contain piper.exe.");
        }
      },
    });
  }
  const wanted = languages.length ? languages : ["zh" as const, "en" as const];
  for (const id of [
    ...(wanted.includes("zh") ? [DEFAULT_ZH_VOICE] : []),
    ...(wanted.includes("en") ? [DEFAULT_EN_VOICE] : []),
  ]) {
    const voice = localVoiceCatalogEntry(id);
    if (voice && !isVoiceDownloaded(dataDirectory, id)) {
      steps.push(voiceDownloadStep(dataDirectory, voice));
    }
  }
  runInstall(steps);
}

// Download ONE extra voice from the catalogue (~60 MB). No-op if already
// present or another download is running.
export function startLocalVoiceInstall(
  dataDirectory: string,
  voiceId: string,
): void {
  if (installState.status === "downloading") return;
  const voice = localVoiceCatalogEntry(voiceId);
  if (!voice || isVoiceDownloaded(dataDirectory, voiceId)) return;
  runInstall([voiceDownloadStep(dataDirectory, voice)]);
}

// Reclaim the disk: delete userdata/tts entirely. The caller resets the
// voice-output engine if it pointed here.
export function removeLocalTts(dataDirectory: string): void {
  rmSync(localTtsRoot(dataDirectory), { recursive: true, force: true });
  installState.status = "idle";
  installState.progress = 0;
  installState.detail = null;
}

// Text → WAV through the local engine, cached exactly like the Gemini path
// (same tts-<hash>.wav id shape, same voice/ directory). The engine-prefixed
// hash keeps local and cloud caches apart. The Owner's per-language voice
// picks arrive from the caller; a picked voice that is not on disk (download
// still running) falls back to the shipped default.
export async function synthesizeLocalSpeech(
  dataDirectory: string,
  text: string,
  preferences?: { zhVoice?: string; enVoice?: string; fresh?: boolean },
): Promise<string> {
  if (!isLocalTtsInstalled(dataDirectory)) {
    throw new Error("LOCAL_TTS_NOT_INSTALLED");
  }
  const wantsChinese = /[一-鿿]/.test(text);
  const lang = wantsChinese ? "zh" : "en";
  const preferred = wantsChinese
    ? (preferences?.zhVoice ?? DEFAULT_ZH_VOICE)
    : (preferences?.enVoice ?? DEFAULT_EN_VOICE);
  // Falls back to whatever of that language IS on disk, rather than to the
  // default id — which may itself be the one that was never downloaded.
  const voiceId =
    firstDownloadedVoice(dataDirectory, lang, preferred) ??
    firstDownloadedVoice(dataDirectory, wantsChinese ? "en" : "zh");
  if (!voiceId) throw new Error("LOCAL_TTS_NOT_INSTALLED");
  const hash = createHash("sha256")
    .update(
      `local:${voiceId === PINYIN_VOICE_ID ? "pinyin1:" : ""}${voiceId}\n${text}`,
    )
    .digest("hex")
    .slice(0, 16);
  const audioId = `tts-${hash}.wav`;
  const directory = resolve(dataDirectory, "voice");
  const outputPath = resolve(directory, audioId);
  if (!preferences?.fresh && await usableWave(outputPath)) return audioId;
  mkdirSync(directory, { recursive: true });

  // A failed Piper process can leave a zero-byte WAV. Never publish that
  // partial output or let two concurrent requests share a scratch file.
  const scratch = resolve(directory, randomUUID());
  const part = scratch + ".wav";
  const model = voicePath(dataDirectory, voiceId);
  const args = ["--model", model, "--output_file", part];
  let input = text.replaceAll(/\s*\n\s*/g, " ");
  try {
    if (voiceId === PINYIN_VOICE_ID) {
      const config = JSON.parse(await readFile(model + ".json", "utf8"));
      if (config.phoneme_type === "pinyin") {
        const encoded = encodePinyin(input, config);
        input = encoded.input;
        await writeFile(scratch + ".json", JSON.stringify(encoded.config), {
          flag: "wx",
        });
        args.push("--config", scratch + ".json");
      }
    }
    await runPiper(dataDirectory, args, input);
    if (!(await usableWave(part))) throw new Error("LOCAL_TTS_EMPTY");
    await rename(part, outputPath);
    return audioId;
  } finally {
    await Promise.all(
      [part, scratch + ".json"].map((file) =>
        rm(file, { force: true }).catch(() => undefined),
      ),
    );
  }
}

async function usableWave(path: string) {
  return ((await stat(path).catch(() => null))?.size ?? 0) > 44;
}

async function runPiper(dataDirectory: string, args: string[], input: string) {
  const executable = piperExecutable(dataDirectory);
  await new Promise<void>((resolvePromise, rejectPromise) => {
    const child = spawn(executable, args, {
      cwd: resolve(localTtsRoot(dataDirectory), "piper"),
      stdio: ["pipe", "ignore", "ignore"],
    });
    const timer = setTimeout(() => {
      child.kill();
      rejectPromise(new Error("LOCAL_TTS_TIMEOUT"));
    }, 60_000);
    child.stdin.on("error", rejectPromise);
    child.on("error", (error) => {
      clearTimeout(timer);
      rejectPromise(error);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      if (code === 0) resolvePromise();
      else rejectPromise(new Error(`LOCAL_TTS_FAILED:${code}`));
    });
    child.stdin.end(input + "\n", "utf8");
  });
}
