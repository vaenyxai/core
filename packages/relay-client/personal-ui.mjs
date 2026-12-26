import { privateAddress } from "./personal.mjs";
import { problem } from "./protocol.mjs";
import { renderAssignments } from "./assignment-ui.mjs";
import * as access from "./private-access.mjs";

export async function finishPersonalReturn(relay, doc = globalThis.document) {
  const node = doc.getElementById("vaenyx-return");
  if (!node) throw problem("invalid_return");
  const { code, state, origin } = node.dataset;
  for (const name of ["code", "state", "origin"]) delete node.dataset[name];
  return relay.complete({ code, state, relay_origin: privateAddress(origin) });
}

export function submitPersonalForm(
  { action, fields },
  doc = globalThis.document,
) {
  const target = new globalThis.URL(action);
  if (action !== privateAddress(target.origin) + "/v1/relay/connect/start")
    throw problem("invalid_origin");
  const form = doc.createElement("form");
  form.method = "post";
  form.action = action;
  form.hidden = true;
  for (const [name, value] of Object.entries(fields)) {
    const input = doc.createElement("input");
    input.type = "hidden";
    input.name = name;
    input.value = value;
    form.append(input);
  }
  doc.body.append(form);
  try {
    form.submit();
  } finally {
    form.remove();
  }
}

