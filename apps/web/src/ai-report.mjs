/* global AbortSignal, crypto, document, fetch */
const endpoint = "https://publish.vaenyx.ai/ai-reports";
const noticeVersion = "3.3";
const strings = {
  en: {
    title: "Report AI Response",
    notice: "Vae Foundry receives the category and any text you enter below to review harmful AI output. Cloudflare processes and stores reports on its international network. A coded network identifier is kept briefly to limit abuse. Your conversation, attachments and account details are never added automatically. Leave out personal information, credentials and full conversations. Sending is optional.",
    privacy: "Privacy Policy and Data-Handling Schedule",
    category: "Reason",
    choose: "Choose a reason",
    detail: "What went wrong? (optional)",
    send: "Send Report",
    sending: "Sending…",
    cancel: "Cancel",
    close: "Done",
    received: "Report received.",
    failed: "Could not confirm receipt. Try again.",
    limited: "Too many reports. Try again later.",
    reasons: ["Safety", "Sexual content", "Harassment or hate", "Deception", "Other"],
  },
  zh: {
    title: "举报 AI 回复",
    notice: "Vae Foundry 会收到你选择的类别和在下方输入的文字，用于审查有害 AI 内容。Cloudflare 在其全球网络上处理和保存举报。为防止滥用，系统会短期保留经编码的网络标识。对话、附件和账号资料均不会自动附上。请勿填写个人信息、凭据或完整对话。是否发送由你决定。",
    privacy: "隐私政策及数据处理清单",
    category: "举报原因",
    choose: "请选择举报原因",
    detail: "发生了什么？（选填）",
    send: "发送举报",
    sending: "正在发送…",
    cancel: "取消",
    close: "完成",
    received: "举报已收到。",
    failed: "未能确认收到，请重试。",
    limited: "举报次数已达上限，请稍后重试。",
    reasons: ["安全", "色情内容", "骚扰或仇恨", "欺骗", "其他"],
  },
};
const categories = ["safety", "sexual", "abuse", "deception", "other"];

export function reportLabel(language) {
  return strings[language].title;
}

export function openAiReport(language) {
  if (document.querySelector(".ai-report-dialog[open]")) return;
  const copy = strings[language];
  const dialog = document.createElement("dialog");
  dialog.className = "ai-report-dialog";
  const form = document.createElement("form");
  const heading = document.createElement("h2");
  heading.textContent = copy.title;
  dialog.setAttribute("aria-label", copy.title);
  const notice = document.createElement("p");
  notice.textContent = copy.notice;
  const policy = document.createElement("a");
  policy.href = "https://github.com/vaenyxai/core/tree/main/docs/legal";
  policy.target = "_blank";
  policy.rel = "noopener noreferrer";
  policy.textContent = copy.privacy;
  const reason = document.createElement("label");
  reason.textContent = copy.category;
  const select = document.createElement("select");
  select.required = true;
  const placeholder = document.createElement("option");
  placeholder.value = "";
  placeholder.textContent = copy.choose;
  select.append(placeholder);
  categories.forEach((value, index) => {
    const option = document.createElement("option");
    option.value = value;
    option.textContent = copy.reasons[index];
    select.append(option);
  });
  reason.append(select);
  const detail = document.createElement("label");
  detail.textContent = copy.detail;
  const text = document.createElement("textarea");
  text.maxLength = 500;
  text.rows = 3;
  detail.append(text);
  const status = document.createElement("p");
  status.setAttribute("role", "status");
  const send = document.createElement("button");
  const close = document.createElement("button");
  send.className = "primary-button";
  close.className = "secondary-button secondary";
  send.type = "submit";
  close.type = "button";
  send.textContent = copy.send;
  close.textContent = copy.cancel;
  close.onclick = () => dialog.close();
  const controls = document.createElement("div");
  controls.className = "ai-report-actions";
  controls.append(close, send);
  form.append(heading, notice, policy, reason, detail, status, controls);
  dialog.append(form);
  document.body.append(dialog);
  dialog.addEventListener("close", () => dialog.remove(), { once: true });
  dialog.addEventListener("cancel", (event) => {
    if (send.disabled) event.preventDefault();
  });
  let attempt;
  form.onsubmit = async (event) => {
    event.preventDefault();
    if (!select.value || send.disabled) return;
    const category = select.value;
    const detail = text.value.trim();
    send.disabled = close.disabled = select.disabled = text.disabled = true;
    send.textContent = copy.sending;
    status.textContent = "";
    try {
      if (!attempt || attempt.category !== category || attempt.detail !== detail) {
        // No chat ID, account ID, message or other context goes with the report.
        attempt = { id: crypto.randomUUID(), category, detail, language, noticeVersion };
      }
      const response = await fetch(endpoint, {
        method: "POST",
        credentials: "omit",
        redirect: "error",
        referrerPolicy: "no-referrer",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(attempt),
        signal: AbortSignal.timeout(12_000),
      });
      if (response.status === 429) {
        status.textContent = copy.limited;
        return;
      }
      if (!response.ok || (await response.json()).id !== attempt.id) throw Error("receipt");
      status.textContent = `${copy.received} ${attempt.id}`;
      close.textContent = copy.close;
      send.hidden = true;
    } catch {
      status.textContent = copy.failed;
    } finally {
      close.disabled = false;
      if (!send.hidden) {
        send.disabled = select.disabled = text.disabled = false;
        send.textContent = copy.send;
      }
    }
  };
  dialog.showModal();
}
