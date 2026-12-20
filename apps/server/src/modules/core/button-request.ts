// Only unambiguous, self-contained requests can skip the general intent and
// chat calls. This produces a preview, never an installation or execution.
// Leave references, edits, schedules, negation and questions to the normal
// classifier, which can see the conversation and the installed tools.
const chinese =
  /^(?:请|請)?(?:你|麻烦你|麻煩你)?(?:帮我|幫我|让我|讓我|给我|給我|我想|我要)?(?:做|建|创建|創建|新建|加|弄)(?:一?[个個])?([^，。！？,!?]{0,16}?)(?:按钮|按鈕)[，,。 ]*(.*)$/u;
const english =
  /^(?:please )?(?:make|create|build|add)(?: me)? (?:a |an )?(?:new )?button(?:[ ,.:]+(.*))?$/i;

export function buttonDescription(
  content: string,
  previous?: { role: string; content: string },
) {
  if (
    previous?.role !== "assistant" ||
    ![askButtonPurpose(true), askButtonPurpose(false)].includes(
      previous.content,
    )
  )
    return content;
  const answer = content.trim();
  const continued = /[一-鿿]/.test(answer)
    ? "做个按钮，" + answer
    : "Make a button to " + answer;
  if (buttonRequest(answer) || /按钮|按鈕|\bbutton\b/i.test(answer))
    return content;
  return buttonRequest(continued) === "draft" ? continued : content;
}

export function buttonRequest(content: string): "draft" | "ask" | null {
  const text = content.trim().replace(/\s+/g, " ");
  if (
    text.length > 500 ||
    /[?？]|怎么|如何|什么|為什麼|为什么|能不能|不要|不用|别|取消|删除|修改|原来|上次|刚才|每天|每周|定时|自动|提醒|方法|这样|这个|那个|\b(?:how|why|not|don't|instead|this|that one|previous|existing|schedule|every|daily|remind|automatically|method)\b/i.test(
      text,
    )
  )
    return null;
  const zh = chinese.exec(text.replace(/\s/g, ""));
  if (zh) {
    if (!zh[1] && !zh[2]) return "ask";
    if (
      /(?:翻译|翻譯)/u.test(zh[2]!) &&
      !/(?:译|譯|成|为|為)(?:成|为|為)?[\p{Script=Han}]{1,8}(?:文|语|語|话|話)/u.test(
        zh[2]!,
      )
    )
      return null;
    if (
      /(?:把|将|將|我说|我說|我发|我给|我输入|每次|用来|帮我|幫我).{2,}(?:成|为|為|译|譯|写|整理|算|生成|总结|列出|读|提取|转换|检查|改写|翻).+/u.test(
        zh[2]!,
      )
    )
      return "draft";
  }
  const en = english.exec(text.replace(/[.!]+$/, ""));
  if (en && !en[1]) return "ask";
  if (
    en &&
    /^(?:that |to )?(?:translat\w*|convert\w*|turn\w*|rewrit\w*|summari[sz]\w*|extract\w*|read\w*|calculat\w*) .{3,}\b(?:into|to|in|as)\b .{2,}/i.test(
      en[1]!,
    )
  )
    return "draft";
  return null;
}

export function askButtonPurpose(zh: boolean) {
  return zh
    ? "这个按钮要帮你做什么？比如，把我说的中文翻译成英文。"
    : "What should the button do? For example, translate what I say into English.";
}

export function buttonProgress(zh: boolean) {
  return zh
    ? "按钮做好后，点「放到首页」才会保存。"
    : "Check the button first. Tap Add to Home to save it.";
}
