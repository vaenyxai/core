import { RelayAddress } from "./RelayAddress";
import { useState, type ReactNode } from "react";
import { useRelayApps, owner, type Code } from "./useRelayApps";
import { showSavedToast } from "./toast.js";
import { deleteAppProfile } from "./api";
import { RelayUsage } from "./RelayUsage";
import { RelayLabel } from "./RelayLabel";
import "./app-relay-pair.css";

export function AppRelayPair({
  zh,
  enabled,
  qr,
}: {
  zh: boolean;
  enabled: boolean;
  qr: (value: string) => ReactNode;
}) {
  const t = (cn: string, en: string) => (zh ? cn : en);
  const {
    data,
    apps,
    setApps,
    pending,
    setPending,
    reload,
    failed,
    status,
    loading,
  } = useRelayApps(zh, enabled);
  const [usageId, setUsageId] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [action, setAction] = useState<
    "generate" | "copy" | "disconnect" | null
  >(null);
  const busy = action !== null;
  const [error, setError] = useState("");
  const [confirm, setConfirm] = useState("");
  const [showQr, setShowQr] = useState(false);
  async function copy(item: Code, manual = false) {
    if (manual) {
      setAction("copy");
      setError("");
    }
    try {
      await navigator.clipboard.writeText(item.code);
      setCopied(true);
      if (manual) showSavedToast(t("已复制连接码", "Code copied"));
    } catch {
      setCopied(false);
      setError(
        t(
          "无法复制，请允许剪贴板访问后重试，或扫码连接。",
          "Copy failed. Allow clipboard access and retry, or scan the QR code.",
        ),
      );
    } finally {
      if (manual) setAction(null);
    }
  }
  async function generate() {
    setAction("generate");
    setError("");
    setShowQr(false);
    setPending(undefined);
    setCopied(false);
    try {
      const item = await owner<Code>({});
      setPending(item);
      await copy(item);
    } catch (e) {
      const reason = e instanceof Error ? e.message : "";
      setError(
        reason === "RELAY_TAILNET_REQUIRED"
          ? t(
              "请先在这台电脑连接 Tailscale 并开启私人访问。",
              "Connect Tailscale and enable private access on this computer.",
            )
          : ["subscription_required", "sign_in"].includes(reason)
            ? t(
                "请先在「连接」登录订阅，并在 App Relay 选择该订阅。",
                "Sign in under Connection and select a subscription in App Relay.",
              )
            : t(
                "生成失败。请在运行 Vaenyx 的电脑上重试。",
                "Could not create a code. Retry on the Vaenyx computer.",
              ),
      );
    } finally {
      setAction(null);
    }
  }
  async function remove(id: string) {
    if (confirm !== id) {
      setConfirm(id);
      return;
    }
    setAction("disconnect");
    setError("");
    try {
      if (id === "previous")
        await owner(
          { legacy: data?.legacy, tested: data?.tested[0] },
          "/retire",
        );
      else await deleteAppProfile(id);
      setPending(undefined);

      showSavedToast(t("已断开连接", "Disconnected"));
      reload();
    } catch {
      setError(
        t(
          "未能断开，请刷新列表核对。",
          "Could not confirm removal. Refresh the list.",
        ),
      );
    } finally {
      setConfirm("");
      setAction(null);
    }
  }
  function disconnect(id: string, label: string) {
    return (
      <div className="pair-actions">
        <button
          type="button"
          disabled={busy}
          className="door-copy pair-remove"
          onClick={() => void remove(id)}
        >
          {confirm === id
            ? action === "disconnect"
              ? t("正在断开…", "Disconnecting…")
              : t("确定断开", "Confirm Disconnect")
            : label}
        </button>
        {confirm === id && (
          <button
            className="door-copy"
            type="button"
            disabled={busy}
            onClick={() => setConfirm("")}
          >
            {t("取消", "Cancel")}
          </button>
        )}
      </div>
    );
  }
  return (
    <div className="pair-box">
      {enabled && data && (
        <>
          <RelayAddress zh={zh} />
          <button
            type="button"
            className="pair-generate"
            disabled={busy}
            onClick={() => void generate()}
          >
            {action === "generate"
              ? t("正在生成…", "Generating…")
              : t("生成并复制连接码", "Generate And Copy Code")}
          </button>
          <p>
            {t(
              "只粘贴到你信任的 App。5 分钟内可用一次，连接后可使用App Relay 订阅。",
              "Grants App Relay subscription access. Trusted apps only. One use within 5 minutes.",
            )}
          </p>
          {pending && (
            <div role="status">
              <strong>
                {copied
                  ? t(
                      "已复制，去 App 粘贴连接码。",
                      "Copied. Paste the code into your app.",
                    )
                  : t("连接码已生成。", "Code ready.")}
              </strong>
              <div className="pair-actions">
                <button
                  className="door-copy"
                  type="button"
                  disabled={busy}
                  onClick={() => void copy(pending, true)}
                >
                  {action === "copy"
                    ? t("正在复制…", "Copying…")
                    : t("复制连接码", "Copy Code")}
                </button>
                <button
                  className="door-copy"
                  type="button"
                  aria-expanded={showQr}
                  onClick={() => setShowQr(!showQr)}
                >
                  {showQr
                    ? t("隐藏二维码", "Hide QR Code")
                    : t("显示二维码", "Show QR Code")}
                </button>
              </div>
              {showQr && qr(pending.code)}
            </div>
          )}
        </>
      )}
      {error && <p role="alert">{error}</p>}
      <div className="ai-relay-head">
        <h3>
          {t("已连接的 App", "Connected Apps")}
          {data && <span className="pair-count">{apps.length}</span>}
        </h3>
        <button
          type="button"
          className="door-copy pair-refresh"
          disabled={busy || status === "loading" || loading}
          aria-busy={status === "loading" || loading}
          aria-live="polite"
          onClick={() => {
            setError("");
            reload(true);
          }}
        >
          {status === "done" ? (
            <>
              <span aria-hidden="true">✓</span>
              {t("已刷新", "Refreshed")}
            </>
          ) : (
            <>
              <svg
                width="16"
                height="16"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M20 11a8 8 0 1 0-2 6M20 5v6h-6" />
              </svg>
              {loading
                ? t("读取中…", "Loading…")
                : status === "loading"
                  ? t("刷新中…", "Refreshing…")
                  : t("刷新列表", "Refresh Apps")}
            </>
          )}
        </button>
      </div>
      {failed && (
        <p role="alert">
          {t("刷新失败，请重试。", "Could not refresh apps. Try again.")}
        </p>
      )}
      {data && !apps.length && (
        <p>{t("还没有连接 App。", "No connected apps yet.")}</p>
      )}
      <div className="pair-rows">
        {apps.map((p) => (
          <div className="pair-row" key={p.id}>
            <span
              role="img"
              aria-label={[
                enabled && p.enabled
                  ? t("已启用", "Enabled")
                  : t("已停用", "Disabled"),
                data?.legacy.includes(p.id)
                  ? t("旧连接", "Legacy connection")
                  : t("新连接", "Paired connection"),
              ].join(" · ")}
              title={
                data?.legacy.includes(p.id)
                  ? t("旧连接", "Legacy connection")
                  : t("新连接", "Paired connection")
              }
              className={enabled && p.enabled ? "pair-dot" : "pair-dot off"}
              data-legacy={data?.legacy.includes(p.id)}
            />
            <RelayLabel
              disabled={busy}
              zh={zh}
              profile={p}
              confirming={confirm === p.id}
              usage={<button type="button" className="door-copy pair-usage" disabled={busy}
                aria-expanded={usageId === p.id}
                onClick={() => setUsageId(old => old === p.id ? null : p.id)}>
                {t("用量", "Usage")}
              </button>}
              disconnect={disconnect(p.id, t("断开连接", "Disconnect"))}
              onChange={(name) =>
                setApps((rows) =>
                  rows.map((r) =>
                    r.id === p.id
                      ? { ...r, displayName: name ?? undefined }
                      : r,
                  ),
                )
              }
            />
            {usageId === p.id && <RelayUsage profile={p} zh={zh} />}
          </div>
        ))}
      </div>
      {data &&
        data.legacy.length > 0 &&
        data.tested.length > 0 &&
        disconnect(
          "previous",
          t("断开全部旧连接", "Disconnect All Previous Apps") +
            " (" +
            data.legacy.length +
            ")",
        )}
    </div>
  );
}
