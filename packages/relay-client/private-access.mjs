import { connectionAddress } from "./personal.mjs";
import { problem, requestJSON } from "./protocol.mjs";

// The unauthenticated profile route answers only whether Tailnet is reachable.
// A successful check never creates a pairing request or authorizes an app.
export async function checkPrivateAccess(address, { fetcher, timeoutMs = 25000 } = {}) {
  const origin = connectionAddress(address);
  try {
    await requestJSON(
      origin + "/v1/relay/profile",
      { method: "GET", credentials: "omit", referrerPolicy: "no-referrer" },
      { fetcher, timeoutMs, limit: 2048 },
    );
  } catch (error) {
    if (error.status === 401 && error.code === "RELAY_PROFILE_REQUIRED")
      return origin;
    if ((error.status === 403 && error.code === "RELAY_TAILNET_REQUIRED") || error.code === "unreachable")
      throw error;
  }
  throw problem("private_access_unverified");
}

// Browsers hide network adapters and the reason for a failed fetch. Never
// identify a particular VPN from a TypeError, elapsed time, or a DNS guess.
async function localPermission(browser) {
  if (!browser?.permissions?.query) return "unknown";
  let timer;
  try {
    const status = await Promise.race([
      browser.permissions.query({ name: "local-network" }),
      new Promise((resolve) => {
        timer = globalThis.setTimeout(resolve, 400);
      }),
    ]);
    return status?.state ?? "unknown";
  } catch {
    return "unknown";
  } finally {
    globalThis.clearTimeout(timer);
  }
}

// Called only on failure. A paired app may supply a fresh anonymous check
// bound to its saved PC. Never replay an authorization, model test or job.
export async function privateAccessIssue(
  error,
  { browser = globalThis.navigator, probe } = {},
) {
  if (error?.unknown) return null;
  if (error?.code === "authority_unavailable")
    return browser?.onLine === false ? "offline" : "app";
  if (error?.code === "RELAY_TAILNET_REQUIRED") return "tailnet";
  if (error?.code === "private_access_unverified") return "unverified";
  if (error?.code !== "unreachable") return null;
  if (browser?.onLine === false) return "offline";
  const permission = await localPermission(browser);
  if (permission === "denied") return "permission";
  if (probe) {
    try {
      await probe();
      return "responding";
    } catch (e) {
      if (e.code === "RELAY_TAILNET_REQUIRED") return "tailnet";
      if (e.code === "private_access_unverified") return "unverified";
      if (e.code !== "unreachable") throw e;
    }
  }
  return "network";
}

export function networkMessage(issue, t) {
  switch (issue) {
    case "app":
      return t("暂时连不上这个 App 的账号服务。请稍后重新检查，无需断开 Vaenyx。", "This app couldn't verify your account. Check again shortly. Keep Vaenyx connected.");
    case "vpn-possible":
      return t("现在能连通了。如果你刚暂停了其他 VPN，它可能与 Tailscale 冲突。请恢复 VPN 后点「重新检查」。", "Vaenyx responded. If you just paused another VPN, it may conflict with Tailscale. Resume it and select Check Again.");
    case "offline":
      return t("浏览器显示离线。请先恢复网络连接，再重试。", "Your browser appears offline. Reconnect to the internet, then try again.");
    case "permission":
      return t("浏览器阻止了本地网络访问。点地址栏左侧的网站设置，允许此网站访问本地网络，再重试。", "Local network access is blocked. Open site settings beside the address bar, allow local network access for this site, then try again.");
    case "tailnet":
      return t("已找到 Vaenyx。请让两台设备用同一账号连接 Tailscale，再重试。", "Vaenyx was found. Connect both devices to Tailscale with the same account, then try again.");
    case "responding":
      return t("已连到 Vaenyx，但未能读取连接状态。请重新检查，暂时不用断开账号。", "Vaenyx responded. Check again to load your connection. Keep this account connected.");
    case "unverified":
      return t("无法确认这是 Vaenyx。请核对电脑地址和 Vaenyx 版本。", "Could not verify Vaenyx. Check the computer address and Vaenyx version.");
    default:
      return t("连不到 Vaenyx。请确认电脑已开机、两端的 Tailscale 已连接。", "Can't reach Vaenyx. Check the computer is on and Tailscale is connected on both devices.");
  }
}

export function vpnTip(t) {
  return t(
    "其他 VPN 可能有冲突。如果还开着 NordVPN 等服务，仅在安全且允许时短暂暂停它，保留 Tailscale。测完恢复。",
    "Another VPN may interfere. If safe, briefly pause the other VPN (such as NordVPN), keep Tailscale on and retry. Resume it after testing.",
  );
}

export function showIssue(node, issue, t) {
  node.setAttribute("data-vaenyx-issue", issue);
  node.style.whiteSpace = "pre-line";
  node.style.overflowWrap = "anywhere";
  node.textContent = networkMessage(issue, t) + (issue === "network" ? "\n" + vpnTip(t) : "");
}

