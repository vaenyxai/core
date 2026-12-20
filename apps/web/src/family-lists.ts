import type { HomeList } from "@vaenyx/contracts";

export type ListDraft = { name: string; words: string };
export function listRequest(value: string, zh: boolean): ListDraft | null {
  const input = value.trim().replace(/[。.!！]$/, "");
  const match =
    /^(?:请|請)?(?:帮我|幫我|给我|給我)?(?:新建|创建|建立|做|建|开)(?:一?个|一?個|一?张|一?份)?(.{0,38}?(?:清单|清單|购物单|購物單))[，,：:\s]*(.*)$/u.exec(
      input,
    );
  if (match) return { name: match[1]!, words: match[2] ?? "" };
  const en =
    /^(?:please )?(?:start|make|create) (?:a |my )?(.{0,36}list)\b[ ,:]*(.*)$/i.exec(
      input,
    );
  if (en) return { name: en[1]!, words: en[2] ?? "" };
  const add =
    /^(?:请|請)?(?:帮我|幫我)?(?:在|给|給)?(.{0,38}?(?:清单|清單|购物单|購物單))(?:里|裡)?(?:加上|添加|加入|加|记上|記上|放入)\s*(.+)$/u.exec(
      input,
    );
  if (add) return { name: add[1]!, words: add[2] ?? "" };
  const english = /^add (.+) to (?:the |my )?(.{0,36}list)$/i.exec(input);
  if (english) return { name: english[2]!, words: english[1]! };
  const shopping =
    /^(?:帮我|幫我)?把(.+)加(?:入|到)(?:购物清单|購物清單|购物单|購物單)$/u.exec(
      input,
    );
  return shopping
    ? { name: zh ? "购物清单" : "Shopping List", words: shopping[1]! }
    : null;
}

// Only exact matches can be ticked. Always preview spoken changes.
export function planList(lists: HomeList[], draft: ListDraft, zh: boolean) {
  const name = draft.name.trim();
  const existing = lists.find(
    (l) => l.name.toLowerCase() === name.toLowerCase(),
  );
  const items = existing?.items.map((item) => ({ ...item })) ?? [];
  const words = draft.words
    .split(/[、，,。；;\n]+/u)
    .map((v) => v.trim())
    .filter(Boolean);
  const changes: string[] = [];
  if (!existing) changes.push((zh ? "新建 " : "New list · ") + name);
  if (!name || name.length > 48 || (!existing && lists.length >= 12))
    throw Error(
      zh
        ? "请填写清单名，最多 48 个字、12 张清单。"
        : "Use a name up to 48 characters. You can keep 12 lists.",
    );
  for (const word of words) {
    const done =
      /^(?:勾掉|勾上|已买|已買|bought |done )(.+)$|^(.+?)(?:已经|已經)?(?:买好了|買好了|买了|買了|完成了| done)$/i.exec(
        word,
      );
    const text = (done?.[1] ?? done?.[2] ?? word).trim();
    const current = items.find(
      (i) => i.text.toLowerCase() === text.toLowerCase(),
    );
    if (done && !current)
      throw Error(
        (zh ? "找不到这项，请核对 “" : "Please check the missing item “") +
          text +
          "”",
      );
    if (!text || text.length > 160)
      throw Error(
        zh
          ? "每项请写 1 到 160 字。"
          : "Keep each item between 1 and 160 characters.",
      );
    if (current?.done === Boolean(done)) continue;
    if (current) current.done = Boolean(done);
    else items.push({ text, done: false });
    changes.push((done ? "✓ " : "+ ") + text);
  }
  if (items.length > 100)
    throw Error(
      zh ? "每张清单最多 100 项。" : "A list can hold up to 100 items.",
    );
  const next = existing
    ? lists.map((l) => (l === existing ? { ...l, items } : l))
    : [...lists, { name, items }];
  return { next, changes };
}
