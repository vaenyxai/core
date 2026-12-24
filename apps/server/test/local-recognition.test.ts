import { expect, it } from "vitest";
import { mergeOcrLines } from "../src/modules/core/windows-ocr.js";
import {
  readEnginePair,
  writeEngineChoice,
} from "../src/modules/models/engine-slots.js";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

it("checks a decimal against the English scan even when the line counts differ", () => {
  const scan = ["家 庭 通 知", "金 额 128 · 50 元"];
  expect(mergeOcrLines(scan, ["128.50"])).toBe("家庭通知\n金额 128.50 元");
  expect(mergeOcrLines(scan, ["128.51"])).toContain("128 · 50");
});

it("clears only the backup for the newly local job", () => {
  const dir = mkdtempSync(join(tmpdir(), "vaenyx-ocr-choice-"));
  try {
    const chat = readEnginePair(dir, "chat");
    writeEngineChoice(dir, "vision", "backup", { provider: "groq" });
    writeEngineChoice(dir, "ocr", "backup", { provider: "mistral" });
    writeEngineChoice(dir, "ocr", "primary", { provider: "windows-ocr" });
    expect(readEnginePair(dir, "ocr").backup).toBeNull();
    expect(readEnginePair(dir, "vision").backup?.provider).toBe("groq");
    writeEngineChoice(dir, "vision", "primary", { provider: "qwen-local" });
    expect(readEnginePair(dir, "vision").backup).toBeNull();
    expect(readEnginePair(dir, "chat")).toEqual(chat);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
