import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  askButtonPurpose,
  buttonDescription,
  buttonRequest,
} from "../src/modules/core/button-request.js";
import { draftFromDescription } from "../src/modules/core/description-draft.js";

describe("spoken button previews", () => {
  it("recognises a complete spoken request and a single clarification", () => {
    expect(buttonRequest("帮我做个按钮以后我说中文你就帮我翻译成英语")).toBe(
      "draft",
    );
    expect(
      buttonRequest("Create a button to translate what I say into English"),
    ).toBe("draft");
    expect(buttonRequest("我想做一个按钮。")).toBe("ask");
    expect(buttonRequest("Make me a button")).toBe("ask");
    const question = { role: "assistant", content: askButtonPurpose(true) };
    const answer = "把我说的中文翻译成英文";
    expect(buttonRequest(buttonDescription(answer, question))).toBe("draft");
    expect(buttonDescription("不用了", question)).toBe("不用了");
    expect(buttonDescription(answer, { ...question, role: "owner" })).toBe(
      answer,
    );
    expect(buttonDescription(answer, { ...question, content: "什么？" })).toBe(
      answer,
    );
    const direct = "帮我做个按钮，把我说的中文翻译成英文";
    expect(buttonDescription(direct, question)).toBe(direct);
  });

  it.each([
    "做个按钮把我说的话翻译一下",
    "做个按钮，把这个翻译成英文",
    "帮我做个按钮，每天把我说的中文翻译成英文",
    "不要帮我做个按钮把中文翻译成英文",
    "怎么做个按钮把中文翻译成英文？",
    "Make a button that translates this into English",
    "Translate what I say into English",
    "Create a button to translate from French",
    "Make a button to convert my text to a reminder every day",
    "Make a button to translate what I say into English?",
  ])(
    "leaves unclear or unrelated requests to the normal flow: %s",
    (request) => {
      expect(buttonRequest(request)).toBeNull();
    },
  );

  it("gets wording and recipe from the model, fixes text schemas and writes nothing", async () => {
    const folder = mkdtempSync(join(tmpdir(), "vaenyx-preview-"));
    try {
      const request = "做个按钮，把我说的中文翻译成英文";
      let calls = 0;
      const draft = await draftFromDescription(
        "routine",
        request,
        folder,
        undefined,
        async (prompt) => {
          calls++;
          expect(prompt).toContain(request);
          expect(prompt).toContain("四个值都写中文");
          expect(prompt).not.toContain("inputSchema");
          return JSON.stringify({
            name: "中译英",
            does: "翻译成英文",
            input: "中文",
            recipe: "将 text 转成英文写进 result。",
          });
        },
      );
      expect(calls).toBe(1);
      expect(draft.plan.mode).toBe("one-shot");
      expect(draft.plan.steps).toHaveLength(1);
      expect(draft.plan.steps[0]?.method).toMatchObject({
        name: "中译英",
        inputSchema: { required: ["text"] },
        outputSchema: { required: ["result"] },
      });
      expect(draft.summary.capabilities).toEqual([]);
      const translated = await draftFromDescription(
        "routine",
        request,
        folder,
        undefined,
        async () =>
          JSON.stringify({
            name: "Translation",
            does: "Translate Chinese to English",
            input: "Chinese",
            recipe: "Translate to English",
          }),
      );
      expect(translated.plan.name).toBe("翻译按钮");
      expect(translated.summary.does).toBe("把我说的中文翻译成英文");
      expect(translated.summary.input).toContain("说一句话");
      expect(translated.plan.steps[0]?.method?.recipe).toBe(
        "Translate to English",
      );
      await expect(
        draftFromDescription(
          "routine",
          request,
          folder,
          undefined,
          async () => '{"name":"only"}',
        ),
      ).rejects.toThrow("PLAN_PARSE_FAILED");
      expect(readdirSync(folder)).toEqual([]);
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  });
});
