import { expect, it } from "vitest";
import { listRequest, planList } from "./family-lists";

it("previews Chinese and English list requests, including duplicates and corrections", () => {
  const draft = listRequest("帮我建一张购物清单，牛奶、苹果、牛奶。", true)!;
  expect(draft.name).toBe("购物清单");
  const lists = planList([], draft, true).next;
  expect(lists[0]?.items).toHaveLength(2);
  const edit = listRequest("购物清单加鸡蛋，牛奶已经买好了", true)!;
  expect(planList(lists, edit, true).next[0]?.items).toEqual([
    { text: "牛奶", done: true },
    { text: "苹果", done: false },
    { text: "鸡蛋", done: false },
  ]);
  expect(lists[0]?.items[0]?.done).toBe(false);
  expect(() =>
    planList(lists, { name: "购物清单", words: "勾掉面包" }, true),
  ).toThrow();
  expect(
    listRequest("Make a shopping list, milk, apples", false),
  ).toMatchObject({ name: "shopping list", words: "milk, apples" });
  expect(listRequest("我想看看清单怎么用", true)).toBeNull();
  expect(listRequest("每天提醒我买菜", true)).toBeNull();
});
