import { useEffect, useState } from "react";
import {
  fetchUpdateStatus,
  changeUpdateChannel,
  checkForUpdate,
  downloadUpdate,
  restartVaenyx,
  type UpdateStatus,
} from "./api";
import { useI18n } from "./i18n";
import { canLeave } from "./computer-status";
import "./update-panel.css";

type Channel = UpdateStatus["channel"];
const changed = "vaenyx-update-changed";
const label = (channel: Channel) => (channel === "beta" ? "Beta" : "Stable");
function version(value: string) {
  return value.endsWith("-dev")
    ? "DEV"
    : value.endsWith(".0")
      ? "Stable"
      : "Beta";
}

// One server-side check per six hours across all signed-in tabs.
// A release notice must never trigger a download or reload.
export function ReleaseNotice() {
  const { lang } = useI18n();
  const [notice, setNotice] = useState("");
  useEffect(() => {
    let serial = 0;
    const refresh = async (manual = false) => {
      const run = ++serial;
      try {
        const status = await fetchUpdateStatus();
        if (serial !== run) return;
        const next =
          manual || (status.developerInstall && status.channel !== "beta")
            ? status
            : await checkForUpdate(true);
        if (serial === run)
          setNotice(
            next.updateAvailable &&
              next.availableVersion &&
              next.phase === "idle"
              ? version(next.availableVersion) + " " + next.availableVersion
              : "",
          );
      } catch {
        if (serial === run) setNotice("");
      }
    };
    const read = () => void refresh(true);
    const check = () => {
      if (!document.hidden) void refresh();
    };
    check();
    const timer = window.setInterval(check, 6 * 60 * 60 * 1000);
    window.addEventListener(changed, read);
    document.addEventListener("visibilitychange", check);
    return () => {
      serial++;
      window.clearInterval(timer);
      window.removeEventListener(changed, read);
      document.removeEventListener("visibilitychange", check);
    };
  }, []);
  return notice ? (
    <small className="release-hint" role="status">
      {lang === "zh" ? "可更新 · " : "Available · "}
      {notice}
    </small>
  ) : null;
}

