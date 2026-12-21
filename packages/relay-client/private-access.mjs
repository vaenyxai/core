import { connectionAddress } from "./personal.mjs";
import { problem, requestJSON } from "./protocol.mjs";

// The unauthenticated profile route answers only whether Tailnet is reachable.
// A successful check never creates a pairing request or authorizes an app.
export async function checkPrivateAccess(address, { fetcher } = {}) {
  const origin = connectionAddress(address);
  try {
    await requestJSON(
      origin + "/v1/relay/profile",
      { method: "GET", credentials: "omit", referrerPolicy: "no-referrer" },
      { fetcher, timeoutMs: 25000, limit: 2048 },
    );
  } catch (error) {
    if (error.status === 401 && error.code === "RELAY_PROFILE_REQUIRED")
      return origin;
    if (error.code === "RELAY_TAILNET_REQUIRED" || error.code === "unreachable")
      throw error;
  }
  throw problem("private_access_unverified");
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
  const instructions = add(
    "p",
    windows
      ? t(
          "装好后，在 Windows 右下角打开 Tailscale，登录 Mini PC 上用的同一个账号，再回到这里。已装好可直接登录。",
          "Open Tailscale from the Windows system tray and sign in with the same account as your Vaenyx computer. Then return here. If installed, go straight to sign-in.",
        )
      : t(
          "打开 Tailscale，登录运行 Vaenyx 的电脑所用的账号，再回到这里。没装过可先下载。",
          "Open Tailscale, sign in with the same account as your Vaenyx computer, and return here. Download it first if needed.",
        ),
  );
  const download = add("a", t("下载 Tailscale", "Download Tailscale"));
  download.href = windows
    ? "https://tailscale.com/download/windows"
    : "https://tailscale.com/download";
  download.target = "_blank";
  download.rel = "noopener noreferrer";
  const retry = button(t("我已登录，继续", "I’m Signed In, Continue"), () =>
    attempt(approveOnPhone),
  );
  const permission = add(
    "p",
    t(
      "如果 Chrome 询问是否允许访问本地网络，请点允许。之前点了拒绝，可从地址栏左侧的网站设置里更改。",
      "If Chrome asks for local network access, choose Allow. If you blocked it, change it in the site settings next to the address bar.",
    ),
  );
  help.append(instructions, download, retry, permission);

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
    const target = connectionAddress(input?.value ?? address);
    approveOnPhone = phone;
    let origin;
    try {
      origin = await check(target);
    } catch (error) {
      if (!active()) return;
      if (error.code === "private_access_unverified") throw error;
      status.textContent =
        error.code === "RELAY_TAILNET_REQUIRED"
          ? t(
              "已找到 Vaenyx，请接入它所在的 Tailscale 私网。",
              "Vaenyx was found. Connect to its Tailscale network.",
            )
          : t(
              "连不到 Vaenyx。请确认 Mini PC 已开机，再检查 Tailscale 和浏览器权限。",
              "Can't reach Vaenyx. Check that its computer is on, then check Tailscale and browser permissions.",
            );
      help.hidden = false;
      proceed.hidden = true;
      return;
    }
    if (active()) await connect(origin, phone);
  }
}
