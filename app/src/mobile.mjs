/* global document, window, navigator, localStorage, URL */
import { cameraOrigin, phoneOrigin, approvalRequest, probe, loadConnections, writeConnections } from "./connection.mjs";
import { installPhone } from "./phone.mjs";
import version from "./version.mjs";
import { openAiReport } from "./ai-report.mjs";

const $ = id => document.getElementById(id);
const zh = navigator.language.toLowerCase().startsWith("zh");
const t = (en, cn) => zh ? cn : en;
document.documentElement.lang = zh ? "zh" : "en";
const cap = window.Capacitor;
const plugins = cap?.isNativePlatform?.() ? cap.Plugins : {};
const canScan = Boolean(plugins?.CapacitorBarcodeScanner);
const setup = t("In Phone Access, scan either the Vaenyx App or Browser code.", "请扫描「手机访问」中的 Vaenyx App 码或浏览器码。");
// Only a colour preference crosses back from the isolated workspace.
function setTheme(theme) {
  if (typeof theme !== "string" || !/^[a-z]{1,20}$/.test(theme)) return;
  document.documentElement.setAttribute?.("data-theme", theme);
  try { localStorage.setItem("vaenyx.theme", theme); } catch { /* optional appearance only */ }
}
try { setTheme(localStorage.getItem("vaenyx.theme")); } catch { /* default palette */ }
const scan = t("Scan QR Code", "扫码连接");
const status = message => { $("status").textContent = message; };
const lite=installPhone($,t,status,options=>plugins.CapacitorHttp.request(options));
const language = zh ? "zh" : "en";
const answerOptions = $("answer-options");
const answerToggle = $("answer-options-toggle");
answerToggle.setAttribute("aria-label", t("Reply Options", "回复选项"));
$("report-answer").textContent = t("Report Reply", "举报回复");
$("report-answer").onclick = () => {
  answerOptions.open = false;
  answerToggle.focus();
  openAiReport(language);
};
answerOptions.onkeydown = event => {
  if (event.key !== "Escape" || !answerOptions.open) return;
  event.stopPropagation();
  answerOptions.open = false;
  answerToggle.focus();
};

$("version").textContent = t("App Info", "应用信息");
$("changes").textContent = "v" + version + " · " + t("Get phone app updates from your store.", "通过手机商店更新 Vaenyx。");
$("store-update").hidden = !plugins?.VaenyxAppUpdates?.openStore;
$("store-update").textContent = t("Check for Updates", "检查更新");
$("store-update").onclick = async () => {
  const button = $("store-update");
  if (button.hidden || button.disabled) return;
  button.disabled = true;
  try { await plugins.VaenyxAppUpdates.openStore(); }
  catch { status(t("Could not open the update page.", "无法打开更新页面。")); }
  finally { button.disabled = false; }
};
const docs = "https://github.com/vaenyxai/core/blob/main/docs/";
function linkDocument(id, title, path) {
  const button = $(id);
  button.textContent = title;
  button.onclick = async () => {
    if (button.disabled) return;
    button.disabled = true;
    const url = docs + path;
    try {
      if (plugins?.Browser?.open) await plugins.Browser.open({ url });
      else window.open(url, "_blank", "noopener,noreferrer");
    } catch {
      status(t("Could not open this page. Check your connection.", "无法打开页面，请检查网络。"));
    } finally {
      button.disabled = false;
    }
  };
}
linkDocument("privacy-policy", t("Privacy Policy", "隐私政策"),
  t("legal/privacy-policy.md", "legal/privacy-policy.zh.md"));
linkDocument("delete-account", t("Request Account Deletion", "申请删除账号"),
  t("account-deletion.md", "account-deletion.zh.md"));
$("scan").textContent = scan;
$("scan").hidden = !canScan;
$("enter").textContent = t("Enter Address", "手动输入地址");
$("manual").open = !canScan;
$("address").setAttribute("aria-label", $("enter").textContent);
$("check").textContent = t("Check Address", "核对地址");
$("connection-info").textContent = t("Connection Settings", "连接设置");
$("add-computer").textContent = t("+ Add Computer", "+ 添加电脑");
$("approve-app").textContent = t("Scan To Approve An App", "扫码批准 App 连接");
$("reset").textContent = t("Forget This Connection", "忘记此连接");
$("cancel").textContent = t("Cancel", "取消");
$("open-browser").textContent = t("Open in Browser", "在浏览器中打开");

