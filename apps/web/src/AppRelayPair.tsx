import { RelayAddress } from "./RelayAddress";
import { useEffect, useState, type ReactNode } from "react";
import type { AppProfile } from "@vaenyx/contracts";
import { fetchAppProfiles, deleteAppProfile } from "./api";
import { RelayLabel } from "./RelayLabel";
import "./app-relay-pair.css";

type List = { legacy: string[]; tested: string[] };
type Code = { code: string; expires: number };
async function owner<T>(body?: unknown, suffix = ""): Promise<T> {
  const r = await fetch("/v1/app-profiles/pair" + suffix, {
    cache: "no-store",
    redirect: "error",
    credentials: "same-origin",
    ...(body
      ? {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-vaenyx-action": "1",
          },
          body: JSON.stringify(body),
        }
      : {}),
  });
  const data = await r.json();
  if (!r.ok) throw new Error(data.error);
  return data;
}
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
  const [data, setData] = useState<List>();
  const [apps, setApps] = useState<AppProfile[]>([]);
  const [pending, setPending] = useState<Code>();
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [confirm, setConfirm] = useState("");
  const [revision, refresh] = useState(0);
  const [showQr, setShowQr] = useState(false);
  useEffect(() => {
    let active = true;
    let timer: number | undefined;
    async function load() {
      try {
        const [info, all] = await Promise.all([
          owner<List>(),
          fetchAppProfiles(),
        ]);
        if (!active) return;
        const connected = all.filter((p) => p.kind === "relay");
        setApps(connected);
        setData(info);
        if (
          pending &&
          connected.some(
            (p) =>
              !info.legacy.includes(p.id) &&
              !apps.some((old) => old.id === p.id),
          )
        ) {
          setPending(undefined);
          return;
        }
      } catch {
        if (active)
          setError(
            zh
              ? "无法读取连接，请重试。"
              : "Could not load connections. Retry.",
          );
      }
      if (active && pending) timer = window.setTimeout(() => void load(), 3000);
    }
    void load();
    const onFocus = () => {
      if (!pending) void load();
    };
    window.addEventListener("focus", onFocus);
    const expiry = pending
      ? window.setTimeout(
          () => setPending(undefined),
          Math.max(0, pending.expires - Date.now()),
        )
      : undefined;
    return () => {
      window.removeEventListener("focus", onFocus);
      active = false;
      window.clearTimeout(timer);
      window.clearTimeout(expiry);
    };
  }, [revision, pending, zh]);
  useEffect(() => {
    if (!enabled) setPending(undefined);
  }, [enabled]);
  async function copy(item: Code) {
    try {
      await navigator.clipboard.writeText(item.code);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }
  async function generate() {
    setBusy(true);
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
                "请先在「模型」登录订阅，并选为聊天主模型。",
                "Sign in under Models and select a subscription for chat.",
              )
            : t(
                "生成失败。请在运行 Vaenyx 的电脑上重试。",
                "Could not create a code. Retry on the Vaenyx computer.",
              ),
      );
    } finally {
      setBusy(false);
    }
  }
  async function remove(id: string) {
    if (confirm !== id) {
      setConfirm(id);
      return;
    }
    setBusy(true);
    setError("");
    try {
      if (id === "previous")
        await owner(
          { legacy: data?.legacy, tested: data?.tested[0] },
          "/retire",
        );
      else await deleteAppProfile(id);
      setPending(undefined);

      refresh((n) => n + 1);
    } catch {
      setError(
        t(
          "未能断开，请刷新列表核对。",
          "Could not confirm removal. Refresh the list.",
        ),
      );
    } finally {
      setConfirm("");
      setBusy(false);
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
          {confirm === id ? t("确定断开", "Confirm Disconnect") : label}
        </button>
        {confirm === id && (
          <button
            className="door-copy"
            type="button"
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
            {t("生成并复制连接码", "Generate And Copy Code")}
          </button>
          <p>
            {t(
              "只粘贴到你信任的 App。5 分钟内可用一次，连接后可使用主订阅。",
              "Paste only in a trusted app to grant access to your main subscription. Single use within 5 minutes.",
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
                  : t("点击下方复制连接码。", "Copy the code below.")}
              </strong>
              <div className="pair-actions">
                <button
                  className="door-copy"
                  type="button"
                  onClick={() => void copy(pending)}
                >
                  {t("复制连接码", "Copy Code")}
                </button>
                <button
                  className="door-copy"
                  type="button"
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
        <h3>{t("已连接的 App", "Connected Apps")}</h3>
        <button
          type="button"
          className="door-copy"
          onClick={() => {
            setError("");
            refresh((n) => n + 1);
          }}
        >
          {t("刷新列表", "Refresh Apps")}
        </button>
      </div>
      {data && !apps.length && (
        <p>{t("还没有连接 App。", "No connected apps yet.")}</p>
      )}
      <div className="pair-rows">
        {apps.map((p) => (
          <details key={p.id} className="door-app">
            <summary className="door-app-head">
              <span
                className={enabled && p.enabled ? "pair-dot" : "pair-dot off"}
              />
              <span>
                {p.displayName || p.name}
                {p.displayName && <small>{p.name}</small>}
              </span>
              {data?.legacy.includes(p.id) && (
                <small>{t("旧连接", "Previous")}</small>
              )}
            </summary>
            <RelayLabel
              zh={zh}
              profile={p}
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
            {disconnect(p.id, t("断开连接", "Disconnect"))}
          </details>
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
