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

// Conservative on purpose. No sentences, identifiers with digits, URLs or secrets.
export function protectedSpeech(text: string) {
  return /[\p{N}@:/\\=#*%+$￥¥]|一|二|三|四|五|六|七|八|九|十|百|千|万|零|两|不|没|无|别|勿|否|禁|非|拒|未|准|授权|同意|允许|可以|权限|许可|撤销|执行|删除|发送|批准|准许|开放|关闭|开启|转账|付款|注销|保存|上传|下载|密码|口令|密钥|住址|地址|姓名|电话|邮箱|私密|隐私|身份证|银行卡|账户|账号|敏感|验证码|凭据|令牌|病历|护照|can't|n't|\b(no|not|nor|never|none|without|deny|grant|allow|permit|permission|revoke|send|execute|approve|admin|delete|disable|enable|yes|ok|zero|one|two|three|four|five|six|seven|eight|nine|ten|hundred|thousand|million|password|secret|token|key|address|phone|email|account|private|name|card|pin|allowance|access|authorize|authorization|permitted|authorized|refuse|forbid|disallow|remove|cancel|must|may|should|can|cannot|login|bearer|credentials?)\b/iu.test(
    text,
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
