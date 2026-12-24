import { execFile } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { promisify } from "node:util";
import { localImageComponent } from "./local-image-component.js";

export const LOCAL_VISION = "qwen-local";
export const VISION_MODEL = "Qwen3-VL-4B-Instruct";
const runner = "llama-mtmd-cli.exe";
const model = "Qwen3VL-4B-Instruct-Q4_K_M.gguf";
const projection = "mmproj-Qwen3VL-4B-Instruct-Q8_0.gguf";
const upstream =
  "https://huggingface.co/Qwen/Qwen3-VL-4B-Instruct-GGUF/resolve/1cd86afb9a95c410a6038ab3b40d8b578c892266/";
const files = [
  [
    "runner.zip",
    "https://github.com/ggml-org/llama.cpp/releases/download/b13636/llama-b13636-bin-win-cpu-x64.zip",
    "f122215cc06a086f33354a53eac7333744278b7aa9c1c77191c4447d29483af4",
  ],
  [
    model,
    upstream + model,
    "66358cb18bb6b3b1b6675aa412c7a88ef01d228f481184d13668e5201c730a0a",
  ],
  [
    projection,
    upstream + projection,
    "30ba2c7dd3127a4561b6cba9d13d0f711c91bdb38742e2f56d73c8cb596bd06d",
  ],
] as const;
const exec = promisify(execFile);
const system = process.env.SystemRoot ?? "C:\\Windows";
const vision = localImageComponent("qwen3-vl-4b-b13636", runner, files);
export const setVisionToolsDirectory = vision.configure;
export const localVisionStatus = vision.status;
export const installLocalVision = vision.start;
let queue = Promise.resolve();

async function infer(prompt: string, image: Buffer) {
  if (localVisionStatus() !== "ready")
    throw new Error("LOCAL_VISION_NOT_CONNECTED");
  const directory = vision.path();
  const scratch = await mkdtemp(resolve(tmpdir(), "vaenyx-vision-"));
  try {
    const path = resolve(scratch, "photo");
    await writeFile(path, image);
    const { stdout } = await exec(
      resolve(directory, runner),
      [
        "-m",
        model,
        "--mmproj",
        projection,
        "--image",
        path,
        "-p",
        prompt.replaceAll("<image>", "[image]"),
        "-n",
        "640",
        "-t",
        "6",
        "-c",
        "4096",
        "--no-warmup",
        "--temp",
        "0",
        "--no-mmproj-offload",
        "-ngl",
        "0",
      ],
      {
        cwd: directory,
        windowsHide: true,
        timeout: 85000,
        maxBuffer: 2_000_000,
        env: { SystemRoot: system, TEMP: scratch, TMP: scratch },
      },
    );
    if (!stdout.trim()) throw new Error("LOCAL_VISION_EMPTY_RESPONSE");
    return stdout.trim();
  } catch {
    throw new Error("LOCAL_VISION_FAILED");
  } finally {
    await rm(scratch, { recursive: true, force: true });
  }
}

// One set of weights in RAM even when the composer attaches several photos.
export function localVision(prompt: string, image: Buffer) {
  const result = queue.then(() => infer(prompt, image));
  queue = result.then(
    () => {},
    () => {},
  );
  return result;
}