// The user chooses whether to pause another VPN. A comparison never invokes
// the primary action, submits a grant or infers the name of an installed VPN.
export function vpnComparison({ status, button, t, probe, active }) {
  const compare = button(t("暂停其他 VPN 后检查", "Check After Pausing VPN"), async () => {
    if (!active()) return;
    let issue = "vpn-possible";
    try {
      await probe();
    } catch (error) {
      issue = await privateAccessIssue(error);
      if (!issue) throw error;
    }
    if (!active()) return;
    showIssue(status, issue, t);
    if (issue !== "vpn-possible") {
      status.textContent = t("请恢复 VPN。", "Resume your VPN. ") +
        (issue === "network"
          ? t("仍然连不上，无法确认 VPN 冲突。请检查两台设备的 Tailscale。", "Still unreachable. VPN conflict unconfirmed. Check Tailscale on both devices.")
          : networkMessage(issue, t));
    }
    compare.hidden = true;
  });
  compare.style.minHeight = "44px";
  compare.style.whiteSpace = "normal";
  compare.style.maxWidth = "100%";
  return compare;
}

export function renderPrivateAccess({
  add,
  button,
  t,
  address,
  scan,
  active,
  beforeConnect,
  connect,
  check = checkPrivateAccess,
}) {
  let input;
  let approveOnPhone = false;
  const windows = /^Win/i.test(globalThis.navigator?.platform ?? "");
  if (address) {
    const label = add("p", address);
    label.style.overflowWrap = "anywhere";
  } else {
    add(
      "p",
      t(
        "在运行 Vaenyx 的电脑上，打开设置 → App Relay，复制电脑号码。",
        "On your Vaenyx computer, open Settings → App Relay and copy the computer number.",
      ),
    );
    input = add("input", "");
    input.type = "text";
    input.maxLength = 300;
    input.spellcheck = false;
    input.autocapitalize = "off";
    input.autocomplete = "off";
    input.placeholder = t(
      "粘贴电脑号码或地址",
      "Paste Computer Number Or Address",
    );
    input.setAttribute("aria-label", input.placeholder);
  }

  const proceed = button(t("继续", "Continue"), () => attempt(false));
  const help = add("section", "");
  help.hidden = true;
  const status = add("p", "");
  status.setAttribute("role", "status");
  help.append(status);
  const instructions = add("details", "");
  instructions.append(
    add("summary", t("检查 Tailscale 和浏览器", "Check Tailscale And Browser")),
    add("p", windows
      ? t("在 Windows 右下角打开 Tailscale。两台设备需要登录同一账号。", "Open Tailscale in the Windows system tray. Use the same account on both devices.")
      : t("请在两台设备上用同一账号登录 Tailscale。", "Sign in to Tailscale on both devices with the same account.")),
  );
  const download = add("a", t("下载 Tailscale", "Download Tailscale"));
  download.href = windows
    ? "https://tailscale.com/download/windows"
    : "https://tailscale.com/download";
  download.target = "_blank";
  download.rel = "noopener noreferrer";
  const retry = button(t("重新检查", "Check Again"), () =>
    attempt(approveOnPhone),
  );
  const permission = add(
    "p",
    t(
      "如果 Chrome 询问是否允许访问本地网络，请点允许。之前点了拒绝，可从地址栏左侧的网站设置里更改。",
      "If Chrome asks for local network access, choose Allow. If you blocked it, change it in the site settings next to the address bar.",
    ),
  );
  instructions.append(download, permission);
  const comparison = add("div", "");
  help.append(retry, comparison, instructions);
  retry.style.minHeight = "44px";

  const options = add("details", "");
  options.append(add("summary", t("其他连接方式", "Other Ways To Connect")));
  if (scan && input)
    options.append(
      button(t("扫码", "Scan Code"), async () => {
        const scanned = await scan();
        if (!active()) return;
        input.value = connectionAddress(scanned);
        resetHelp();
      }),
    );
  options.append(
    button(t("用手机批准", "Approve On My Phone"), () => attempt(true)),
  );

  function resetHelp() {
    help.hidden = true;
    proceed.hidden = false;
  }
  if (input) {
    input.oninput = resetHelp;
    input.onkeydown = (event) => {
      if (event.key !== "Enter" || event.isComposing) return;
      event.preventDefault();
      (help.hidden ? proceed : retry).click();
    };
  }

  async function attempt(phone) {
    if (beforeConnect?.() === false) return;
    const original = input?.value ?? address;
    const target = connectionAddress(original);
    const current = () => active() && (input?.value ?? address) === original;
    approveOnPhone = phone;
    let origin;
    try {
      origin = await check(target);
    } catch (error) {
      if (!current()) return;
      const issue = await privateAccessIssue(error);
      if (!current()) return;
      if (!issue) throw error;
      showIssue(status, issue, t);
      comparison.replaceChildren();
      if (issue === "network") {
        comparison.append(vpnComparison({
          status, button, t, active: current, probe: () => check(target, { timeoutMs: 4000 }),
        }));
      }
      instructions.hidden = issue !== "network" && issue !== "tailnet";
      instructions.open = issue === "tailnet";
      help.hidden = false;
      proceed.hidden = true;
      return;
    }
    if (current()) await connect(origin, phone);
  }
}
