import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { promisify } from "node:util";
import { localImageComponent } from "./local-image-component.js";

export const LOCAL_DRAWING = "sd-local";
const drawing = localImageComponent("sd15-lcm-43c763e", "sd-cli.exe", [
  [
    "runner.zip",
    "https://github.com/leejet/stable-diffusion.cpp/releases/download/master-1300-43c763e/sd-master-43c763e-bin-win-cpu-x64.zip",
    "ba1d9ba75db7fba989a3e30075b5e6e4dcfecf1f0317585ba68dac2cb82d050a",
  ],
  [
    "lcm.safetensors",
    "https://huggingface.co/latent-consistency/lcm-lora-sdv1-5/resolve/cf2fced511dbe7e26c8d1d397e728fbab875db4b/pytorch_lora_weights.safetensors",
    "8f90d840e075ff588a58e22c6586e2ae9a6f7922996ee6649a7f01072333afe4",
  ],
  [
    "sd.safetensors",
    "https://huggingface.co/stable-diffusion-v1-5/stable-diffusion-v1-5/resolve/451f4fe16113bff5a5d2269ed5ad43b0592e9a14/v1-5-pruned-emaonly.safetensors",
    "6ce0161689b3853acaa03779ec93eafe75a02f4ced659bee03f50797806fa2fa",
  ],
]);
export const setDrawingToolsDirectory = drawing.configure;
export const localDrawingStatus = drawing.status;
export const installLocalDrawing = drawing.start;
const exec = promisify(execFile);
let busy = false;

export async function localDrawing(prompt: string) {
  if (drawing.status() !== "ready")
    throw new Error("LOCAL_DRAWING_NOT_CONNECTED");
  if (busy) throw new Error("LOCAL_DRAWING_BUSY");
  if (/<(?:lora|embedding):/i.test(prompt))
    throw new Error("LOCAL_DRAWING_INVALID_PROMPT");
  busy = true;
  let scratch: string | undefined;
  try {
    scratch = await mkdtemp(resolve(tmpdir(), "vaenyx-draw-"));
    const path = resolve(scratch, "picture.png");
    const directory = drawing.path();
    await exec(
      resolve(directory, "sd-cli.exe"),
      [
        "-m",
        "sd.safetensors",
        "--lora-model-dir",
        directory,
        "-p",
        "<lora:lcm:1> " + prompt,
        "--sampling-method",
        "lcm",
        "--scheduler",
        "lcm",
        "--cfg-scale",
        "1",
        "--steps",
        "4",
        "-H",
        "512",
        "-W",
        "512",
        "-t",
        "8",
        "--disable-image-metadata",
        "-o",
        path,
      ],
      {
        cwd: directory,
        windowsHide: true,
        timeout: 120000,
        maxBuffer: 2_000_000,
        env: {
          SystemRoot: process.env.SystemRoot ?? "C:\\Windows",
          TEMP: scratch,
          TMP: scratch,
        },
      },
    );
    return await readFile(path);
  } catch {
    throw new Error("LOCAL_DRAWING_FAILED");
  } finally {
    busy = false;
    if (scratch) await rm(scratch, { recursive: true, force: true });
  }
}
