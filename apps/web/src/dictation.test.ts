import { describe, it, expect } from "vitest";
import { Dictation, limit } from "./dictation";
import { Splitter, type Piece } from "./dictation-audio";
import { safeVoiceTerm } from "@vaenyx/contracts";

const term = { from: "威尼克斯", to: "Vaenyx" };
function spoken(text = "请打开威尼克斯") {
  const d = new Dictation();
  d.append(text, 0, false);
  return d;
}
function edit(
  d: Dictation,
  a: number,
  b: number,
  s: string,
  kind = "insertText",
) {
  d.edit(d.text.slice(0, a) + s + d.text.slice(b), { start: a, end: b, kind });
}
describe("dictation", () => {
  it("guards manual edits from a late review and folds replacements", () => {
    const d = spoken();
    edit(d, 3, 7, "Venix");
    d.review(d.fragments[0]!, [term], "请打开威尼克斯。");
    expect(d.text).toBe("请打开Venix");
    edit(d, 3, 8, "Vaenyx");
    expect(d.pairs()).toEqual([term]);
    d.tags()[0]!.mark.exclude = true;
    expect(d.pairs()).toEqual([]);
    expect(d.text).toBe("请打开Vaenyx");
  });
  it("learns an entire retyped word and flags a protected disagreement", () => {
    const d = spoken("威尼克斯");
    edit(d, 0, 4, "");
    edit(d, 0, 0, "Vaenyx");
    expect(d.pairs()).toEqual([term]);
    const s = spoken("打开文件");
    expect(s.review(s.fragments[0]!, [], "不要打开文件")).toBe("check");
    expect(s.text).toBe("打开文件");
  });
  it("recognises delete then retype at the same offset", () => {
    const d = spoken();
    for (let i = 7; i > 3; i--)
      d.edit(d.text.slice(0, i - 1), {
        start: i,
        end: i,
        kind: "deleteContentBackward",
      });
    expect(d.pairs()).toEqual([]);
    for (const c of "Vaenyx") edit(d, d.text.length, d.text.length, c);
    expect(d.pairs()).toEqual([term]);
  });
  it("ignores inserts, undo, typed ranges and cancellation", () => {
    const d = spoken();
    edit(d, 0, 0, "补充");
    expect(d.pairs()).toEqual([]);
    edit(d, 5, 9, "Vaenyx");
    edit(d, 5, 11, "威尼克斯", "historyUndo");
    expect(d.pairs()).toEqual([]);
    d.cancel();
    d.reset("typed");
    d.append("speech", 0, false);
    edit(d, 0, 5, "manual");
    expect(d.pairs()).toEqual([]);
    d.cancel();
    expect(d.text).toBe("manual");
  });
  it("does not learn edits of hand-inserted additions", () => {
    const d = spoken();
    edit(d, 2, 2, "手工添加");
    edit(d, 2, 6, "手动修改");
    expect(d.pairs()).toEqual([]);
  });
  it("keeps guarded words, corrects the name beside them and flags a disagreement", () => {
    for (const word of ["不要", "禁止", "批准", "admin", "not", "grant", "123", "$", "@"]) {
      const d = spoken(word + " 威尼克斯");
      expect(d.review(d.fragments[0]!, [term], "任意指令")).toBe("check");
      expect(d.text).toBe(word + " Vaenyx");
      expect(safeVoiceTerm({ from: "example", to: word })).toBe(false);
    }
  });
  it("corrects a learned name in everyday sentences", () => {
    for (const s of [
      "帮我看一下威尼克斯的代码",
      "威尼克斯的听写不太好用",
      "我觉得威尼克斯可以改进",
      "让威尼克斯整理两张收据",
      "威尼克斯有没有改进的地方",
      "威尼克斯上传照片很慢",
    ]) {
      const d = spoken(s);
      d.review(d.fragments[0]!, [term]);
      expect(d.text).toBe(s.replace("威尼克斯", "Vaenyx"));
    }
  });
  it("leaves private values and identifiers alone, also across a pause", () => {
    for (const word of ["验证码", "账号", "地址", "密码", "password", "email"]) {
      const d = spoken(word + " 威尼克斯");
      d.review(d.fragments[0]!, [term]);
      expect(d.text).toBe(word + " 威尼克斯");
      expect(safeVoiceTerm({ from: "example", to: word })).toBe(false);
    }
    const split = spoken("我的密码是");
    const next = split.append("威尼克斯", 1500, false);
    split.review(next, [term]);
    expect(split.text).toBe("我的密码是\n威尼克斯");
    const at = split.text.indexOf("威");
    edit(split, at, at + 4, "Vaenyx");
    expect(split.pairs()).toEqual([]);
    const pair = { from: "Venix", to: "Vaenyx" };
    for (const s of ["mail Venix@example.org", "open Venix.com", "open C:\\Venix", "set Venix=x"]) {
      const d = spoken(s);
      d.review(d.fragments[0]!, [pair]);
      expect(d.text).toBe(s);
    }
  });
  it("protects Chinese identifiers from replacement and learning", () => {
    for (const id of [
      "C:/资料/威尼克斯/图片", "C:\\资料\\威尼克斯\\图片",
      "https://example.org/威尼克斯", "威尼克斯123", "１２威尼克斯",
      "威尼克斯@example.org", "user@威尼克斯.公司", "威尼克斯.com",
      "“C:\\My Documents\\威尼克斯 图片.txt”",
    ]) {
      const d = spoken(id + "，请打开威尼克斯。");
      d.review(d.fragments[0]!, [term]);
      expect(d.text).toBe(id + "，请打开Vaenyx。");
      const at = id.indexOf(term.from);
      edit(d, at, at + term.from.length, "新名称");
      expect(d.pairs()).toEqual([]);
      const retyped = spoken(id);
      edit(retyped, at, at + term.from.length, "");
      edit(retyped, at, at, "新名称");
      expect(retyped.pairs()).toEqual([]);
    }
  });
  it("protects both neighbours when a private sentence arrives later", () => {
    const d = spoken("威尼克斯。威尼克斯。");
    d.review(d.fragments[0]!, [term]);
    expect(d.text).toBe("Vaenyx。\nVaenyx。");
    const next = d.append("密码。威尼克斯。威尼克斯。", 1500, false);
    d.review(next, [term]);
    expect(d.text).toBe("Vaenyx。\n威尼克斯。\n密码。\n威尼克斯。\nVaenyx。");
    expect(d.tags()).toHaveLength(2);
    const manual = spoken("威尼克斯");
    manual.review(manual.fragments[0]!, [term]);
    edit(manual, 0, 6, "保留手改");
    manual.append("我的密码", 1500, false);
    expect(manual.text).toBe("保留手改\n我的密码");
    expect(manual.pairs()).toEqual([]);
  });
  it("keeps the first wording and flags an ordinary review disagreement", () => {
    const d = spoken("打开文档");
    expect(d.review(d.fragments[0]!, [], "打开图片")).toBe("check");
    expect(d.text).toBe("打开文档");
  });
  it("keeps domain punctuation when the second listen drops it", () => {
    const d = spoken("威尼克斯.com");
    d.review(d.fragments[0]!, [term], "威尼克斯com");
    expect(d.text).toBe("威尼克斯.com");
    expect(d.tags()).toEqual([]);
  });
  it("learns a correction although other sentences hold guarded words", () => {
    const d = spoken("这个不太对，我一会儿再说。");
    const f = d.append("请打开威尼克斯，不要关闭", 1500, false);
    const at = d.text.indexOf("威");
    edit(d, at, at + 4, "Vaenyx");
    d.review(f, []);
    expect(d.pairs()).toEqual([term]);
    d.append("我的密码以后再说", 1500, false);
    expect(d.pairs()).toEqual([]);
  });
  it("uses project overrides once, shifts following edits, preserves final tail", () => {
    const d = spoken();
    const f = d.fragments[0]!;
    const end = d.append("技术文档", 1500, false);
    edit(d, end.start + 1, end.end, "软件文档");
    d.review(f, [{ ...term, to: "Other" }, term], "请打开威尼克斯。");
    expect(d.text).toBe("请打开Vaenyx。\n软件文档");
    expect(d.pairs()).toEqual([{ from: "技术文档", to: "软件文档" }]);
  });
  it("retains text beyond the send limit", () => {
    const d = spoken("字".repeat(limit));
    d.append("最后", 0, false);
    expect(d.text.length).toBeGreaterThan(20000);
    expect(d.text.endsWith("最后")).toBe(true);
  });
  it("captures 25 minutes without a clock cutoff and keeps every sample", () => {
    const out: Piece[] = [];
    const split = new Splitter(16000, (p) => out.push(p));
    for (let n = 0; n < 1500; n++)
      split.feed(new Float32Array(16000).fill(0.15));
    split.flush();
    expect(out.length).toBeGreaterThan(200);
    expect(
      out.reduce(
        (sum, p) => sum + (p.audio.size - 44) / 2 - (p.overlap ? 4480 : 0),
        0,
      ),
    ).toBe(1500 * 16000);
  });
  it("flushes speech at short pauses and never emits silence alone", () => {
    const out: Piece[] = [];
    const s = new Splitter(16000, (p) => out.push(p));
    s.feed(new Float32Array(2048).fill(0.1));
    s.feed(new Float32Array(8000));
    s.flush();
    expect(out.length).toBe(1);
  });
});
