import { refreshPhone } from "./phone-ui.mjs";
import { createView, setSlot, onAction } from "./views.mjs";
const { document, Option, fetch, confirm, alert } = globalThis;
const zh = globalThis.navigator.language.startsWith("zh");
const t = (en, cn) => (zh ? cn : en);
document.documentElement.lang = zh ? "zh" : "en";
const info = await (await fetch("/v1/companion")).json();
const shell = createView("shell", "lite", {
  appName: "Vaenyx Lite",
  version: "v" + info.version,
  navigation: false,
  accountControls: false,
});
const main = document.querySelector("#console");
setSlot(shell, "content", main);
document.body.append(shell);
const $ = (selector) => main.querySelector(selector);
const status = $("#status"),
  code = $("#code"),
  inbox = $("#inbox"),
  list = $("#list");
let secret = "",
  busy = false,
  selected = "",
  timer;
onAction(shell, "version", () =>
  alert(
    t(
      "Refresh your ChatGPT model list in Suite. Company recommendations update Primary only.",
      "可以在 Suite 刷新本人的 ChatGPT 型号。公司建议仅更新主用型号。",
    ),
  ),
);
function el(tag, text, style) {
  const n = document.createElement(tag);
  if (text) n.textContent = text;
  if (style) n.className = style;
  return n;
}
function button(label, fn, primary = false) {
  const b = el(
    "button",
    label,
    "vf-button" + (primary ? " vf-button-primary" : ""),
  );
  b.type = "button";
  b.onclick = fn;
  return b;
}
function field(parent, label, type = "text") {
  const wrap = el("label", null, "vf-field");
  wrap.append(el("span", label, "vf-label"));
  const element = el(type === "select" ? "select" : "input", null, "vf-input");
  if (type !== "select") {
    element.type = type;
    element.autocomplete = "off";
  }
  wrap.append(element);
  parent.append(wrap);
  return element;
}
$("#welcome").textContent = t("Open Your Connections", "管理你的连接");
$("#lead").textContent = t(
  "Enter the latest 8 digits in your Lite window. Keep that window open.",
  "输入 Lite 启动窗口最新显示的 8 位配对码。使用期间保持窗口开启。",
);
$("#unlock").textContent = t("Unlock", "解锁");
code.placeholder = t("8-digit code", "8 位配对码");
$("#title").textContent = t("App Requests", "应用请求");
$("#refresh").textContent = t("Refresh", "刷新");
$("#refresh").onclick = () => call();
$("#login").onsubmit = (e) => {
  e.preventDefault();
  void pair({ code: code.value.trim() });
};
async function pair(payload = { action: "ready" }) {
  if (busy) return;
  busy = true;
  $("#unlock").disabled = true;
  globalThis.clearTimeout(timer);
  try {
    const response = await fetch("/pair", {
      method: "POST",
      credentials: "omit",
      redirect: "error",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const result = await response.json();
    if (result.retryAfter) {
      status.textContent = t(
        "Too many attempts. Wait a minute for a new code.",
        "尝试次数过多，一分钟后将显示新配对码。",
      );
      timer = globalThis.setTimeout(
        () => void pair(),
        result.retryAfter * 1000,
      );
      return;
    }
    if (!response.ok) throw Error(errors[result.error] || result.error);
    if (result.token) {
      secret = result.token;
      code.value = "";
      busy = false;
      await call();
    } else {
      status.textContent = t(
        "This code expires in three minutes.",
        "配对码 3 分钟内有效。",
      );
      code.focus();
    }
  } catch (e) {
    code.value = "";
    code.focus();
    status.textContent = e.message;
  } finally {
    busy = false;
    $("#unlock").disabled = false;
  }
}
const own = "vaenyx-lite:owner";
const fullEdition = el("details");
fullEdition.append(
  el("summary", t("Install Full Vaenyx", "安装 Vaenyx 完整版")),
  el("p", t(
    "In Windows, open Start → Vaenyx Lite → Install Full Vaenyx. You can also run Vaenyx Setup and choose the full edition. Both keep their own settings.",
    "在 Windows 打开「开始 → Vaenyx Lite → 安装 Vaenyx 完整版」，也可重新运行安装程序并选择完整版。两个版本各自保留设置。",
  )),
);
$("#trial").append(
  el("h2", t("Use Lite Here", "直接使用 Lite")),
  el(
    "p",
    t(
      "Choose a task to connect your model. For another app, request access in that app first.",
      "选择任务，再连接模型。若要接入其他应用，请先在对方应用发起连接。",
    ),
    "notice",
  ),
  ...["text_analysis", "web_search"].map((capability) =>
    button(
      capability === "web_search"
        ? t("Search the Web", "联网搜索")
        : t("Ask a Question", "文字提问"),
      () => call({ action: "own-start", capability }),
    ),
  ),
  fullEdition,
);
const errors = {
  already_pending: t(
    "This task is already listed below.",
    "这项任务已经在下方列表中。",
  ),
  codex_account_required: t(
    "Sign in to ChatGPT again.",
    "请重新登录 ChatGPT。",
  ),
  codex_sign_in_pending: t(
    "Finish sign-in on the OpenAI page first.",
    "请先在 OpenAI 页面完成登录。",
  ),
  codex_missing: t(
    "Install the official Codex CLI for Lite.",
    "请为 Lite 安装官方 Codex CLI。",
  ),
  codex_incompatible: t(
    "This Codex build cannot confirm isolation. Check the installation.",
    "当前 Codex 版本无法确认隔离，请检查安装。",
  ),
  codex_unavailable: t(
    "Codex is unavailable. Reconnect before trying again.",
    "Codex 不可用，请重新连接。",
  ),
  codex_refused: t(
    "Codex declined the request. Check your account and quota.",
    "Codex 未能接受请求，请检查账号和额度。",
  ),
  codex_timeout: t(
    "Codex timed out. Check before retrying.",
    "Codex 超时，请核实结果后再重试。",
  ),
  codex_tool_blocked: t(
    "An unsupported tool was blocked.",
    "已阻止未获授权的工具。",
  ),
  RELAY_VERIFIABLE_SOURCES_REQUIRED: t(
    "No verifiable web sources were returned.",
    "没有可核实的网页来源。",
  ),
  new_code: t(
    "Enter the new code shown in your console.",
    "请查看启动窗口的新配对码。",
  ),
  incorrect_code: t(
    "Incorrect code. Check the latest code.",
    "配对码不正确，请查看最新配对码。",
  ),
  unauthorized: t("Check your console code.", "请检查启动窗口中的管理码。"),
  expired: t(
    "Expired. Request access again from your app.",
    "请求已过期。请从应用重新申请。",
  ),
  invalid_request: t("Check the connection settings.", "请核对连接信息。"),
  subscription_required: t(
    "Select a subscription in Vaenyx first.",
    "请先在 Vaenyx 选择订阅。",
  ),
  test_failed: t("The model did not pass this test.", "模型未通过这次测试。"),
  RELAY_CAPABILITY_UNSUPPORTED: t(
    "Search is unavailable here.",
    "此连接不支持搜索。",
  ),
  unreachable: t(
    "Model service unavailable. Check the address.",
    "连不上模型服务，请检查地址。",
  ),
};
async function manage(body) {
  const response = await fetch("/manage", {
    method: "POST",
    credentials: "omit",
    redirect: "error",
    headers: {
      "Content-Type": "application/json",
      authorization: "Bearer " + secret,
    },
    body: JSON.stringify(body),
  });
  const data = await response.json();
  if (!response.ok)
    throw Object.assign(Error(errors[data.error] || data.error), {
      status: response.status,
    });
  return data;
}
function showWork(work) {
  const panel = $("#work");
  let site;
  try {
    const url = new globalThis.URL(work?.site);
    if (url.protocol === "https:" && url.origin + "/#ai" === work.site)
      site = url;
  } catch { /* Unconfigured or unavailable on this device. */ }
  if (panel.dataset.site === (site?.href || "")) return;
  panel.dataset.site = site?.href || "";
  panel.replaceChildren(el("h2", "AI App Server · ChatGPT"));
  if (!site) {
    panel.append(el("p", t(
      "Work setup unavailable. Ask your administrator to check this Lite installation.",
      "工作连接尚未就绪，请管理员检查这台电脑上的 Lite 配置。",
    ), "notice"));
    return;
  }
  panel.append(el("p", t(
    "On this computer, choose Lite in Suite and connect your own ChatGPT plan. Allow your apps and keep Suite open. Review and test each Primary in the app’s Assign tab. Your Secondary stays unchanged.",
    "在本机的 Suite 选 Lite，连接自己的 ChatGPT，允许需要的 App。保留 Suite 标签页，回到 App 的「分配」核对并测试主用型号。备用保持不变。",
  ), "notice"));
  panel.append(el("p", t(
    "Text tasks use your plan allowance and may use extra credits if enabled.",
    "文字任务使用你的订阅额度，启用额外点数后也可能消耗点数。",
  ), "notice"));
  const link = el("a", t("Manage Connections In Suite", "在 Suite 中管理连接"), "vf-button");
  link.href = site.href;
  link.target = "_blank";
  link.rel = "noopener noreferrer";
  panel.append(link, el("p", site.host, "notice"));
}
async function call(body = { action: "list" }, note = "") {
  if (busy) return;
  busy = true;
  globalThis.clearTimeout(timer);
  for (const b of main.querySelectorAll("button,input,select"))
    b.disabled = true;
  status.textContent = t("Working…", "处理中…");
  try {
    const data = await manage(body);
    showWork(data.work);
    if (data.selected) selected = data.selected;
    if (!selected && data.items.filter((r) => !r.connected).length === 1)
      selected = data.items.find((r) => !r.connected).id;
    await refreshPhone({ root: $("#phone"), manage, t, refresh: () => call() });
    code.value = "";
    $("#login").hidden = true;
    inbox.hidden = false;
    status.textContent = note;
    list.replaceChildren();
    if (!data.items.length) {
      list.append(
        el(
          "p",
          t(
            "Ready. Choose Lite in your app, then return here to approve.",
            "已就绪。在你的应用中选择 Lite，然后回到这里批准连接。",
          ),
        ),
      );
    }
    if (data.items.every((r) => r.connected && r.origin !== own))
      timer = globalThis.setTimeout(() => call(), 3500);
    for (const r of data.items) {
      const row = el("article", null, "vf-panel");
      row.append(
        el(
          "h2",
          r.origin === own
            ? t("On This Device", "在本机使用")
            : r.origin.startsWith("phone|")
              ? t("Phone · ", "手机 · ") + r.origin.split("|")[1]
              : r.origin,
        ),
        el(
          "p",
          t("Request ", "请求 ") +
            r.id.slice(0, 8) +
            " · " +
            (r.capability === "web_search"
              ? t("Web Search", "联网搜索")
              : t("Text", "文字")) +
            " · " +
            t("Until ", "截止 ") +
            new Date(r.expires).toLocaleTimeString(),
        ),
      );
      if (r.connected)
        row.append(
          el(
            "strong",
            t("Approved · ", "已批准 · ") + r.label + " · " + r.model,
          ),
        );
      if (r.connected && r.origin === own) ask(row, r);
      else if (!r.connected && selected === r.id)
        setup(row, r, data.options, data.codexAvailable);
      const actions = el("div", null, "actions");
      actions.append(
        button(r.connected ? t("Revoke", "撤销") : t("Decline", "拒绝"), () => {
          if (
            confirm(t("End access for ", "结束此应用的授权 ") + r.origin + "?")
          )
            call({ action: "revoke", id: r.id });
        }),
      );
      if (!r.connected && selected !== r.id)
        actions.append(
          button(
            t("Review", "查看"),
            () => {
              selected = r.id;
              call();
            },
            true,
          ),
        );
      row.append(actions);
      list.append(row);
    }
    for (const s of data.saved) {
      const row = el("article", null, "vf-panel");
      row.append(
        el("h2", s.origin === own ? "Vaenyx Lite" : s.origin),
        el(
          "p",
          t(
            "Remembered until exit · Approval required",
            "本次已记住 · 下次需重新批准",
          ),
        ),
        el(
          "p",
          (s.capability === "web_search"
            ? t("Web Search", "联网搜索")
            : t("Text", "文字")) +
            " · " +
            s.label +
            " / " +
            s.model,
        ),
        button(t("Forget", "忘记连接"), () => {
          if (
            confirm(
              t("Forget connection for ", "忘记此应用的连接 ") + s.origin + "?",
            )
          )
            call({ action: "revoke", id: s.id });
        }),
      );
      list.append(row);
    }
  } catch (e) {
    if (e.status === 401) {
      secret = "";
      $("#work").replaceChildren();
      delete $("#work").dataset.site;
      list.replaceChildren();
      $("#phone").replaceChildren();
      $("#login").hidden = false;
      inbox.hidden = true;
      busy = false;
      await pair();
      return;
    }
    status.textContent =
      e.message + " · " + t("Check before retrying.", "重试前请核查结果。");
  } finally {
    busy = false;
    for (const b of main.querySelectorAll("button,input,select"))
      if (!b.dataset.locked) b.disabled = false;
  }
}
function ask(row, r) {
  const input = el("textarea", null, "vf-input");
  input.placeholder = t("Ask a question…", "输入问题…");
  input.maxLength = 20000;
  const output = el("div");
  const run = button(
    t("Send", "发送"),
    async () => {
      if (!input.value.trim() || busy) return;
      busy = true;
      run.disabled = true;
      run.textContent = t("Working…", "处理中…");
      output.replaceChildren();
      try {
        const { answer } = await manage({
          action: "own-run",
          id: r.id,
          input: input.value,
        });
        output.append(el("pre", answer.text));
        for (const url of answer.citations || []) output.append(el("p", url));
      } catch (e) {
        output.append(
          el(
            "p",
            e.message +
              " · " +
              t("Check before retrying.", "重试前请核查结果。"),
          ),
        );
      } finally {
        busy = false;
        run.disabled = false;
        run.textContent = t("Send", "发送");
      }
    },
    true,
  );
  row.append(input, run, output);
}
function setup(row, r, providers, hasCodex) {
  const form = createView("ai-settings", "assign");
  form.querySelector("h1").textContent = t("AI Settings", "AI 设置");
  form.querySelector("#assign-assign-title").textContent = t(
    "1 · Assign AI",
    "1 · 分配 AI",
  );
  form.querySelector("#assign-connect-title").textContent = t(
    "2 · Connect AI",
    "2 · 连接 AI",
  );
  form.querySelector(".vf-label").textContent = t("Main Model", "主模型");
  const model = form.querySelector("select");
  model.add(
    new Option(t("Connect and test below", "请先在下方连接并测试"), ""),
  );
  if (r.test?.ok) {
    model.add(new Option(r.label + " / " + r.test.model, r.test.model));
    model.value = r.test.model;
  }
  setSlot(
    form,
    "work-assignments",
    el(
      "p",
      t(
        "10 calls for 10 minutes. Direct ChatGPT sign-in ends with access. Each new request needs approval.",
        "批准后 10 分钟内最多调用 10 次。直连 ChatGPT 登录随授权结束。下次需重新批准。",
      ),
      "notice",
    ),
  );
  const lock = (b) => {
    b.disabled = true;
    b.dataset.locked = "true";
  };
  const save = form.querySelector('[data-vf-action="save-ai"]');
  save.textContent = t("Approve Access", "批准授权");
  if (!r.test?.ok) lock(save);
  model.onchange = () => {
    save.disabled = !model.value || !r.test?.ok;
    save.dataset.locked = save.disabled ? "true" : "";
  };
  onAction(form, "save-ai", () => {
    if (!save.disabled && model.value && r.test?.ok)
      call(
        {
          action: "approve",
          id: r.id,
          model: model.value,
          testedAt: r.test.at,
          proof: r.test.proof,
        },
        r.origin === own
          ? t("Ready. Enter your question.", "已就绪。请输入问题。")
          : t(
              "Approved. Return to the app within a minute.",
              "已批准，请在一分钟内返回应用。",
            ),
      );
  });
  form.querySelector('[data-vf-action="cancel-ai"]').textContent = t(
    "Cancel",
    "取消",
  );
  onAction(form, "cancel-ai", () => {
    selected = "closed";
    call();
  });
  const notice = el(
    "p",
    t(
      "Tests and calls can use quota or incur charges. Remote providers may store or train on inputs. Check their terms.",
      "测试和调用可能消耗额度或收费。外部供应商可能留存输入或用于训练，请核对其政策。",
    ),
    "notice",
  );
  form.querySelector("#assign-connect-title").after(notice);
  let modelArea = null;
  function clearProof(changedSource = false) {
    r.test = null;
    model.options.length = 1;
    model.value = "";
    lock(save);
    if (changedSource && modelArea) {
      modelArea.remove();
      modelArea = null;
      status.textContent = t(
        "Find and test the model again before approval.",
        "请重新查找并测试型号，再批准连接。",
      );
    }
  }
  for (const [slot, name] of [
    ["vaenyx", t("Subscriptions", "订阅")],
    ["api", "API"],
    ["local", t("Local Models", "本机模型")],
  ]) {
    const group = form.querySelector('[data-ai-source="' + slot + '"]');
    const details = el("details"),
      summary = el("summary", name);
    details.append(summary);
    if (slot === "vaenyx" && r.origin.startsWith("phone|")) {
      details.append(
        el(
          "p",
          t(
            "Personal subscriptions are unavailable on this channel.",
            "此通道不提供个人订阅。",
          ),
        ),
      );
    } else if (slot === "local" && r.capability === "web_search") {
      details.append(el("p", errors.RELAY_CAPABILITY_UNSUPPORTED));
    } else {
      let provider, address, port;
      if (slot === "vaenyx") {
        details.open = !!r.login;
        details.append(el("strong", "ChatGPT · Codex"));
        if (r.login) {
          const link = el("a", t("Sign In at OpenAI", "前往 OpenAI 登录"));
          link.href = r.login.verificationUrl;
          link.target = "_blank";
          link.rel = "noopener noreferrer";
          details.append(
            el(
              "p",
              t(
                "Enter this private code only on OpenAI. Never send it to an app.",
                "请仅在 OpenAI 页面输入此码，不要发给应用。",
              ),
            ),
            el("code", r.login.userCode, "device"),
            link,
            button(
              t("Signed In · Find Models", "已登录，查找模型"),
              () => call({ action: "personal-models", id: r.id }),
              true,
            ),
          );
        } else {
          const login = button(
            t("Sign In With ChatGPT", "使用 ChatGPT 登录"),
            () => {
              if (
                !confirm(
                  t(
                    "Only for my own local, non-commercial use. No shared access. Continue for ",
                    "仅限我本人在本机非商业使用，不与他人共享。继续连接 ",
                  ) +
                    (r.origin === own ? "Vaenyx Lite" : r.origin) +
                    "?",
                )
              )
                return;
              clearProof(true);
              call({ action: "personal-login", personalUse: true, id: r.id });
            },
          );
          const local =
            r.origin === own || r.origin.startsWith("http://127.0.0.1:");
          if (!hasCodex || !local) lock(login);
          details.append(
            login,
            el(
              "p",
              !local
                ? t(
                    "Available only to local personal apps.",
                    "仅向本机个人应用开放。",
                  )
                : !hasCodex
                  ? errors.codex_missing
                  : t(
                      "Personal, non-commercial use only. Uses your own plan.",
                      "仅供本人非商业使用，消耗个人订阅额度。",
                    ),
            ),
          );
        }
        const relay = el("details");
        relay.append(
          el(
            "summary",
            t("Use Vaenyx on My Private Network", "从本人私网连接 Vaenyx"),
          ),
        );
        details.append(relay);
        relay.append(
          el(
            "p",
            t(
              "Your own dedicated App on your private network only. Use the key issued for this exact site.",
              "仅限本人私网。请使用专为上方应用签发的独立 App Key。",
            ),
          ),
        );
        address = field(
          relay,
          t(
            "Your Vaenyx HTTPS address (.ts.net)",
            "Vaenyx HTTPS 地址（.ts.net）",
          ),
        );
      }
      if (slot === "api") {
        provider = field(details, t("Provider", "供应商"), "select");
        provider.add(new Option(t("Select…", "请选择…"), ""));
        for (const p of providers) {
          const opt = new Option(p.name, p.id);
          opt.disabled = !p.capabilities.includes(r.capability);
          provider.add(opt);
        }
      }
      if (slot === "local") {
        port = field(
          details,
          t("OpenAI-compatible port on 127.0.0.1", "本机 OpenAI 兼容端口"),
          "number",
        );
        port.value = "11434";
        port.min = "1024";
        port.max = "65535";
      }
      const panel =
        slot === "vaenyx" ? details.querySelector("details") : details;
      const key = field(
        panel,
        slot === "local"
          ? t("API Key (optional)", "API Key（选填）")
          : slot === "api"
            ? "API Key"
            : "Vaenyx App Key",
        "password",
      );
      for (const control of [provider, address, port, key].filter(Boolean)) {
        control.addEventListener("input", () => clearProof(true));
        control.addEventListener("change", () => clearProof(true));
      }
      if (provider)
        provider.onchange = () => {
          key.value = "";
        };
      panel.append(
        button(t("Find Models", "找型号"), () => {
          clearProof(true);
          return call({
            action: "connect",
            id: r.id,
            kind: slot === "vaenyx" ? "relay" : slot,
            provider: provider?.value,
            address: address?.value.trim(),
            port: port?.valueAsNumber,
            key: key.value.trim(),
          });
        }),
      );
    }
    group.replaceChildren(details);
  }
  if (r.models) {
    const box = el("div"),
      candidate = field(box, r.label, "select");
    candidate.add(new Option(t("Select a model", "选择模型"), ""));
    for (const id of r.models) candidate.add(new Option(id, id));
    if (r.test) candidate.value = r.test.model;
    modelArea = box;
    const test = button(t("Test", "测试"), () => {
      if (candidate.value && modelArea) {
        clearProof();
        evidence.textContent = t("Retest required", "需要重测");
        call(
          { action: "test", id: r.id, model: candidate.value },
          t("Test passed. Review and approve.", "测试通过，请核对后批准。"),
        );
      }
    });
    const evidence = el("p");
    candidate.onchange = () => {
      if (candidate.value !== r.test?.model) {
        clearProof();
      }
      test.disabled = !candidate.value;
      test.dataset.locked = test.disabled ? "true" : "";
      evidence.textContent =
        r.test?.model === candidate.value
          ? (r.test.ok
              ? t("Passed", "通过")
              : t("Retest required", "需要重测")) +
            " · " +
            new Date(r.test.at).toLocaleTimeString()
          : t("Not tested", "尚未测试");
    };
    candidate.onchange();
    box.append(test, evidence);
    notice.after(box);
  }
  row.append(form);
}
void pair();
