import { expect, it } from "vitest";
import { encodePinyin } from "../src/modules/core/voice-pinyin.js";

const config = {
  phoneme_type: "pinyin",
  phoneme_id_map: {
    _: [0],
    "^": [1],
    $: [2],
    ",": [3],
    Ø: [4],
    n: [7],
    i: [8],
    h: [9],
    ao: [10],
    en: [11],
    v: [12],
    "1": [21],
    "2": [22],
    "3": [23],
    "4": [24],
    "5": [25],
  },
};

it("gives Windows Piper a single code point per Mandarin syllable and keeps the original map", () => {
  const out = encodePinyin("你你，女好", config);
  expect(out.config.phoneme_type).toBe("text");
  expect(out.input).toHaveLength(5);
  expect(out.input[0]).toBe(out.input[1]);
  expect([...out.input].map((c) => out.config.phoneme_id_map[c])).toEqual([
    [7, 8, 23],
    [7, 8, 23],
    [3],
    [7, 12, 23],
    [9, 10, 23],
  ]);
  expect(out.config.phoneme_id_map["^"]).toEqual([1]);
  expect(config.phoneme_type).toBe("pinyin");
  expect(config.phoneme_id_map).not.toHaveProperty(out.input[0]!);
});

it("rejects a missing voice map and silent synthesis input", () => {
  expect(() =>
    encodePinyin("你", { phoneme_type: "pinyin", phoneme_id_map: {} }),
  ).toThrow("LOCAL_TTS_INVALID_PHONEME");
  expect(() => encodePinyin("…", config)).toThrow("LOCAL_TTS_NO_SPEECH");
});
