const { document, confirm } = globalThis;
let handling = false;
function element(tag, text, classes) {
  const item = document.createElement(tag);
  if (text) item.textContent = text;
  if (classes) item.className = classes;
  return item;
}
async function qrFor(url) {
  const { encodeQr, qrSvgPath } = await import("./qr.mjs");
  const qr = encodeQr(url);
  const tag = (name) =>
    document.createElementNS("http://www.w3.org/2000/svg", name);
  const svg = tag("svg"),
    path = tag("path");
  svg.setAttribute("viewBox", "-4 -4 " + (qr.size + 8) + " " + (qr.size + 8));
  svg.setAttribute("shape-rendering", "crispEdges");
  svg.setAttribute("aria-hidden", "true");
  path.setAttribute("d", qrSvgPath(qr));
  path.setAttribute("fill", "black");
  svg.append(path);
  return svg;
}
export async function refreshPhone({ root, manage, t, refresh }) {
  if (handling) return;
  const state = await manage({ action: "phone-status" });
  const current = state.url || "off";
  if (root.dataset.mode === current && root.childElementCount) return;
  const box = element("details", null, "vf-panel");
  const changing = root.childElementCount > 0;
  box.open = !!state.url && (!changing || current !== root.dataset.mode);
  const toggle = element(
    "button",
    state.url
      ? t("Turn Off Phone Access", "关闭手机连接")
      : t("Check My Connection", "检查我的连接"),
    "vf-button",
  );
  toggle.type = "button";
  const status = element("p", null, "notice");
  status.setAttribute("role", "status");
  const summary = element(
    "summary",
    state.url
      ? t(
          "Phone Connected to Tailscale · Ready to Scan",
          "手机通道已开启 · 可扫码",
        )
      : t("Connect My Phone · Off", "连接我的手机 · 已关闭"),
  );
  box.append(summary);
  box.append(
    element(
      "p",
      state.url
        ? t(
            "Scan in the Vaenyx app using the same Tailscale account. Match the request number before approving.",
            "请在使用同一 Tailscale 账号的 Vaenyx 手机应用中扫码。批准前核对请求编号。",
          )
        : t(
            "Use your own Tailscale account on both devices. Checking reads the local Tailscale status. You decide whether to open a private connection.",
            "请在两台设备登录本人的同一个 Tailscale 账号。先读取本机 Tailscale 状态，由你决定是否开启私网连接。",
          ),
    ),
  );
  if (state.url) {
    try {
      box.append(await qrFor(state.url));
    } catch {
      status.textContent = t(
        "Enter this address manually.",
        "请手动输入下方地址。",
      );
    }
    box.append(element("p", state.url), element("p", state.login));
  }
  box.append(
    element(
      "p",
      t(
        "Local text models or your API key only. Turning off ends all phone grants.",
        "仅支持本机文字模型或你的 API Key。关闭即撤销全部手机授权。",
      ),
    ),
    toggle,
    status,
  );
  root.replaceChildren(box);
  root.dataset.mode = current;
  toggle.onclick = async () => {
    if (handling) return;
    handling = true;
    toggle.disabled = true;
    toggle.dataset.locked = "true";
    status.textContent = t("Checking…", "检查中…");
    let changed = false;
    try {
      if (state.url) {
        await manage({ action: "phone-stop" });
        changed = true;
      } else {
        const check = await manage({ action: "phone-check" });
        if (
          !confirm(
            [
              t(
                "Turn on Tailscale Serve for my personal phone?",
                "为本人的手机开启 Tailscale Serve？",
              ),
              check.login,
              check.host,
              t(
                "A private HTTPS address will be active while Lite runs. Certificate records can reveal this machine's DNS name. Access still needs approval on this computer.",
                "Lite 运行期间将开启私网 HTTPS 地址。证书记录可能公开本机域名。每项授权仍需在本机批准。",
              ),
            ].join("\n"),
          )
        ) {
          status.textContent = t("Kept off.", "仍为关闭状态。");
          return;
        }
        status.textContent = t("Starting…", "正在开启…");
        await manage({ action: "phone-enable", id: check.id, confirmed: true });
        changed = true;
      }
    } catch (e) {
      const labels = {
        tailscale_unavailable: t(
          "Install and sign in to Tailscale on this computer.",
          "请在这台电脑上安装并登录 Tailscale。",
        ),
        tailscale_sign_in: t(
          "Sign in with your own Tailscale account on an untagged device.",
          "请在未设置设备标签的电脑上登录本人 Tailscale 账号。",
        ),
        tailscale_https_required: t(
          "Tailscale HTTPS must already be available.",
          "请先确认已启用 Tailscale HTTPS。",
        ),
        phone_confirm_required: t(
          "Confirmation expired. Check again.",
          "确认已过期，请重新检查。",
        ),
        phone_port_busy: t(
          "The port is in use. Existing connections were left alone.",
          "端口已占用，已有连接保持不变。",
        ),
        phone_serve_failed: t(
          "Private HTTPS could not be verified. Phone access remains off.",
          "无法确认私网 HTTPS，手机连接保持关闭。",
        ),
      };
      status.textContent = Object.hasOwn(labels, e.message)
        ? labels[e.message]
        : e.message;
    } finally {
      handling = false;
      toggle.disabled = false;
      toggle.dataset.locked = "";
      if (changed) {
        await refreshPhone({ root, manage, t, refresh }).catch(() => {
          root.replaceChildren();
        });
        await refresh();
      }
    }
  };
}
