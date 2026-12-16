/* global setTimeout, clearTimeout */
import { phoneOrigin } from "./connection.mjs";

const tokenPattern = /^[A-Za-z0-9_-]{43}$/;
export function phoneSession(address, capability, request, now = Date.now) {
  const origin = phoneOrigin(address);
  if (
    !origin?.endsWith(":8443") ||
    !["text_analysis", "web_search"].includes(capability)
  )
    throw Error("invalid");
  let pending,
    grant,
    closed = false,
    busy = false,
    remaining = 10;
  async function call(path, data, auth) {
    if (closed || busy) throw Error("inactive");
    const url = origin + "/v1/phone/" + path;
    busy = true;
    try {
      const response = await request({
        url,
        method: "POST",
        disableRedirects: true,
        responseType: "text",
        connectTimeout: 5000,
        readTimeout: auth ? 150000 : 10000,
        data,
        headers: {
          "Content-Type": "application/json",
          "X-Vaenyx-Companion": "1",
          Accept: "application/json",
          ...(auth ? { Authorization: "Bearer " + auth } : {}),
        },
      });
      if (closed || response.url !== url) throw Error("inactive");
      if (response.status !== 200)
        throw Error(response.status === 409 ? "busy" : "rejected");
      return typeof response.data === "string"
        ? JSON.parse(response.data)
        : response.data;
    } finally {
      busy = false;
    }
  }
  return {
    close() {
      closed = true;
      pending = grant = null;
    },
    async start() {
      if (pending || grant) throw Error("inactive");
      const r = await call("start", { capability });
      if (
        closed ||
        !tokenPattern.test(r?.claim) ||
        !/^[a-f0-9-]{36}$/.test(r.id) ||
        !(r.expires > now())
      )
        throw Error("invalid");
      pending = r;
      return { code: r.id.slice(0, 8), expires: r.expires };
    },
    async claim() {
      if (!pending || pending.expires <= now()) throw Error("expired");
      const { id, claim } = pending;
      const r = await call("claim", { id, claim });
      if (r?.pending === true) return null;
      if (
        closed ||
        !tokenPattern.test(r?.token) ||
        r.capability !== capability ||
        !r.engine ||
        !r.model ||
        !r.routing_revision ||
        !(r.expires > now())
      )
        throw Error("invalid");
      pending = null;
      grant = r;
      return {
        engine: r.engine,
        model: r.model,
        expires: r.expires,
        remaining,
      };
    },
    async send(message) {
      if (!grant || grant.expires <= now() || !remaining || busy)
        throw Error("expired");
      if (!message.trim() || message.length > 20000) throw Error("invalid");
      remaining--;
      const r = await call(
        "run",
        {
          capability,
          selection: "configured",
          routing_revision: grant.routing_revision,
          [capability === "web_search" ? "query" : "prompt"]: message,
        },
        grant.token,
      );
      if (
        closed ||
        r?.model !== grant.model ||
        r.engine !== grant.engine ||
        typeof r.text !== "string"
      )
        throw Error("invalid");
      const sources = Array.isArray(r.results)
        ? r.results
            .map((item) => item?.url)
            .filter((s) => typeof s === "string" && /^https?:\/\//.test(s))
        : [];
      return { text: [r.text, ...sources].join("\n\n"), remaining };
    },
  };
}

export function installPhone($, t, status, request) {
  let session, address, timer, step;
  const choose = $("capability"),
    button = $("run"),
    input = $("message"),
    details = $("details");
  const answerOptions = $("answer-options");
  $("textMode").textContent = t("Ask a Question", "文字提问");
  $("searchMode").textContent = t("Search the Web", "搜索网页");
  choose.setAttribute("aria-label", t("Task", "任务"));
  input.placeholder = t("Type your question", "输入问题");
  input.setAttribute("aria-label", input.placeholder);
  $("end").textContent = t("Clear Session", "清除本次连接");
  function clear() {
    clearTimeout(timer);
    session?.close();
    session = address = null;
    $("lite").hidden = true;
    $("answer").textContent = details.textContent = input.value = "";
    input.hidden = $("end").hidden = answerOptions.hidden = true;
    answerOptions.open = false;
    choose.disabled = button.disabled = false;
    step = "start";
    button.textContent = t("Request Access", "请求连接");
  }
  function open(origin) {
    clear();
    address = origin;
    $("lite").hidden = false;
    details.textContent = t(
      "Text supports a local model or an API key. Search needs a supported API key. Your provider may charge.",
      "文字可用本地模型或 API Key，搜索需支持联网的 API Key。供应商可能收费。",
    );
  }
  function expire(at) {
    clearTimeout(timer);
    timer = setTimeout(
      () => {
        open(address);
        status(t("Expired. Request access again.", "已过期，请重新连接。"));
      },
      Math.max(0, at - Date.now()),
    );
  }
  $("end").onclick = () => {
    open(address);
    status("");
  };
  button.onclick = async () => {
    if (button.disabled || !address) return;
    if (step === "send" && !input.value.trim()) {
      input.focus();
      return;
    }
    const current = (session ??= phoneSession(address, choose.value, request));
    const previous = button.textContent;
    choose.disabled = button.disabled = true;
    button.textContent = t("Working…", "处理中…");
    status("");
    try {
      if (step === "start") {
        const { code, expires } = await current.start();
        if (session !== current) return;
        expire(expires);
        details.textContent =
          t(
            "Match this number in Lite and approve within 5 minutes. ",
            "请在 5 分钟内核对电脑上的编号并批准。 ",
          ) + code;
        $("end").hidden = false;
        step = "claim";
        button.textContent = t("Check Approval", "检查是否已批准");
      } else if (step === "claim") {
        const grant = await current.claim();
        if (session !== current) return;
        if (!grant) {
          button.textContent = previous;
          status(
            t("Waiting for approval on your computer.", "等待电脑端批准。"),
          );
          return;
        }
        expire(grant.expires);
        step = "send";
        input.hidden = false;
        details.textContent =
          grant.engine +
          " · " +
          grant.model +
          t(
            " · Up to 10 requests in 10 minutes. May use paid quota.",
            " · 10 分钟内最多 10 次，可能使用付费额度。",
          );
        button.textContent = t("Send", "发送");
      } else {
        const result = await current.send(input.value);
        if (session !== current) return;
        $("answer").textContent = result.text;
        answerOptions.open = false;
        answerOptions.hidden = !result.text.trim();
        input.value = "";
        button.textContent = previous;
        status(t("Requests left · ", "剩余次数 · ") + result.remaining);
        if (!result.remaining) step = "done";
      }
    } catch (error) {
      if (session !== current) return;
      const attempted = step === "send";
      open(address);
      status(
        attempted
          ? t(
              "No confirmed result. Quota may have been used. Nothing was retried.",
              "未取得可确认的结果，可能已消耗额度。未自动重试。",
            )
          : error.message === "busy"
            ? t(
                "Clear the previous request on your computer first.",
                "请先在电脑上结束原来的请求。",
              )
            : t(
                "Check Phone Access, the device and approval on your computer.",
                "请检查电脑端的手机访问、设备和授权状态。",
              ),
      );
    } finally {
      if (session === current) button.disabled = step === "done";
    }
  };
  return { clear, open };
}
