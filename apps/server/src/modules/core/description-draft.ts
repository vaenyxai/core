// H-018 · DRAFT-FIRST CREATION FROM A DESCRIPTION (Oskar, 2026-09-27).
//
// "帮我建一个每周整理学校通知的 Routine" used to be built and saved in the
// background. It now drafts first: the same review H-017 shows for "以后都这样
// 做" — what it will do, what to give it, which Capabilities it uses — and
// only the Owner's Save writes it. An explicitly named Method follows the same
// rule; its draft is a one-step plan whose step carries the Method, so both
// kinds share one review and one check.
//
// Nothing is written here.
import type { DescriptionDraft, RoutinePlan } from "@vaenyx/contracts";

import { runAskVaenyxChat } from "../harness/codex.js";
import { getDefaultProvider } from "../models/registry.js";
import { buttonRequest } from "./button-request.js";
import { checkRoutineDraft } from "./conversation-routine.js";
import { methodDraftPrompt, parseMethodDraftAnswer } from "./methods.js";
import { parseRoutinePlanAnswer, routinePlanPrompt } from "./routines.js";

// The plain lines the review shows, asked of the same planner call.
const SUMMARY_FIELDS = [
  '  "does": one plain line: what it will do each time, in the Owner\'s language,',
  '  "input": one plain line: what to give it (e.g. a school newsletter), in the Owner\'s language,',
];

// Only a single, explicit text transformation has a fixed input and output.
// The model still chooses the wording and the recipe. It need not generate
// the same two JSON Schemas on a phone's every request.
function textButtonPrompt(description: string): string | null {
  if (
    buttonRequest(description) !== "draft" ||
    !/我说|我說|我输入|我打的|我写的|我發的|我发的|文字|中文|英文|\b(text|what I say|what I type|my words)\b/i.test(
      description,
    ) ||
    !/翻译|翻譯|改写|改寫|\b(translat|rewrit)/i.test(description) ||
    /再|然后|然後|还要|還要|并|並|也要|保存|記住|记住|文件|图|圖|照片|发给|發給|发送|發送|朗读|读出|念|录音|视频|搜索|上网|每次.*记录|\b(and|also|file|image|send|save|keep|read|speak|search|web|pdf)\b/i.test(
      description,
    )
  )
    return null;
  if (/^[一-鿿]/.test(description.trim())) {
    return [
      "设计一个反复使用的文字处理按钮。只返回 JSON，四个值都写中文。用户要的目标语言只用于以后执行时的结果。",
      '{"name":"简短的中文按钮名","does":"用一句中文说明用途","input":"用中文说清可以说什么","recipe":"处理输入 text 并只把答案放进 result 的中文指令"}',
      "保留用户指定的名字和要求。列举时每行一个短点。不要写代码、调用工具或现在执行。",
      description.trim(),
    ].join("\n");
  }
  return [
    "Design a reusable text transformation button. Only return a JSON object with four short strings in the language of the request.",
    '{"name":"short button title","does":"what it does","input":"what to say","recipe":"instruction to transform the text field and put only the answer in result"}',
    "Preserve any requested name and target language. Use short separate points for lists. No code, tools or actions. Do not do the task now.",
    description.trim(),
  ].join("\n");
}

function textButtonPlan(
  raw: Record<string, unknown>,
  request: string,
): RoutinePlan {
  let name = plainLine(raw.name, 120);
  let description = plainLine(raw.does);
  const recipe = plainLine(raw.recipe, 2000);
  if (!name || !description || !recipe || !plainLine(raw.input))
    throw new Error("PLAN_PARSE_FAILED");
  // A smaller model can write the preview in the target language. Keep the
  // user's own words for review without changing the recipe or the result.
  const chinese = /[一-鿿]/;
  const purpose = request.match(
    /^[^，,。！？!?]*?按[钮鈕][，,。\s]*(.+)$/u,
  )?.[1];
  if (purpose && chinese.test(purpose)) {
    if (!chinese.test(name) && !/叫|名为|名為|名字|命名/.test(request))
      name = /翻译|翻譯/.test(purpose) ? "翻译按钮" : "改写按钮";
    if (!chinese.test(description)) description = purpose;
    if (
      !chinese.test(plainLine(raw.input)) ||
      /^请?输入/.test(plainLine(raw.input))
    )
      raw.input = chinese.test(plainLine(raw.input))
        ? plainLine(raw.input).replace(/^请?输入/, "说出或输入")
        : "说一句话，或输入文字";
  }
  const field = (key: string) => ({
    type: "object",
    properties: { [key]: { type: "string" } },
    required: [key],
  });
  return {
    name,
    description,
    mode: "one-shot",
    steps: [
      {
        title: name,
        method: {
          name,
          description,
          recipe,
          tags: [],
          inputSchema: field("text"),
          outputSchema: field("result"),
        },
      },
    ],
  };
}

function plainLine(value: unknown, max = 300): string {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

/**
 * Draft a Method or Routine from the Owner's description for review. `ask`
 * is the model call (injectable for tests).
 */
export async function draftFromDescription(
  kind: "method" | "routine",
  description: string,
  libraryDirectory: string,
  signal?: AbortSignal,
  ask?: (prompt: string) => Promise<string>,
): Promise<DescriptionDraft> {
  if (!description.trim()) throw new Error("DESCRIPTION_DRAFT_EMPTY");
  const compact = kind === "routine" ? textButtonPrompt(description) : null;
  const prompt =
    kind === "method"
      ? methodDraftPrompt(description, SUMMARY_FIELDS)
      : (compact ??
        routinePlanPrompt(description, libraryDirectory, SUMMARY_FIELDS));
  const options = { allowWeb: false, ...(signal ? { signal } : {}) };
  const answer = ask
    ? await ask(prompt)
    : kind === "method"
      ? (
          await runAskVaenyxChat(
            [{ content: prompt, role: "owner" }],
            undefined,
            options,
          )
        ).answer
      : (
          await getDefaultProvider().sendChat(
            [{ content: prompt, role: "owner" }],
            undefined,
            options,
          )
        ).answer;

  let plan: RoutinePlan;
  let raw: Record<string, unknown>;
  if (kind === "method") {
    const parsed = parseMethodDraftAnswer(answer);
    raw = parsed.raw;
    plan = {
      name: parsed.draft.name,
      description: parsed.draft.description,
      mode: "one-shot",
      steps: [{ title: parsed.draft.name, method: parsed.draft }],
    };
  } else {
    ({ plan, raw } = parseRoutinePlanAnswer(answer));
    if (compact) {
      plan = textButtonPlan(raw, description);
      raw.does = plan.description;
    }
  }
  const capabilities = checkRoutineDraft(plan, libraryDirectory);
  return {
    kind,
    plan,
    summary: {
      does: plainLine(raw.does) || plan.description,
      input: plainLine(raw.input),
      // A description has no corrections to keep; that line is H-017's.
      corrections: [],
      capabilities,
    },
  };
}