let saved = null;
let hosts = [];
const nativeStore = cap?.getPlatform?.() === "android" ? plugins.VaenyxWorkspace : null;
let saving = false;
let storageError = false;
try { ({ active: saved, hosts } = await loadConnections(nativeStore, localStorage)); }
catch { storageError = true; }
async function persist(active, items) {
  if (storageError) throw Error("storage");
  saving = true;
  try {
    await writeConnections(localStorage, active, items, nativeStore);
    saved = active;
    hosts = items;
  } finally { saving = false; }
}
let current = null;
let ready = false;
let connectionMenu = false;
let pending = false;
let workspaceOpen = false;
let autoOpen = false;
let serial = 0;
let delay = 5000;
let timer;
// Names stay in the companion. Never send another computer's details to a host.
const nicknameKey = origin => "vaenyx.computerLabel." + origin;
function nickname(origin) {
  try { return localStorage.getItem(nicknameKey(origin))?.trim().slice(0,48) || ""; }
  catch { return ""; }
}
const shortName = origin => nickname(origin) || new URL(origin).hostname.split(".")[0];
const nicknameCaption = t("Name On This Phone", "本机显示名称");
$("nickname").setAttribute("placeholder", nicknameCaption);
$("nickname").setAttribute("aria-label", nicknameCaption);
$("save-nickname").textContent = t("Save Name", "保存名称");
$("nickname-form").onsubmit = event => {
  event.preventDefault();
  if (!current || workspaceOpen || saving || !hosts.some(x=>x.origin === current)) return;
  const key = nicknameKey(current);
  try {
    const value = $("nickname").value.trim().slice(0,48);
    if (value) localStorage.setItem(key,value);
    else localStorage.removeItem(key);
    renderChoices();
    $("connection-details").open = false;
    status(t("Name saved.", "名称已保存。"));
  } catch { status(t("Name not saved.", "名称未能保存。")); }
};
let generation=0;
function renderChoices(inspect = false) {
  const round = ++generation;
  const container = current ? $("saved-connections") : $("saved-pair");
  $("saved-connections").replaceChildren();
  $("saved-pair").replaceChildren();
  const known = hosts.some(host => host.origin === current);
  $("computers").hidden = !known;
  $("computer-name").hidden = !known || (!nickname(current) && hosts.length === 1);
  $("computer-name").textContent = known ? shortName(current) : "";
  $("nickname-form").hidden = !known;
  $("nickname").value = known ? nickname(current) : "";
  $("other-computers").textContent = known && hosts.length > 1 ? t("Switch Computer", "切换电脑") : "";
  for (const host of hosts) {
    if (host.origin === current) continue;
    const button = document.createElement("button");
    button.type = "button";
    button.className = "saved-host";
    const caption = document.createElement("b");
    caption.textContent = shortName(host.origin);
    const address = document.createElement("small");
    address.textContent = new URL(host.origin).host;
    caption.append(address);
    button.append(caption);
    const label = document.createElement("span");
    label.textContent = host.edition === "lite" ? "Lite" :
      host.edition === "core" ? t("Open ›", "打开 ›") : t("Connect", "连接");
    button.append(label);
    if (inspect && host.edition === "core" && plugins.CapacitorHttp) {
      label.textContent = t("Checking…", "检查中…");
      void probe(host.origin, options => plugins.CapacitorHttp.request(options)).then(info => {
        if (generation === round && info.edition === "core") {
          label.textContent = t("Online", "在线") + " · v" + info.version + " ›";
        } else if (generation === round) label.textContent = t("Check Again","重新检查");
      }).catch(() => {
        if (generation === round) label.textContent = t("Unreachable · Retry", "无法连接 · 重试");
      });
    }
    button.onclick = () => {
      if (workspaceOpen || saving || !hosts.some(item => item.origin === host.origin)) return;
      present(host.origin);
      autoOpen = true;
      void check();
    };
    container.append(button);
  }
}
function present(origin) {
  deferredSwitch = false;
  lite.clear();
  $("action").hidden=false;
  serial++;
  pending = ready = false;
  window.clearTimeout(timer);
  current = origin;
  autoOpen = false;
  const paired = hosts.some(host => host.origin === current);
  renderChoices();
  $("title").textContent = origin ? (paired ? "Vaenyx" : t("Confirm Your Computer", "确认电脑")) : t("Connect Your Computer", "连接电脑");
  $("instructions").textContent = !origin ? setup : paired ? "" :
    t("Check this matches the address on your computer before connecting.", "请先确认地址与电脑上显示的完全一致。");
  $("pair").hidden = Boolean(origin);
  $("connection").hidden = !origin;
  $("host").textContent = paired ? new URL(origin).host : origin || "";
  $("full-address").textContent = origin || "";
  $("connection-details").hidden = !paired;
  $("connection-details").open = false;
  $("approve-app").hidden = true;
  $("open-browser").hidden = true;
  $("cancel").hidden = !origin || paired;
  $("edition").textContent = "";
  $("action").disabled = false;
  $("action").textContent = t("Connect", "连接");
  status("");
}
// Only the packaged companion and the native picker know the saved list.
// The remote workspace may request a menu but can never supply a target.
function pickerRows() {
  return hosts.map(({origin, edition}) => ({
    origin, name: hosts.some(x => x.origin !== origin && shortName(x.origin) === shortName(origin))
      ? shortName(origin) + " · " + new URL(origin).host : shortName(origin), core: edition === "core",
  }));
}

