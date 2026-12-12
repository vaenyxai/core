/* global document, window, navigator, localStorage */
import { phoneOrigin, probe } from "./connection.mjs";
import { installPhone } from "./phone.mjs";
import version from "./version.mjs";

const $ = id => document.getElementById(id);
const zh = navigator.language.toLowerCase().startsWith("zh");
const t = (en, cn) => zh ? cn : en;
document.documentElement.lang = zh ? "zh" : "en";
const storage = "vaenyx.origin.v1";
const cap = window.Capacitor;
const plugins = cap?.isNativePlatform?.() ? cap.Plugins : {};
const canScan = Boolean(plugins?.CapacitorBarcodeScanner);
const setup = t("On your computer, open Vaenyx → Settings → Phone Access.", "在电脑上打开 Vaenyx → 设置 → 手机访问。");
const scan = t("Scan QR Code", "扫码连接");
const status = message => { $("status").textContent = message; };
const lite=installPhone($,t,status,options=>plugins.CapacitorHttp.request(options));

$("version").textContent = "v" + version;
$("changes").textContent = t("Scan a computer, check its connection and open Vaenyx or Lite.", "扫码添加电脑，检查连接并打开 Vaenyx 或 Lite。");
$("scan").textContent = scan;
$("scan").hidden = !canScan;
$("enter").textContent = t("Enter Address", "手动输入地址");
$("manual").open = !canScan;
$("address").setAttribute("aria-label", $("enter").textContent);
$("check").textContent = t("Check Address", "核对地址");

let saved = null;
try { saved = phoneOrigin(localStorage.getItem(storage)); } catch { /* Session only */ }
let current = null;
let ready = false;
let pending = false;
let serial = 0;
let delay = 5000;
let timer;
function present(origin) {
  lite.clear();
  $("action").hidden=false;
  serial++;
  pending = ready = false;
  window.clearTimeout(timer);
  current = origin;
  $("title").textContent = origin ? t("Your Computer", "你的电脑") : t("Connect Your Computer", "连接电脑");
  $("instructions").textContent = !origin ? setup : saved ? t("Sign in on your computer’s site to continue.", "在这台电脑的 Vaenyx 页面登录。") :
    t("Check this matches the address on your computer before connecting.", "请先确认地址与电脑上显示的完全一致。");
  $("pair").hidden = Boolean(origin);
  $("connection").hidden = !origin;
  $("host").textContent = origin || "";
  $("edition").textContent = "";
  $("action").disabled = false;
  $("action").textContent = t("Connect", "连接");
  $("reset").textContent = saved ? t("Forget This Address", "忘记此地址") : t("Cancel", "取消");
  status("");
}
async function check() {
  if (!current || pending) return;
  const ticket = ++serial;
  window.clearTimeout(timer);
  pending = true;
  ready = false;
  $("action").disabled = true;
  $("action").textContent = t("Checking…", "检查中…");
  $("edition").textContent = "";
  status("");
  try {
    if (!plugins?.CapacitorHttp || !plugins?.Browser) throw Error("native");
    const host = await probe(current, options => plugins.CapacitorHttp.request(options));
    if (ticket !== serial) return;
    const label = host.edition === "legacy" ? t("Older host · Edition unknown", "旧主机 · 版本未知")
      : (host.edition === "lite" ? "Vaenyx Lite" : "Vaenyx") + " · " + host.version;
    $("edition").textContent = label;
    const phone = host.edition === "lite";
    $("action").hidden=phone;
    $("action").textContent = t("Open", "打开") + " " + (host.edition === "lite" ? "Vaenyx Lite" : "Vaenyx");
    saved = host.origin;
    try { localStorage.setItem(storage, saved); } catch {
      status(t("This address is only available until you close the app.", "本次退出后需重新扫码。"));
    }
    $("instructions").textContent = t("Address reachable. Sign in only if this is your own computer.", "地址可用。请确认是自己的电脑再登录。");
    if(phone){
      $("instructions").textContent=t("Choose a task, then approve it on your computer.","选择功能后，在电脑的 Lite 上批准请求。");
      lite.open(host.origin);
    }
    $("reset").textContent = t("Forget This Address", "忘记此地址");
    ready = true;
    delay = 5000;
  } catch (error) {
    if (ticket !== serial) return;
    $("action").textContent = t("Retry", "重试");
    if (error.message === "unrecognized") {
      status(t("Could not confirm this host. Check the address on your computer.", "无法确认主机，请核对电脑上的地址。"));
    } else if (error.message === "native") {
      status(t("Open the installed Vaenyx app to check this computer.", "请用已安装的 Vaenyx 手机应用连接。"));
    } else {
      status(t("Offline. Check that Vaenyx is running and Phone Access is on.", "无法连接。请确认电脑已开机且 Vaenyx 手机访问已开启。"));
      if (saved && !document.hidden) {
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
$("scan").onclick = async () => {
  $("scan").disabled = true;
  status("");
  try {
    const { ScanResult } = await plugins.CapacitorBarcodeScanner.scanBarcode({
      hint: 0, scanInstructions: scan, scanButton: false, scanText: scan,
      cameraDirection: 1, scanOrientation: 3, android: { scanningLibrary: "zxing" }
    });
    confirmAddress(ScanResult);
  } catch {
    status(t("No code scanned. Try again or enter the address.", "未完成扫码，可以重试或手动输入地址。"));
  } finally { $("scan").disabled = false; }
};
$("reset").onclick = () => {
  try { localStorage.removeItem(storage); } catch {
    status(t("Unable to clear storage. Check device settings.", "无法清除地址，请检查设备设置。"));
    return;
  }
  $("address").value = "";
  saved = null;
  present(null);
};
$("action").onclick = async () => {
  if (!ready) return check();
  const origin = phoneOrigin(current);
  if (!origin || origin !== saved) return;
  $("action").disabled = true;
  try { await plugins.Browser.open({ url: origin }); }
  catch { status(t("Could not open the browser. Try again.", "无法打开浏览器，请重试。")); }
  finally { if (!pending) $("action").disabled = false; }
};
document.addEventListener("visibilitychange", () => {
  if (document.hidden) {
    window.clearTimeout(timer);
    serial++;
    ready=pending=false;
    lite.clear();
    $("action").hidden=false;
  }
  else if (saved) void check();
});
window.addEventListener("online", () => { if (saved && !ready && !document.hidden) void check(); });
present(saved);
if (saved) void check();