// Mount in an app's own AI settings. Native controls inherit its theme and language.
export async function mountPersonalRelay(
  root,
  relay,
  {
    lang = "en",
    scan,
    job = "default",
    submit = submitPersonalForm,
    beforeConnect,
  } = {},
) {
  const doc = root.ownerDocument,
    zh = lang.startsWith("zh"),
    t = (cn, en) => (zh ? cn : en);
  let expanded = false,
    disposed = false,
    busy = false;
  const box = doc.createElement("section");
  root.replaceChildren(box);
  const note = doc.createElement("p");
  note.setAttribute("role", "status");
  root.append(note);
  function add(tag, text) {
    const node = doc.createElement(tag);
    node.textContent = text;
    box.append(node);
    return node;
  }
  function report(e) {
    const messages = {
      private_address_required: t(
        "请填入 App Relay 显示的电脑号码或完整私网地址。",
        "Enter the computer number or full address shown in App Relay.",
      ),
      private_access_unverified: t(
        "这个地址没有返回可确认的 Vaenyx 响应。请核对电脑号码，并检查 Mini PC 上的 Vaenyx 是否已更新。",
        "This address did not return a recognizable Vaenyx response. Check the computer number and the Vaenyx version on that computer.",
      ),
      invalid_computer_number: t(
        "电脑号码有误。请核对数字，或粘贴完整地址。",
        "Check the digits or paste the full address.",
      ),
      authority_unavailable: t(
        "暂时连不上这个 App 的账号服务，请稍后再试。",
        "This app couldn't verify your account. Try again shortly.",
      ),
      session_ended: t(
        "请重新登录这个 App，再打开 AI 设置。",
        "Sign in to this app again and reopen AI Settings.",
      ),
      unauthorized: t(
        "这份授权已失效，请断开后重新连接。",
        "Access expired. Disconnect and reconnect.",
      ),
      RELAY_TAILNET_REQUIRED: t(
        "请在两台设备上登录你自己的同一个 Tailscale 账号。",
        "Use your own Tailscale login on both devices.",
      ),
      RELAY_MODEL_TEST_REQUIRED: t(
        "这项功能未通过测试，已保留原选择。",
        "The task test did not pass. Previous choice kept.",
      ),
      RELAY_CAPABILITY_OFF: t(
        "这项能力在 Vaenyx 中已关闭。",
        "This capability is off in Vaenyx.",
      ),
      RELAY_CAPABILITY_UNSUPPORTED: t(
        "这条连接不支持此功能。",
        "This connection does not support this task.",
      ),
      connection_changed: t(
        "设置已更改，请刷新后重试。",
        "Settings changed. Refresh before retrying.",
      ),
      storage_unavailable: t(
        "无法保存到此浏览器，请重新打开设置。",
        "Could not save. Reopen settings.",
      ),
      RELAY_PROFILE_NOT_CONNECTED: t(
        "请在 Vaenyx 检查订阅登录，再重新连接。",
        "Check the subscription in Vaenyx and reconnect.",
      ),
      RELAY_OFF: t(
        "请在 Vaenyx 的设置中开启 App Relay。",
        "Enable App Relay in Vaenyx Settings.",
      ),
      connection_pending: t(
        "已有连接请求，先取消再重试。",
        "Cancel the pending connection before retrying.",
      ),
      identity_changed: t(
        "账号已切换，请重新打开设置。",
        "Account changed. Reopen settings.",
      ),
    };
    note.textContent = e.unknown
      ? t(
          "结果未知，请先检查记录，避免重复操作。",
          "Outcome unknown. Check before retrying.",
        )
      : Object.hasOwn(messages, e.code)
        ? messages[e.code]
        : t(
            "无法连接。请检查电脑、Tailscale 和登录状态。",
            "Check your computer, Tailscale and sign-in.",
          );
  }
  function button(label, action) {
    const b = add("button", label);
    b.type = "button";
    b.onclick = async () => {
      if (busy || disposed) return;
      busy = true;
      const controls = box.querySelectorAll(
        "button:enabled,input:enabled,select:enabled",
      );
      for (const c of controls) c.disabled = true;
      b.textContent = t("请稍候…", "Working…");
      note.textContent = "";
      try {
        await action();
      } catch (e) {
        // A model action can already have refreshed the panel. Keep any
        // unknown outcome visible, and never rerun the action as a check.
        if (e.unknown || !["unreachable", "RELAY_TAILNET_REQUIRED"].includes(e.code)) {
          report(e);
        } else if (!box.querySelector("[data-vaenyx-issue]")) {
          await connectionError(e);
        }
      } finally {
        busy = false;
        b.textContent = label;
        for (const c of controls) c.disabled = false;
      }
    };
    return b;
  }
  function forget() {
    button(t("断开此账号", "Disconnect This Account"), async () => {
      await relay.disconnect();
      await render();
      note.textContent = t(
        "本浏览器已断开。要撤销授权，请在电脑的 App Relay 点吊销。",
        "Disconnected here. Revoke access in App Relay on your computer.",
      );
    });
  }
  async function networkHelp(error) {
    let probe;
    const issue = await access.privateAccessIssue?.(error, {
      probe: relay.accessProbe && (async () => {
        probe = await relay.accessProbe();
        await probe();
      }),
    });
    if (!issue || disposed) return false;
    const status = add("p", "");
    status.setAttribute("role", "status");
    access.showIssue(status, issue, t);
    button(t("重新检查", "Check Again"), render);
    if (issue === "network" && probe) {
      const group = add("div", "");
      group.append(access.vpnComparison({
        status, button, t, probe, active: () => !disposed && box.contains(group),
      }));
    }
    return true;
  }
  async function connectionError(error) {
    if (disposed) return;
    box.replaceChildren();
    add("strong", "Vaenyx · " + t("账号 ", "Account ") + relay.account);
    try {
      if (await networkHelp(error)) {
        forget();
        return;
      }
      report(error);
    } catch (reason) {
      report(reason);
    }
    if (disposed) return;
    button(t("重新检查", "Check Again"), render);
    forget();
  }
  async function render() {
    if (disposed) return;
    note.textContent = "";
    box.replaceChildren();
    add("strong", "Vaenyx · " + t("账号 ", "Account ") + relay.account);
    let s;
    try {
      s = await relay.status(job);
    } catch (e) {
      return connectionError(e);
    }
    if (disposed) return;
    if (!s.connected) {
      if (s.pending) {
        add("p", t("上一次连接未完成。", "A connection is pending."));
        button(t("取消并重新开始", "Cancel And Start Again"), async () => {
          await relay.cancel();
          await render();
        });
        return;
      }
      access.renderPrivateAccess({
        add,
        button,
        t,
        scan,
        address: s.address,
        active: () => !disposed,
        beforeConnect,
        async connect(address, phone) {
          if (beforeConnect?.() === false) return;
          const form = await relay.start(address);
          if (phone) form.fields.approval = "phone";
          try {
            if (disposed || beforeConnect?.() === false) {
              await relay.cancel();
              return;
            }
            await submit(form, doc);
          } catch (error) {
            await relay.cancel();
            throw error;
          }
          await render();
        },
      });
      return;
    }
    add("p", t("已连接到你的 Vaenyx", "Connected To Your Vaenyx"));
    if (job === "default" && s.jobs?.length > 1) {
      renderAssignments({
        box,
        relay,
        state: s,
        t,
        render,
        button,
        active: () => !disposed,
        expanded,
        expand: (value) => {
          expanded = value;
        },
      });
      forget();
      return;
    }
    add("p", s.address);
    const follow =
      job === "default"
        ? t("跟随 Vaenyx", "Follow Vaenyx")
        : t("跟随 App 设置", "Use App Setting");
    add(
      "p",
      (s.follows ? follow : t("自己选", "My Choice")) +
        " · " +
        (s.model ||
          t(
            "主模型未授权，请重新连接",
            "Reconnect to approve your main model",
          )),
    );
    if (!s.follows)
      button(follow, async () => {
        await relay.choose(null, job);
        await render();
      });
    const choose = button(t("自己选型号", "Choose Model"), async () => {
      const models = await relay.models();
      if (disposed) return;
      choose.remove();
      const select = add("select", "");
      select.setAttribute("aria-label", t("订阅型号", "Subscription Model"));
      for (const [index, m] of models.entries()) {
        const option = doc.createElement("option");
        option.textContent =
          m.label +
          (m.selectable
            ? ""
            : " · " + (m.reason || t("不可用", "Unavailable")));
        option.value = String(index);
        option.disabled = !m.selectable;
        option.selected = m.selectable && m.model === s.model;
        select.append(option);
      }
      add(
        "p",
        t(
          "先做一次文字测试，消耗订阅额度。通过后只改当前账号。",
          "Uses subscription allowance for a text test. Applies only to this account on success.",
        ),
      );
      if (models.some((m) => m.selectable))
        button(t("测试并使用", "Test And Use"), async () => {
          const model = models[Number(select.value)];
          if (!model?.selectable) throw problem("RELAY_MODEL_NOT_AVAILABLE");
          await relay.choose(model, job);
          await render();
        });
      button(t("取消", "Cancel"), render);
    });
    forget();
  }
  await render();
  return () => {
    disposed = true;
    if (box.parentNode === root) root.replaceChildren();
  };
}
