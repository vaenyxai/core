import { expect, it, vi } from "vitest";
import { nearSilence, silentRecording } from "./voice-silence";

it("distinguishes an empty or near-silent take from quiet words", async () => {
  expect(nearSilence(new Float32Array([0, 0.00024, -0.0003]))).toBe(true);
  expect(nearSilence(new Float32Array([0, 0, -0.002, 0]))).toBe(false);
  expect(nearSilence(new Float32Array([NaN]))).toBe(false);
  expect(nearSilence(new Float32Array())).toBe(false);
  expect(await silentRecording(new Blob(), 2000)).toBe(true);
  expect(await silentRecording(new Blob(["unknown"]), 1000)).toBe(false);
  expect(await silentRecording(new Blob(["long"]), 32100)).toBe(false);
});

it("checks both stereo channels and falls through if decoding fails", async () => {
  let channels = [new Float32Array([0]), new Float32Array([0])];
  const clip = new Blob(["recording"]);
  vi.stubGlobal(
    "OfflineAudioContext",
    class {
      async decodeAudioData() {
        if (!channels.length) throw new Error("unsupported");
        return {
          numberOfChannels: channels.length,
          getChannelData: (i: number) => channels[i],
        };
      }
    },
  );
  try {
    expect(await silentRecording(clip, 2400)).toBe(true);
    channels[1] = new Float32Array([-0.02]);
    expect(await silentRecording(clip, 2400)).toBe(false);
    channels = [];
    expect(await silentRecording(clip, 2400)).toBe(false);
  } finally {
    vi.unstubAllGlobals();
  }
});
