import { useEffect, useState, createContext, useContext } from "react";
import { useI18n } from "./i18n";
import { createPortal } from "react-dom";

declare const __VAENYX_BUILD__: string;
export const build = __VAENYX_BUILD__;
export const ComputerOnline = createContext<boolean | null>(null);

export function useComputerStatus() {
  const [server, setServer] = useState("");
  const [online, setOnline] = useState<boolean | null>(null);
  useEffect(() => {
    let active: AbortController | undefined;
    const stop = () => {
      active?.abort();
      active = undefined;
    };
    const offline = () => {
      stop();
      setOnline(false);
    };
    const check = async () => {
      if (document.hidden) return;
      stop();
      const request = new AbortController();
      active = request;
      const timeout = setTimeout(() => request.abort(), 6500);
      try {
        const res = await fetch("/v1/companion", {
          cache: "no-store",
          credentials: "omit",
          redirect: "error",
          signal: request.signal,
        });
        if (!res.ok) throw Error();
        const info = await res.json();
        if (
          info?.product !== "Vaenyx" ||
          info.edition !== "core" ||
          typeof info.version !== "string" ||
          !/^\d+\.\d+\.\d+\.\d+(-dev)?$/.test(info.version)
        )
          throw Error();
        if (active !== request) return;
        setServer(info.version);
        setOnline(true);
      } catch {
        if (active === request) setOnline(false);
      } finally {
        clearTimeout(timeout);
      }
    };
    const events = ["pageshow", "focus", "online"] as const;
    for (const event of events) window.addEventListener(event, check);
    document.addEventListener("visibilitychange", check);
    window.addEventListener("offline", offline);
    void check();
    const poll = setInterval(check, 10000);
    return () => {
      stop();
      clearInterval(poll);
      for (const event of events) window.removeEventListener(event, check);
      document.removeEventListener("visibilitychange", check);
      window.removeEventListener("offline", offline);
    };
  }, []);
  return { online, update: server && server !== build ? server : "" };
}

// Native workspaces may suppress browser confirm() dialogs.
export function canLeave(zh: boolean, proceed: () => void) {
  if (
    document.querySelector(
      '[data-dictating="true"],.family-talk-toggle[aria-pressed="true"],.mic-record-group,.mic-progress',
    )
  ) {
    return leavePrompt(zh);
  }
  const unsaved =
    document.querySelector('[data-forge-draft="true"]') ||
    Array.from(
      document.querySelectorAll(
        "textarea, input[type=password], input[type=file]",
      ),
    ).some(
      (el) =>
        (el instanceof HTMLTextAreaElement || el instanceof HTMLInputElement) &&
        el.value &&
        !el.readOnly,
    );
  if (unsaved) return leavePrompt(zh, proceed);
  return true;
}

function leavePrompt(zh: boolean, proceed?: () => void) {
  if (document.querySelector(".pc-confirm")) return false;
  const modal = document.createElement("dialog");
  modal.className = "pc-confirm";
  const message = document.createElement("p");
  message.textContent = proceed
    ? zh
      ? "未发送的内容可能丢失。仍要离开吗？"
      : "Unsent work may be lost. Leave this page?"
    : zh
      ? "请先结束语音输入。"
      : "Finish voice input first.";
  modal.setAttribute("aria-label", message.textContent);
  modal.append(message);
  const cancel = document.createElement("button");
  cancel.type = "button";
  cancel.textContent = zh ? "留在此页" : "Stay";
  cancel.onclick = () => modal.close();
  modal.append(cancel);
  if (proceed) {
    const go = document.createElement("button");
    go.type = "button";
    go.textContent = zh ? "继续" : "Continue";
    go.onclick = () => {
      modal.close();
      proceed();
    };
    modal.append(go);
  }
  modal.onclose = () => modal.remove();
  document.body.append(modal);
  modal.showModal();
  return false;
}

export function UpdateNotice({
  version,
  refresh,
}: {
  version: string;
  refresh: () => Promise<void>;
}) {
  const { lang } = useI18n();
  const zh = lang === "zh";
  const online = useContext(ComputerOnline);
  const [container, setContainer] = useState<Element>(document.body);
  useEffect(() => {
    const sync = () =>
      setContainer(
        document.querySelector("dialog.forge-shell[open]") ?? document.body,
      );
    sync();
    document.addEventListener("toggle", sync, true);
    document.addEventListener("close", sync, true);
    return () => {
      document.removeEventListener("toggle", sync, true);
      document.removeEventListener("close", sync, true);
    };
  }, []);
  return createPortal(
    <div className="build-notice" role="status">
      <button
        className="update-banner"
        disabled={!online}
        type="button"
        onClick={() => {
          if (canLeave(zh, () => void refresh())) void refresh();
        }}
      >
        {online
          ? zh
            ? "有新版本 · 点此刷新"
            : "New Version · Refresh"
          : zh
            ? "等待重新连接"
            : "Waiting to reconnect"}{" "}
        · v{version}
      </button>
    </div>,
    container,
  );
}