export function UpdatePanel() {
  const zh = useI18n().lang === "zh";
  const [status, setStatus] = useState<UpdateStatus | null>(null);
  const [busy, setBusy] = useState("");
  const [note, setNote] = useState("");
  const [issue, setIssue] = useState("");
  const [choice, setChoice] = useState<Channel | null>(null);
  const failure = zh
    ? "无法确认当前状态，请刷新重试。"
    : "Could not confirm the status. Refresh and try again.";
  const working =
    !!busy || status?.phase === "checking" || status?.phase === "downloading";
  const staged = status?.phase === "staged";
  useEffect(() => {
    let active = true;
    if (busy || (status && !working)) return;
    const read = () =>
      void fetchUpdateStatus()
        .then((result) => {
          if (active) setStatus(result);
        })
        .catch(() => {
          if (active) {
            setIssue(failure);
            setStatus(null);
          }
        });
    if (!status) read();
    const timer = working ? window.setTimeout(read, 1200) : undefined;
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [failure, busy, working, status]);
  async function act(action: "check" | "install" | "save" | "restart") {
    if (busy) return;
    const channel = choice ?? status?.channel;
    setIssue("");
    setNote("");
    try {
      if (action === "save" && status && channel) {
        setBusy(zh ? "保存中…" : "Saving…");
        const saved = await changeUpdateChannel(channel, status.channel);
        setStatus(saved);
        setChoice(null);
        setNote(zh ? "已保存更新渠道。" : "Update channel saved.");
      }
      if (action === "check" || action === "save") {
        setBusy(zh ? "检查中…" : "Checking…");
        const next = await checkForUpdate();
        setStatus(next);
        setChoice(null);
        if (next.phase === "idle" && !next.updateAvailable && !next.detail)
          setNote(
            label(next.channel) + (zh ? " · 暂无更新" : " · No newer release."),
          );
        return;
      }
      if (!status || status.developerInstall) return;
      if (action === "install") {
        if (!status.availableVersion || !status.updateAvailable) return;
        setBusy(zh ? "下载并校验中…" : "Downloading and verifying…");
        const ready = await downloadUpdate(
          status.channel,
          status.availableVersion,
        );
        setStatus(ready);
        if (
          ready.phase !== "staged" ||
          ready.availableVersion !== status.availableVersion
        )
          return;
      }
      setBusy(zh ? "正在安装并重启…" : "Installing and restarting…");
      await restartVaenyx();
      for (let i = 0; i < 60; i++) {
        await new Promise((resolve) => setTimeout(resolve, 3000));
        try {
          const res = await fetch("/v1/companion", { cache: "no-store" });
          if (
            res.ok &&
            (await res.json()).version === status.availableVersion
          ) {
            const reload = () => window.location.reload();
            if (canLeave(zh, reload)) reload();
            return;
          }
        } catch {
          /* offline during restart */
        }
      }
      setIssue(
        zh
          ? "尚未确认新版本，请刷新查看更新结果。"
          : "New version unconfirmed. Refresh to check the result.",
      );
    } catch {
      setIssue(failure);
      setChoice(null);
      setStatus(await fetchUpdateStatus().catch(() => null));
    } finally {
      setBusy("");
      window.dispatchEvent(new Event(changed));
    }
  }
  const selected = choice ?? status?.channel;
  const pending = !!choice && choice !== status?.channel;
  const install =
    status &&
    !status.developerInstall &&
    status.updateAvailable &&
    status.phase === "idle";
  return (
    <section className="release-panel" aria-busy={working}>
      <h3 className="settings-subhead">
        {zh ? "更新渠道" : "Update Channel"}
        {status && (
          <small>
            {version(status.currentVersion)} · {status.currentVersion}
          </small>
        )}
      </h3>
      <div
        role="group"
        aria-label={zh ? "更新渠道" : "Update Channel"}
        className="release-options"
      >
        {(["stable", "beta"] as const).map((item) => (
          <button
            type="button"
            key={item}
            disabled={working || staged || !status}
            aria-pressed={item === selected}
            onClick={() => {
              setChoice(item);
              setNote("");
              setIssue("");
            }}
          >
            {label(item)}
          </button>
        ))}
      </div>
      <small>
        {selected === "beta"
          ? zh
            ? "包含测试版，可能不稳定。切回 Stable 不会降级。"
            : "Includes previews that may be unstable. Stable never downgrades this PC."
          : zh
            ? "只接收正式版。"
            : "Only stable releases."}
      </small>
      {status?.developerInstall && (
        <small>
          {zh
            ? "开发环境仅提示版本，安装由本机部署脚本管理。"
            : "Development checkout. Notifications only. Install with the deployment script."}
        </small>
      )}
      {!pending &&
        status?.phase !== "error" &&
        status?.updateAvailable &&
        status.availableVersion && (
          <strong>
            {zh ? "有新版本" : "Available"} · {version(status.availableVersion)}{" "}
            {status.availableVersion}
          </strong>
        )}
      {!pending && status?.detail && !staged && (
        <small
          role="status"
          className={status.phase === "error" ? "form-error" : ""}
        >
          {status.detail}
        </small>
      )}
      {issue ? (
        <small role="alert" className="form-error">
          {issue}
        </small>
      ) : (
        note && (
          <small role="status" className="saved-note">
            {note}
          </small>
        )
      )}
      <div className="release-actions">
        {pending && (
          <button
            type="button"
            disabled={working}
            onClick={() => setChoice(null)}
          >
            {zh ? "取消" : "Cancel"}
          </button>
        )}
        {!pending && install && (
          <button
            type="button"
            disabled={working}
            onClick={() => void act("check")}
          >
            {zh ? "重新检查" : "Check Again"}
          </button>
        )}
        <button
          type="button"
          disabled={working}
          className="primary-button"
          onClick={() => {
            if (pending || (!install && !staged))
              void act(pending ? "save" : "check");
            else {
              const apply = () => void act(staged ? "restart" : "install");
              if (canLeave(zh, apply)) apply();
            }
          }}
        >
          {busy ||
            (working
              ? zh
                ? "请稍候…"
                : "Please wait…"
              : pending
                ? zh
                  ? "保存并检查"
                  : "Save & Check"
                : staged
                  ? zh
                    ? "重启并安装"
                    : "Restart to Install"
                  : install
                    ? zh
                      ? "安装并重启"
                      : "Install & Restart"
                    : zh
                      ? "检查更新"
                      : "Check For Updates")}
        </button>
      </div>
    </section>
  );
}
