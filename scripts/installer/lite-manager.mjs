import { createHash } from "node:crypto";
import { once } from "node:events";
import { execFileSync, spawn } from "node:child_process";
import {
  existsSync,
  readFileSync,
  writeFileSync,
  renameSync,
  mkdtempSync,
  lstatSync,
} from "node:fs";
import { resolve, dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { tmpdir } from "node:os";
import process from "node:process";
import { Buffer } from "node:buffer";

const runtime = import.meta.dirname;
const root = dirname(runtime);
const read = (file) => readFileSync(file, "utf8");
const powershell = resolve(
  process.env.SystemRoot || "C:/Windows",
  "System32/WindowsPowerShell/v1.0/powershell.exe",
);
const releases = "https://github.com/vaenyxai/core/releases";
const formal = /^\d+\.\d+\.\d+\.0$/;
function versionOf(value) {
  if (typeof value !== "string" || !/^\d+\.\d+\.\d+\.\d+(-dev)?$/.test(value))
    throw Error("Invalid Lite version.");
  return value;
}
export function newer(next, current) {
  const a = versionOf(next).split(".").map(Number);
  const b = versionOf(current).replace("-dev", "").split(".").map(Number);
  const changed = a.findIndex((n, i) => n !== b[i]);
  return (
    formal.test(next) &&
    (changed >= 0 ? a[changed] > b[changed] : current.endsWith("-dev"))
  );
}
function regular(file, dir = false) {
  const entry = lstatSync(file);
  if (dir ? !entry.isDirectory() : !entry.isFile())
    throw Error("Invalid Lite payload entry.");
}
export async function verify(dir, version) {
  regular(dir, true);
  const manifest = join(dir, "SHA256SUMS");
  regular(manifest);
  const files = new Set();
  for (const line of read(manifest).trimEnd().split(/\r?\n/)) {
    const match = /^([a-f0-9]{64}) {2}([\w.-]+(?:\/[\w.-]+)*)$/.exec(line);
    if (
      !match ||
      match[2].split("/").some((part) => part === "." || part === "..") ||
      files.has(match[2])
    )
      throw Error("Invalid Lite file list.");
    const path = join(dir, match[2]);
    regular(path);
    if (
      createHash("sha256").update(readFileSync(path)).digest("hex") !== match[1]
    )
      throw Error("Lite file checksum mismatch.");
    files.add(match[2]);
  }
  for (const required of [
    "lite/version.json",
    "lite/server.mjs",
    "lite/ui/index.html",
  ])
    if (!files.has(required)) throw Error("Incomplete Lite package.");
  const metadata = JSON.parse(read(join(dir, "lite/version.json")));
  if (metadata.edition !== "lite" || metadata.version !== versionOf(version))
    throw Error("Lite edition or version mismatch.");
  const { startLite } = await import(
    pathToFileURL(join(dir, "lite/server.mjs")).href
  );
  const { server } = startLite({ port: 0, version });
  try {
    await once(server, "listening", { signal: AbortSignal.timeout(5000) });
    const { address, port } = server.address();
    if (address !== "127.0.0.1") throw Error("Lite must stay local.");
    const probe = async (path) => {
      const response = await fetch("http://127.0.0.1:" + port + path, {
        signal: AbortSignal.timeout(5000),
        redirect: "error",
      });
      if (!response.ok) throw Error("Lite health unavailable.");
      return response.json();
    };
    const health = await probe("/health");
    const info = await probe("/v1/companion");
    if (
      health.status !== "ok" ||
      info.product !== "Vaenyx" ||
      info.edition !== "lite" ||
      info.version !== version
    )
      throw Error("Lite health check failed.");
  } finally {
    server.closeAllConnections();
    server.close();
  }
}
const versionPath = (home, version) =>
  join(home, "versions", versionOf(version));
const stateFile = (home) => join(home, "runtime", "active.json");
function state(home) {
  const value = JSON.parse(read(stateFile(home)));
  versionOf(value.current);
  if (value.previous !== null) versionOf(value.previous);
  return value;
}
export async function activate(home, candidate) {
  const before = existsSync(stateFile(home)) ? state(home) : null;
  const previous =
    before?.current === candidate ? before.previous : (before?.current ?? null);
  // Never overwrite a working slot. A failed or interrupted check leaves
  // the existing pointer intact, including the previous version on retry.
  await verify(versionPath(home, candidate), candidate);
  const pending = join(home, "runtime", "active.next");
  writeFileSync(pending, JSON.stringify({ current: candidate, previous }));
  renameSync(pending, stateFile(home));
}
function ps(command, extra = {}) {
  return execFileSync(
    powershell,
    [
      "-NoProfile",
      "-NonInteractive",
      "-Command",
      "$ErrorActionPreference='Stop'; " + command,
    ],
    {
      encoding: "utf8",
      windowsHide: true,
      env: { ...process.env, ...extra },
    },
  ).trim();
}
function dialog(message, ask = false) {
  return (
    ps(
      "Add-Type -AssemblyName System.Windows.Forms; " +
        "[Windows.Forms.MessageBox]::Show($env:VX_NOTICE, 'Vaenyx Lite', '" +
        (ask ? "YesNo" : "OK") +
        "')",
      { VX_NOTICE: message },
    ) === "Yes"
  );
}
const zh = Intl.DateTimeFormat().resolvedOptions().locale.startsWith("zh");
const say = (en, cn) => (zh ? cn : en);
async function download(url, limit) {
  const response = await fetch(url, {
    signal: AbortSignal.timeout(limit > 1000000 ? 180000 : 6000),
  });
  if (!response.ok || !response.url.startsWith("https://"))
    throw Error("Release unavailable.");
  const chunks = [];
  let bytes = 0;
  for await (const part of response.body) {
    bytes += part.length;
    if (bytes > limit) throw Error("Unexpected release size.");
    chunks.push(part);
  }
  return Buffer.concat(chunks);
}
async function checkUpdate(current, action) {
  const release = JSON.parse(
    (
      await download(
        "https://api.github.com/repos/vaenyxai/core/releases/latest",
        512000,
      )
    ).toString(),
  );
  const version = release.tag_name?.slice(1);
  if (
    release.draft ||
    release.prerelease ||
    !formal.test(version) ||
    release.tag_name !== "v" + version
  )
    throw Error("Invalid release metadata.");
  const full = action === "full";
  if (!full && !newer(version, current)) {
    if (action !== "launch")
      dialog(say("Lite is up to date.", "Lite 已是最新版本。"));
    return false;
  }
  const publisher = read(join(runtime, "publisher.txt")).trim();
  if (!publisher) {
    const notice = full
      ? say(
          "Get full Vaenyx from the official download page?",
          "前往官网下载 Vaenyx 完整版？",
        )
      : say(
          "Lite " + version + " is available. Open the official download page?",
          "Lite " + version + " 已发布。打开官方下载页？",
        );
    if (
      dialog(
        notice +
          "\n" +
          say(
            "Automatic installation requires a verified publisher.",
            "自动安装需要验证发布者。",
          ),
        true,
      )
    )
      ps("Start-Process 'https://github.com/vaenyxai/core/releases/latest'");
    return false;
  }
  if (
    !dialog(
      (full
        ? say(
            "Install full Vaenyx alongside Lite? Settings stay separate.",
            "另外安装完整版？Lite 设置单独保留。",
          )
        : say(
            "Update Lite before opening? Close any other Lite window first.",
            "现在更新 Lite？请先关闭其他 Lite 窗口。",
          )) +
        "  v" +
        version,
      true,
    )
  )
    return false;
  const name = "vaenyx-setup-" + version + ".exe";
  const url = releases + "/download/v" + version + "/" + name;
  const [hash, filename] = (await download(url + ".sha256", 512))
    .toString()
    .trim()
    .split(/\s+\*?/);
  if (filename !== name || !/^[A-Fa-f0-9]{64}$/.test(hash))
    throw Error("Invalid release checksum.");
  const data = await download(url, 512 * 1024 * 1024);
  if (hash.toLowerCase() !== createHash("sha256").update(data).digest("hex"))
    throw Error("Installer checksum mismatch.");
  const path = join(mkdtempSync(join(tmpdir(), "vaenyx-update-")), name);
  writeFileSync(path, data, { flag: "wx" });
  ps(
    "& $env:VX_CHECK -Path $env:VX_PACKAGE -ExpectedPublisher $env:VX_PUBLISHER; " +
      "if ((Get-Item -LiteralPath $env:VX_PACKAGE).VersionInfo.ProductName -cne 'Vaenyx' -or " +
      "(Get-Item -LiteralPath $env:VX_PACKAGE).VersionInfo.ProductVersion -cne $env:VX_VERSION) {throw 'Product mismatch'}; " +
      "Start-Process -FilePath $env:VX_PACKAGE -ArgumentList $env:VX_EDITION",
    {
      VX_CHECK: join(runtime, "Vaenyx-Verify-WindowsSignatures.ps1"),
      VX_PACKAGE: path,
      VX_PUBLISHER: publisher,
      VX_VERSION: version,
      VX_EDITION: full ? "/EDITION=full" : "/EDITION=lite",
    },
  );
  return !full;
}
async function main([mode, path, version]) {
  if (mode === "verify") return verify(path, version);
  if (mode === "activate") return activate(root, path);
  const { current, previous } = state(root);
  if (mode === "rollback" || mode === "restore") {
    if (!previous)
      return dialog(
        say("There is no earlier version yet.", "当前没有可恢复的旧版本。"),
      );
    if (mode === "restore") {
      await activate(root, previous);
      return dialog(say("Previous version restored.", "已恢复上一版本。"));
    }
    if (
      dialog(
        say("Close Lite, then restore version ", "请先关闭 Lite，再恢复版本 ") +
          previous +
          "?",
        true,
      )
    )
      ps(
        "Start-Process -FilePath $env:VX_RUNTIME -ArgumentList $env:VX_RESTORE -Verb RunAs",
        {
          VX_RUNTIME: process.execPath,
          VX_RESTORE: '"' + process.argv[1] + '" restore',
        },
      );
    return;
  }
  if (mode === "full" || mode === "update") {
    try {
      return await checkUpdate(current, mode);
    } catch {
      process.exitCode = 1;
      return dialog(
        say(
          "Could not verify the download or reach GitHub. No update installed.",
          "无法验证下载文件或连接 GitHub。没有安装更新。",
        ),
      );
    }
  }
  if (mode !== "launch") throw Error("Unknown Lite command.");
  if (process.env.VAENYX_LITE_NO_UPDATE_CHECK !== "1" && formal.test(current)) {
    try {
      if (await checkUpdate(current, mode)) return;
    } catch {
      process.stderr.write("Update unavailable. Keeping installed version.\n");
    }
  }
  const dir = versionPath(root, current);
  await verify(dir, current);
  const child = spawn(
    process.execPath,
    [join(dir, "lite/server.mjs"), "--open"],
    {
      stdio: "inherit",
      cwd: dir,
      env: { ...process.env, VAENYX_LITE_TOOLS: join(root, "tools") },
    },
  );
  const [code] = await once(child, "exit");
  process.exitCode = code ?? 1;
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  main(process.argv.slice(2)).catch((error) => {
    process.exitCode = 1;
    if (["verify", "activate"].includes(process.argv[2]))
      process.stderr.write(error.message + "\n");
    else
      dialog(
        say(
          "Lite could not complete this action. Reopen Setup or restore a previous version from Start.",
          "Lite 未能完成此操作。请重新运行安装程序或从开始菜单恢复上一版本。",
        ),
      );
  });
}
