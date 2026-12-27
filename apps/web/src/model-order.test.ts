import { expect, it } from "vitest";
import { newestModels } from "@vaenyx/contracts";

const sort = (ids: string[]) => newestModels(ids, id => id);

it("orders versions numerically, keeping equal versions stable and inputs untouched", () => {
  const ids = ["gpt-6.2-sol", "gpt-6.10", "gpt-6.3-astra", "gpt-6.2-mini"];
  expect(sort(ids)).toEqual(["gpt-6.10", "gpt-6.3-astra", "gpt-6.2-sol", "gpt-6.2-mini"]);
  expect(ids[0]).toBe("gpt-6.2-sol");
});

it("puts named Claude versions before aliases and compares dated revisions", () => {
  expect(sort(["opus[1m]", "claude-3-5-sonnet-20241022", "claude-opus-5-6",
    "claude-haiku-5-5", "claude-sonnet-5-6", "claude-3-5-sonnet-20240620", "default"]))
    .toEqual(["claude-opus-5-6", "claude-sonnet-5-6", "claude-haiku-5-5",
      "claude-3-5-sonnet-20241022", "claude-3-5-sonnet-20240620", "opus[1m]", "default"]);
});

it("handles API and local versions without treating size or dates as a generation", () => {
  expect(sort(["gemini-2.5", "gemini-3-preview"])).toEqual(["gemini-3-preview", "gemini-2.5"]);
  expect(sort(["qwen2.5:72b", "qwen3:4b"])).toEqual(["qwen3:4b", "qwen2.5:72b"]);
  expect(sort(["x-72b", "x-4b", "x-2025-01-01", "x-20260101"]))
    .toEqual(["x-20260101", "x-2025-01-01", "x-72b", "x-4b"]);
});
