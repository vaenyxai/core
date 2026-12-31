export type VoiceTerm = { from: string; to: string };
export type VoiceScope = {
  ownerId: string;
  modeId: string | null;
  projectId: string | null;
};
export type TermAction = VoiceScope & {
  action: "list" | "learn" | "remove";
  pairs: VoiceTerm[];
};

// Words that can alter a meaning or an instruction. Only the words themselves
// are protected, so a learned name beside one can still be corrected.
const guardedWords =
  "一|二|三|四|五|六|七|八|九|十|百|千|万|零|两|不|没|无|别|勿|否|禁|非|拒|未|准|授权|同意|允许|可以|权限|许可|撤销|执行|删除|发送|批准|准许|开放|关闭|开启|转账|付款|注销|保存|上传|下载|can't|n't|\\b(?:no|not|nor|never|none|without|deny|grant|allow|permit|permission|revoke|send|execute|approve|admin|delete|disable|enable|yes|ok|zero|one|two|three|four|five|six|seven|eight|nine|ten|hundred|thousand|million|allowance|access|authorize|authorization|permitted|authorized|refuse|forbid|disallow|remove|cancel|must|may|should|can|cannot)\\b";
// A private value usually follows one of these, so its surroundings are
// neither corrected nor learned.
const privateWords =
  "密码|口令|密钥|住址|地址|姓名|电话|邮箱|私密|隐私|身份证|银行卡|账户|账号|敏感|验证码|凭据|令牌|病历|护照|\\b(?:password|secret|token|key|address|phone|email|account|private|name|card|pin|login|bearer|credentials?)\\b";
const guarded = new RegExp(guardedWords, "giu");
const personal = new RegExp(privateWords, "iu");
const anyProtected = new RegExp(
  "[\\p{N}@:/\\\\=#*%+$￥¥]|" + guardedWords + "|" + privateWords,
  "iu",
);

// Conservative on purpose. No sentences, identifiers with digits, URLs or secrets.
export function protectedSpeech(text: string) {
  return anyProtected.test(text);
}

// Tells whether a range of this text must stay exactly as it was heard: it
// touches a guarded word or an identifier, or sits in or beside a sentence
// about something private.
export function speechGuard(text: string) {
  const spans: [number, number][] = [];
  for (const m of text.matchAll(guarded))
    spans.push([m.index, m.index + m[0].length]);
  // Han characters are valid parts of paths, URLs, mailboxes and IDs.
  // Quoted paths can also contain spaces.
  for (const m of text.matchAll(/"[^"\n]+"|“[^”\n]+”|'[^'\n]+'|‘[^’\n]+’/gu))
    if (/[/\\]/u.test(m[0])) spans.push([m.index, m.index + m[0].length]);
  for (const m of text.matchAll(/[^\s，。！？、；：“”‘’（）,;!"()]+/gu))
    if (/[\p{N}@/\\=#*%+$￥¥_]|:\S|\.\p{L}/u.test(m[0]))
      spans.push([m.index, m.index + m[0].length]);
  const sentences: { start: number; end: number; secret: boolean }[] = [];
  for (const m of text.matchAll(/(?:[^。！？!?\n.]|\.(?!\s|$))+/gu))
    if (m[0].trim())
      sentences.push({
        start: m.index,
        end: m.index + m[0].length,
        secret: personal.test(m[0]),
      });
  return (start: number, end: number) =>
    spans.some(([a, b]) => a < end && b > start) ||
    sentences.some(
      (s, i) =>
        s.start <= end &&
        s.end >= start &&
        [i - 1, i, i + 1].some((n) => sentences[n]?.secret),
    );
}
export function safeVoiceTerm(p: VoiceTerm) {
  return (
    !!p &&
    typeof p.from === "string" &&
    typeof p.to === "string" &&
    p.from !== p.to &&
    [p.from, p.to].every(
      (s) =>
        /^[\p{L}]+(?: [\p{L}]+)?$/u.test(s) &&
        s.length >= 2 &&
        s.length <= 24 &&
        (s.match(/\p{Script=Han}/gu)?.length ?? 0) <= 8 &&
        !protectedSpeech(s),
    )
  );
}