let deferredSwitch = false;
function switchSaved(origin) {
  if (!hosts.some(item => item.origin === origin) || origin === saved) return;
  present(origin);
  autoOpen = true;
  if (document.hidden) deferredSwitch = true;
  else void check();
}

async function openWorkspace() {
  if (workspaceOpen || document.hidden || !ready || !saved || current !== saved) return;
  workspaceOpen = true;
  autoOpen = false;
  $("action").disabled = true;
  try {
    const computers = pickerRows();
    const result = await plugins.VaenyxWorkspace.open({ origin: saved, connectionMenu, computers });
    if (result?.manageConnection) {
      setTheme(result.theme);
      const action = result.pickerAction;
      if (action === "switch" && computers.some(item => item.origin === result.target && item.origin !== saved)) {
        workspaceOpen = false;
        switchSaved(result.target);
        return;
      }
      if (action === "add") {
        beginPairing();
        return;
      }
      $("connection-details").open = action === "settings";
      $("title").textContent = t("Computers", "我的电脑");
      renderChoices(true);
      $("action").textContent = t("Return to Vaenyx", "返回 Vaenyx");
    }
    else if (result?.unavailable) {
      status(t("Could not open Vaenyx. Try again.", "无法打开 Vaenyx，请重试。"));
    }
  } catch {
    status(t("Could not open Vaenyx. Try again.", "无法打开 Vaenyx，请重试。"));
  } finally {
    workspaceOpen = false;
    void consumeCameraLink();
    $("action").disabled = pending || saving;
  }
}

