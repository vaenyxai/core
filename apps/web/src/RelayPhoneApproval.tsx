import { useEffect, useMemo, useState } from "react";
import { useI18n } from "./i18n.js";
import { encodeQr, qrSvgPath } from "./qr.js";

interface PhoneStatus {
  status: "pending" | "approved" | "denied";
  client_origin: string;
  account: string;
  expires_at: string;
  code?: string;
  state?: string;
  return_uri?: string;
}

export function postApproval(
  origin: string,
  destination: string,
  code: string,
  state: string,
) {
  const target = new URL(destination);
  if (
    target.protocol !== "https:" ||
    target.origin !== origin ||
    target.href !== destination ||
    target.username ||
    target.password ||
    target.hash ||
    target.search ||
    ![code, state].every((value) => /^[a-zA-Z0-9_-]{43,128}$/.test(value))
  )
    throw Error("RELAY_CONNECT_ORIGIN_MISMATCH");
  const form = document.createElement("form");
  form.method = "POST";
  form.action = destination;
  form.hidden = true;
  for (const [name, value] of [
    ["code", code],
    ["state", state],
  ] as const) {
    const input = document.createElement("input");
    input.type = "hidden";
    input.name = name;
    input.value = value;
    form.append(input);
  }
  document.body.append(form);
  try {
    form.submit();
  } finally {
    form.remove();
  }
}

// This screen is on the initiating computer. No Owner login or workspace
// needs to be shared with it. This browser still needs its PKCE verifier.
export function RelayPhoneApproval({ id }: { id: string }) {
  const zh = useI18n().lang === "zh";
  const [info, setInfo] = useState<PhoneStatus | null>(null);
  const [ended, setEnded] = useState<
    "denied" | "expired" | "offline" | "approved" | null
  >(null);
  const qr = useMemo(() => {
    try {
      return encodeQr(location.origin + "/?connect=" + id);
    } catch {
      return null;
    }
  }, [id]);
  useEffect(() => {
    if (!qr) return;
    let active = true;
    let timer: number;
    const controller = new AbortController();
    const until = Date.now() + 300_000;
    async function tick() {
      if (!active) return;
      if (Date.now() >= until) {
        setEnded("expired");
        return;
      }
      try {
        const response = await fetch("/v1/relay/connect/" + id + "/phone", {
          method: "POST",
          cache: "no-store",
          redirect: "error",
          credentials: "same-origin",
          headers: {
            "x-vaenyx-action": "1",
            "content-type": "application/json",
          },
          body: "{}",
          signal: AbortSignal.any([
            controller.signal,
            AbortSignal.timeout(12000),
          ]),
        });
        if (!active) return;
        if (!response.ok) {
          setEnded(response.status === 403 ? "offline" : "expired");
          return;
        }
        const result: PhoneStatus = await response.json();
        if (!active) return;
        if (
          result.status === "approved" &&
          result.code &&
          result.state &&
          result.return_uri
        ) {
          setEnded("approved");
          postApproval(
            result.client_origin,
            result.return_uri,
            result.code,
            result.state,
          );
          return;
        }
        if (result.status !== "pending") {
          setEnded("denied");
          return;
        }
        setInfo(result);
        timer = window.setTimeout(tick, 2200);
      } catch {
        if (active) setEnded("offline");
      }
    }
    // Delay first request to avoid a duplicate read on React strict-mode mount.
    timer = window.setTimeout(tick, 0);
    return () => {
      active = false;
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [id, qr]);
  return (
    <main className="auth-shell">
      <section
        className="auth-card"
        style={{ textAlign: "center", overflowWrap: "anywhere" }}
      >
        <h1>{zh ? "用手机确认" : "Approve On Your Phone"}</h1>
        {ended || !qr ? (
          <p role="status">
            {ended === "approved"
              ? zh
                ? "已批准，正在返回 App…"
                : "Approved. Returning to the app…"
              : ended === "denied"
                ? zh
                  ? "连接已拒绝。"
                  : "Connection declined."
                : ended === "offline"
                  ? zh
                    ? "无法确认，请检查你的 Tailscale 私网后回到 App 重新连接。"
                    : "Check your Tailscale connection and restart from the app."
                  : zh
                    ? "连接请求已失效。请回到 App 重新连接。"
                    : "Request expired. Restart from the app."}
          </p>
        ) : info ? (
          <>
            <strong>{info.client_origin}</strong>
            <p>
              {zh ? "账号标识" : "Account Reference"} · {info.account}
            </p>
            <svg
              role="img"
              aria-label={zh ? "连接请求二维码" : "Connection Request QR Code"}
              viewBox={`-4 -4 ${qr.size + 8} ${qr.size + 8}`}
              shapeRendering="crispEdges"
              style={{
                background: "white",
                width: "min(100%, 260px)",
                height: "auto",
              }}
            >
              <path d={qrSvgPath(qr)} fill="black" />
            </svg>
            <p>
              {zh
                ? "手机登录同一 Tailscale 账号。用手机相机扫码，在 Vaenyx 核对网站和账号后批准。请保持此页打开。"
                : "Use the same Tailscale login. Scan with your phone camera and approve in Vaenyx after checking the site and account. Keep this page open."}
            </p>
            <p>
              {zh ? "有效至 " : "Expires "}
              {new Date(info.expires_at).toLocaleTimeString()}
            </p>
          </>
        ) : (
          <p role="status">{zh ? "准备中…" : "Preparing…"}</p>
        )}
        {ended !== "approved" && (
          <button type="button" onClick={() => window.history.back()}>
            {zh ? "返回 App" : "Back To App"}
          </button>
        )}
      </section>
    </main>
  );
}
