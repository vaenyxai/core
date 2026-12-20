import { pinyin } from "pinyin-pro";

type PhoneMap = Record<string, number[]>;

// The Windows Piper executable accepts one Unicode character at a time.
// Chaowen expects a whole syllable (initial, final and tone) between pads.
// Use one private-use character per syllable and let Piper add the pads.
// The downloaded voice, its weights and its configuration stay unchanged.
export function encodePinyin(
  text: string,
  config: {
    phoneme_type: string;
    phoneme_id_map: PhoneMap;
  },
) {
  const phones = config.phoneme_id_map;
  const ids: PhoneMap = {};
  const codes = new Map<string, string>();
  const read = (symbol: string) => {
    const values = phones[symbol];
    if (
      !Array.isArray(values) ||
      !values.length ||
      !values.every(Number.isSafeInteger)
    )
      throw new Error("LOCAL_TTS_INVALID_PHONEME");
    return values;
  };
  for (const symbol of ["_", "^", "$"]) ids[symbol] = read(symbol);
  const normal = text
    .normalize("NFKC")
    .replace(
      /(-?)(\d+(?:\.\d+)?)(%?)/g,
      (_, sign, number: string, percent) =>
        (sign ? "负" : "") +
        (percent ? "百分之" : "") +
        number
          .replace(".", "点")
          .replace(/\d/g, (d) => "零一二三四五六七八九"[Number(d)]!),
    )
    .replace(
      /[a-z]/gi,
      (letter) => letterNames[letter.toLowerCase().charCodeAt(0) - 97]!,
    )
    .replace(/\s+/g, " ");
  const syllables = pinyin(normal, { type: "array", toneType: "num" });
  let voiced = false;
  const input = syllables
    .map((token) => {
      const match = /^(zh|ch|sh|[bpmfdtnlgkhjqxrzcswy])?([a-zü]+)([0-5])$/.exec(
        token.replace(/^(?:ng|n|m)([0-5])$/, "en$1"),
      );
      const final = match?.[2]?.replace("ü", "v");
      let group: string[];
      if (match && final && Object.hasOwn(phones, final)) {
        group = [match[1] || "Ø", final, match[3] === "0" ? "5" : match[3]!];
        voiced = true;
      } else {
        group = [
          /^[。.!！?？、,，:：;；—… ]$/.test(token) &&
          Object.hasOwn(phones, token)
            ? token
            : ",",
        ];
      }
      const key = group.join("/");
      let code = codes.get(key);
      if (!code) {
        code = String.fromCodePoint(0xe000 + codes.size);
        ids[code] = group.flatMap(read);
        codes.set(key, code);
      }
      return code;
    })
    .join("");
  if (!voiced) throw new Error("LOCAL_TTS_NO_SPEECH");
  return {
    input,
    config: { ...config, phoneme_type: "text", phoneme_id_map: ids },
  };
}

// Spell Latin abbreviations in mixed Chinese sentences using the same voice.
const letterNames = [
  "诶",
  "比",
  "西",
  "迪",
  "伊",
  "艾弗",
  "吉",
  "艾尺",
  "爱",
  "杰",
  "开",
  "艾勒",
  "艾姆",
  "恩",
  "欧",
  "批",
  "丘",
  "阿尔",
  "艾丝",
  "替",
  "优",
  "维",
  "达不溜",
  "艾克斯",
  "歪",
  "贼",
];