async function check() {
  if (!current || pending || saving || workspaceOpen || document.hidden) return;
  const ticket = ++serial;
  window.clearTimeout(timer);
  pending = true;
  ready = false;
  $("action").disabled = true;
  $("action").textContent = t("Checking…", "检查中…");
  $("open-browser").hidden = true;
  $("edition").textContent = "";
  if (autoOpen && (hosts.length < 2 || current !== saved)) $("connection").hidden = true;
  status(autoOpen ? t("Connecting to your computer…", "正在连接你的电脑…") : "");
  try {
    if (!plugins?.CapacitorHttp || !plugins?.VaenyxWorkspace?.open) throw Error("native");
    const host = await probe(current, options => plugins.CapacitorHttp.request(options));
    if (ticket !== serial || current !== host.origin) return;
    const phone = host.edition === "lite";
    if (phone && !host.origin.endsWith(":8443")) throw Error("unrecognized");
    const updated = [{ origin: host.origin, edition: host.edition }, ...hosts.filter(item => item.origin !== host.origin)];
    try { await persist(host.origin, updated); }
    catch { throw Error("storage"); }
    if (ticket !== serial) {
      if (!document.hidden && current === saved && !workspaceOpen) void check();
      return;
    }
    connectionMenu = host.connectionMenu === true;
    status("");
    $("title").textContent = phone ? "Vaenyx Lite" : "Vaenyx";
    const address = new URL(host.origin);
    $("host").textContent = hosts.length > 1 ? address.host : address.hostname.split(".")[0];
    $("edition").textContent = host.edition === "legacy" ? t("Older Host", "旧主机") :
      host.edition === "core" ? t("Connected", "已连接") + " · v" + host.version : "";
    $("action").hidden=phone;
    $("open-browser").hidden = phone || !plugins.Browser?.open;
    $("approve-app").hidden = host.edition !== "core" || !canScan || !plugins.Browser?.open;
    $("action").textContent = t("Open Vaenyx", "打开 Vaenyx");
    renderChoices();
    $("instructions").textContent = "";
    if(phone){
      $("connection").hidden = false;
      autoOpen = false;
      $("instructions").textContent=t("Choose a task, then approve it on your computer.","选择功能后，在电脑的 Lite 上批准请求。");
      lite.open(host.origin);
    }
    $("connection-details").hidden = false;
    $("cancel").hidden = true;
    ready = true;
    delay = 5000;
  } catch (error) {
    if (ticket !== serial) return;
    $("connection").hidden = false;
    $("action").textContent = t("Retry", "重试");
    if (error.message === "storage") {
      status(t("Could not save your connections. Check storage and restart the app.", "无法保存连接，请检查存储空间并重启应用。"));
    } else if (error.message === "unrecognized") {
      status(t("Could not confirm this host. Check the address on your computer.", "无法确认主机，请核对电脑上的地址。"));
    } else if (error.message === "native") {
      status(t("Open the installed Vaenyx app to check this computer.", "请用已安装的 Vaenyx 手机应用连接。"));
    } else {
      status(t("Offline. Check that Vaenyx is running and Phone Access is on.", "无法连接。请确认电脑已开机且 Vaenyx 手机访问已开启。"));
      if (current === saved && !document.hidden && !$("connection-details").open) {
        timer = window.setTimeout(check, delay);
        delay = Math.min(60000, delay * 2);
      }
    }
  } finally {
    if (ticket === serial) {
      pending = false;
      $("action").disabled = false;
    }
  }
  if (ticket === serial && ready && autoOpen) {
    await openWorkspace();
    if (ticket === serial) $("connection").hidden = false;
  }
}
function confirmAddress(text) {
  const origin = phoneOrigin(text);
  if (origin) { $("address").value = ""; present(origin); }
  else status(t("Use the HTTPS address shown in Phone Access.", "请使用手机访问页面上的 HTTPS 地址。"));
}
$("form").onsubmit = event => {
  event.preventDefault();
  confirmAddress($("address").value);
};
async function scanCode(instructions) {
  const { ScanResult } = await plugins.CapacitorBarcodeScanner.scanBarcode({
    hint: 0, scanInstructions: instructions, scanButton: false, scanText: instructions,
    cameraDirection: 1, scanOrientation: 3, android: { scanningLibrary: "zxing" }
  });
  return ScanResult;
}
$("approve-app").onclick = async () => {
  const button = $("approve-app");
  if (button.disabled || button.hidden || !ready || workspaceOpen || !saved || current !== saved) return;
  const paired = saved;
  button.disabled = true;
  status("");
  try {
    const url = approvalRequest(await scanCode(button.textContent), paired);
    // On Android opening the scanner can pause the WebView. Check the saved
    // computer again and never treat a scan as an approval or a new pairing.
    if (current !== paired || saved !== paired || workspaceOpen ||
        !hosts.some(h => h.origin === paired && h.edition === "core")) return;
    if (!url) {
      status(t("Scan the request from your paired computer.", "请扫描当前已连接电脑的 App 授权码。"));
      return;
    }
    await plugins.Browser.open({ url });
  } catch {
    status(t("Could not open the request. Scan again.", "无法打开连接请求，请重试。"));
  } finally { button.disabled = false; }
};
$("scan").onclick = async () => {
  $("scan").disabled = true;
  status("");
  const ticket = serial;
  try {
    const ScanResult = await scanCode(scan);
    if (ticket !== serial) return;
    const address = cameraOrigin(ScanResult) || phoneOrigin(ScanResult);
    if (address) confirmAddress(address);
    else status(t("Scan a Vaenyx App or Browser code in Phone Access. App approval codes cannot add a computer.",
      "请扫「手机访问」里的 Vaenyx App 码或浏览器码。App 授权码不能添加电脑。"));
  } catch {
    status(t("No code scanned. Try again or enter the address.", "未完成扫码，可以重试或手动输入地址。"));
  } finally { $("scan").disabled = false; }
};
function beginPairing() {
  $("address").value = "";
  $("manual").open = !canScan;
  present(null);
}
$("add-computer").onclick = () => {
  if (!saving && !workspaceOpen) beginPairing();
};
$("reset").onclick = async () => {
  if (saving || workspaceOpen || !current) return;
  serial++;
  window.clearTimeout(timer);
  const remaining = hosts.filter(host => host.origin !== current);
  const active = current === saved ? null : saved;
  try { await persist(active, remaining); } catch {
    pending = false;
    $("action").disabled = false;
    status(t("Unable to clear storage. Check device settings.", "无法清除地址，请检查设备设置。"));
    return;
  }
  try { localStorage.removeItem(nicknameKey(current)); } catch { /* optional label */ }
  $("address").value = "";
  present(null);
};
$("cancel").onclick = () => { if (!saving) present(null); };
$("connection-details").ontoggle = () => {
  if (!$("connection-details").open) return;
  autoOpen = false;
  window.clearTimeout(timer);
};
$("open-browser").onclick = async () => {
  if (!ready || current !== saved || $("open-browser").hidden) return;
  try { await plugins.Browser.open({ url: saved }); }
  catch { status(t("Could not open the browser. Try again.", "无法打开浏览器，请重试。")); }
};
$("action").onclick = async () => {
  if (pending || saving || workspaceOpen) return;
  autoOpen = true;
  if (!ready) return check();
  await openWorkspace();
};
document.addEventListener("visibilitychange", () => {
  if (!document.hidden) void consumeCameraLink();
  if (workspaceOpen || !current) return;
  if (!document.hidden && deferredSwitch) {
    deferredSwitch = false;
    void check();
    return;
  }
  if (document.hidden) {
    window.clearTimeout(timer);
    if (pending && autoOpen && current !== saved) deferredSwitch = true;
    serial++;
    ready=pending=false;
    lite.clear();
    $("action").hidden=false;
    $("open-browser").hidden = true;
  }
  else if (current === saved) void check();
  else $("action").disabled = false;
});
window.addEventListener("online", () => { if (current && current === saved && !ready && !document.hidden) void check(); });
present(saved);
if (storageError) status(t("Could not read your connections. Restart the app.", "无法读取已保存的连接，请重启应用。"));
// A confirmed native link takes precedence over resuming the previous computer.
// The native side consumes it once. Remote workspace pages have no bridge.
let readingLink = false;
async function consumeCameraLink() {
  const plugin = plugins?.VaenyxWorkspace;
  if (!plugin?.takeCameraLink || workspaceOpen || document.hidden || readingLink || saving || storageError) return false;
  readingLink = true;
  try {
    const { origin } = await plugin.takeCameraLink();
    if (!origin || phoneOrigin(origin) !== origin || origin.endsWith(":8443")) return false;
    present(origin);
    autoOpen = true;
    void check();
    return true;
  } catch { return false; }
  finally { readingLink = false; }
}
window.addEventListener("vaenyx-camera", () => { void consumeCameraLink(); });
if (!await consumeCameraLink() && saved && current === saved) {
  autoOpen = true;
  void check();
}
