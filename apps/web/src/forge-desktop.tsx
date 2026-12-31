import { useLayoutEffect, useRef, useState } from "react";
import {
  desktop,
  DesktopFailure,
  localPage,
  type Action,
  type Session,
} from "./forge-loopback";
import "./forge-desktop.css";

type Props = { zh: boolean; thread: { id: number; draft: string } };
const lifetime = 15 * 60 * 1000;

export function ForgeDesktop({
  zh,
  thread,
  active,
}: Props & { active: boolean }) {
  if (!active) return null;
  if (!localPage())
    return (
      <small className="forge-offline">
        {zh
          ? "桌面未连接 · 请在同一台电脑上打开 Vaenyx"
          : "Desktop disconnected · Open Vaenyx on the same computer"}
      </small>
    );
  return <DesktopPanel zh={zh} thread={thread} />;
}

function DesktopPanel({ zh, thread }: Props) {
  const t = (en: string, cn: string) => (zh ? cn : en);
  const session = useRef<Session | null>(null);
  const request = useRef<AbortController | null>(null);
  const current = useRef(thread);
  const [pairing, setPairing] = useState(false);
  const [code, setCode] = useState("");
  const [until, setUntil] = useState(0);
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState<Action | null>(null);
  const [message, setMessage] = useState("");
  const [failed, setFailed] = useState(false);
  const submitted = useRef(new WeakSet<Props["thread"]>());
  const valid = !!thread.draft.trim() && [...thread.draft].length <= 4000;
  function reset() {
    session.current = null;
    setUntil(0);
    setCode("");
    setPairing(false);
    setBusy(false);
  }
  function stop() {
    request.current?.abort();
    request.current = null;
    setPending(null);
    reset();
  }
  useLayoutEffect(() => {
    current.current = thread;
  }, [thread]);
  useLayoutEffect(() => {
    const leave = () => {
      stop();
      setMessage("");
    };
    window.addEventListener("pagehide", leave);
    return () => {
      window.removeEventListener("pagehide", leave);
      request.current?.abort();
      request.current = null;
      session.current = null;
    };
  }, []);
  useLayoutEffect(() => {
    if (!until) return;
    const timer = window.setTimeout(
      () => {
        stop();
        setFailed(true);
        setMessage(
          t(
            "Pairing expired. Check the desktop before sending again.",
            "配对已过期，请先核对桌面端再发送。",
          ),
        );
      },
      Math.max(0, until - Date.now()),
    );
    return () => window.clearTimeout(timer);
  }, [until, zh]);

  function failure(error: unknown, action: Action) {
    const { status, uncertain } =
      error instanceof DesktopFailure ? error : new DesktopFailure(0);
    if (action === "disconnect" || status === 401 || status === 403) reset();
    if (action === "disconnect")
      return t(
        "Disconnected here. Desktop revocation unconfirmed.",
        "本页已断开。桌面端撤销尚未确认。",
      );
    if (uncertain) {
      submitted.current.add(thread);
      return t(
        "Delivery unknown. Check desktop Forge before sending again.",
        "接收结果未知，请先查看桌面 Forge，避免重复发送。",
      );
    }
    switch (status) {
      case 400:
        return t("Check the code or draft format.", "请检查配对码或草稿格式。");
      case 401:
        return t(
          "Invalid or expired pairing. Pair again.",
          "配对无效或已过期，请重新配对。",
        );
      case 403:
        return t(
          "Access denied. Verify the local owner session.",
          "无权连接，请确认在本机用主人账号登录。",
        );
      case 409:
        return t(
          "Desktop busy or draft declined. Nothing was added.",
          "桌面忙或未同意接收，草稿未添加。",
        );
      case 429:
        return t(
          "Too many attempts. Wait before retrying.",
          "操作过于频繁，请稍后重试。",
        );
      case 502:
        return t(
          "Unexpected desktop reply. Check the Forge version.",
          "桌面响应异常，请核对 Forge 版本。",
        );
      case 503:
        return t(
          "Desktop unavailable. Check Forge.",
          "桌面暂不可用，请检查 Forge。",
        );
      default:
        return t(
          "No connection. Open desktop Forge on this computer.",
          "未连接，请在本机打开桌面 Forge。",
        );
    }
  }
  async function run(action: Action) {
    if (
      request.current ||
      (action === "draft" && (!valid || busy || submitted.current.has(thread)))
    )
      return;
    const controller = new AbortController();
    const start = Date.now();
    request.current = controller;
    setPending(action);
    setMessage("");
    setFailed(false);
    const timer = window.setTimeout(
      () => controller.abort(),
      action === "draft" ? 60000 : 8000,
    );
    const send = <T extends Action>(kind: T, text = "") =>
      desktop(
        kind,
        session.current,
        text,
        controller.signal,
        () =>
          request.current === controller &&
          (kind !== "draft" || current.current === thread),
      );
    try {
      if (action === "pair") {
        setCode("");
        const result = await send("pair", code);
        if (request.current !== controller) return;
        session.current = { token: result.token, until: start + lifetime };
        setUntil(session.current.until);
        setPairing(false);
      }
      if (action === "status" || action === "pair") {
        const result = await send("status");
        if (request.current !== controller) return;
        setBusy(result.busy);
        setMessage(
          result.busy
            ? t(
                "Desktop busy. Check again when ready.",
                "桌面忙，空闲后请再检查。",
              )
            : t(
                "Ready · Only the current draft will be sent.",
                "已就绪 · 仅发送输入框中的当前草稿。",
              ),
        );
      } else if (action === "draft") {
        await send("draft", thread.draft);
        if (request.current !== controller) return;
        submitted.current.add(thread);
        setMessage(
          t(
            "Draft accepted on desktop. Nothing was run.",
            "桌面已接收草稿，未执行操作。",
          ),
        );
      } else {
        await send("disconnect");
        if (request.current !== controller) return;
        reset();
        setMessage(t("Disconnected.", "已断开。"));
      }
    } catch (error) {
      if (request.current !== controller) return;
      if ((action === "status" || action === "pair") && session.current)
        setBusy(true);
      setFailed(true);
      setMessage(failure(error, action));
    } finally {
      window.clearTimeout(timer);
      if (request.current === controller) {
        request.current = null;
        setPending(null);
      }
    }
  }
  const locked = pending !== null;
  return (
    <div className="forge-desktop">
      <div className="forge-actions">
        {until ? (
          <>
            <strong>
              {busy
                ? t("Not Ready", "未就绪")
                : t("Desktop Paired", "已配对桌面")}
            </strong>
            <button disabled={locked} onClick={() => void run("status")}>
              {t("Check", "检查")}
            </button>
            <button
              className="forge-drop"
              disabled={locked}
              onClick={() => void run("disconnect")}
            >
              {t("Disconnect", "断开")}
            </button>
            <button
              className="forge-solid"
              disabled={
                locked || !valid || busy || submitted.current.has(thread)
              }
              onClick={() => void run("draft")}
            >
              {t("Send Current Draft", "发送当前草稿")}
            </button>
          </>
        ) : pairing ? (
          <>
            <input
              type="password"
              aria-label={t("Pairing Code", "配对码")}
              autoComplete="off"
              inputMode="numeric"
              maxLength={8}
              placeholder={t("8-digit code", "8 位配对码")}
              disabled={locked}
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/[^0-9]/g, ""))}
            />
            <button
              className="forge-solid"
              disabled={locked || code.length !== 8}
              onClick={() => void run("pair")}
            >
              {t("Pair", "配对")}
            </button>
            <button
              disabled={locked}
              onClick={() => {
                reset();
                setMessage("");
              }}
            >
              {t("Cancel", "取消")}
            </button>
          </>
        ) : (
          <>
            <strong>{t("Desktop Disconnected", "桌面未连接")}</strong>
            <button
              className="forge-outline"
              onClick={() => {
                setMessage("");
                setPairing(true);
              }}
            >
              {t("Connect Desktop Forge", "连接桌面 Forge")}
            </button>
          </>
        )}
      </div>
      <small role="status" aria-live="polite" data-error={failed}>
        {pending === "draft"
          ? t("Confirm receipt in desktop Forge…", "请在桌面 Forge 确认接收…")
          : locked
            ? t("Connecting…", "连接中…")
            : until && [...thread.draft].length > 4000
              ? t(
                  "Desktop accepts up to 4,000 characters. Shorten the draft.",
                  "桌面最多接收 4,000 字符，请缩短草稿。",
                )
              : message ||
                (pairing
                  ? t(
                      "Enter the code shown on this computer. Pairing lasts up to 15 minutes.",
                      "输入本机桌面端显示的配对码，配对最长有效 15 分钟。",
                    )
                  : "")}
      </small>
    </div>
  );
}
