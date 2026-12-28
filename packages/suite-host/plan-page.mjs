// Foreground, local-only consent surface. Neither browser input nor Apps
// can supply destinations, credentials, task text or model identifiers.
import { createServer } from "node:http";
import { once } from "node:events";
import { randomBytes } from "node:crypto";
import { URL } from "node:url";

const copy = {
  idle: "在这台电脑上连接你的 ChatGPT 订阅。",
  login: "等待你在 OpenAI 完成登录。完成后会自动回到这里。",
  ready: "已连接，等待确认。",
  running: "正在测试。刷新不会重复提交。",
  done: "测试已完成。临时连接已关闭。",
  failed: "未能完成测试，已停止。不会自动重试。",
  expired: "连接未完成",
};
const issues = new Map(
  Object.entries({
    login: "没有收到有效授权，可能已取消或超时。",
    exchange: "授权码兑换失败。请检查网络后重试。",
    permission: "此连接未获准使用 ChatGPT 订阅。",
    identity: "无法核验 OpenAI 的身份信息。请勿重复注册。",
    account: "与原来登录的账号不一致。请使用原账号。",
    binding: "无法保存本机连接信息。",
    catalogue: "无法读取此账号的可用模型列表。",
    worker: "身份已验证，但 App Server 未能连接。",
    selection: "此账号没有所需型号，未切换到其他模型。",
    startup: "本机测试服务未就绪。",
  }),
);
const escape = (s) =>
  String(s).replace(
    /[&<>"]/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c],
  );
const key = () => randomBytes(24).toString("base64url");

export async function localPlanPage({
  work = false,
  description,
  connect,
  run,
  release,
  listenPort = 0,
  lifetime = 1800000,
}) {
  let phase = "idle",
    browser,
    port,
    closed = false,
    timer,
    summary = "";
  const entry = work ? "/approve/" + key() : "/";
  const name = "vxPlan" + key();
  const stop = () => {
    if (closed) return;
    closed = true;
    globalThis.clearTimeout(timer);
    release();
    server.close();
    server.closeAllConnections();
  };
  const server = createServer({ maxHeaderSize: 16384 }, async (req, res) => {
    const host = "127.0.0.1:" + port;
    const headers = {
      "Cache-Control": "no-store",
      "Content-Security-Policy":
        "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'",
      "Referrer-Policy": "same-origin",
      "X-Content-Type-Options": "nosniff",
      "Cross-Origin-Resource-Policy": "same-origin",
      "X-Frame-Options": "DENY",
      Connection: "close",
    };
    function send(status, body = "", extra = {}) {
      if (!res.headersSent)
        res.writeHead(status, { ...headers, ...extra }).end(body);
    }
    const back = () => send(303, "", { Location: "/" });
    if (
      closed ||
      !port ||
      req.headers.host !== host ||
      req.socket.remoteAddress !== "127.0.0.1" ||
      Object.keys(req.headers).some(
        (h) =>
          h === "forwarded" ||
          h.startsWith("x-forwarded-") ||
          h.startsWith("tailscale-"),
      )
    )
      return send(403);
    const match = req.headers.cookie
      ?.split(/;\s*/)
      .find((c) => c.startsWith(name + "="))
      ?.slice(name.length + 1);
    const present = /^[\w-]{32}$/.test(match ?? "");
    if (work && !browser) {
      if (req.method !== "GET" || req.url !== entry) return send(403);
      browser = key();
      return send(303, "", {
        Location: "/",
        "Referrer-Policy": "no-referrer",
        "Set-Cookie":
          name +
          "=" +
          browser +
          "; HttpOnly; SameSite=Lax; Path=/; Max-Age=600",
      });
    }
    if (browser && browser !== match) return send(403);
    if (req.method === "GET" && req.url === "/") {
      const working = ["login", "running"].includes(phase);
      const form = (action, label) =>
        '<form method="post" action="/' +
        action +
        '"><button>' +
        label +
        "</button></form>";
      const action =
        phase === "ready"
          ? work
            ? ""
            : form("run", "Got it · 开始测试")
          : ["idle", "expired"].includes(phase)
            ? form("connect", "Continue with ChatGPT")
            : "";
      const body = `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Vaenyx · App Server</title>
<style>body{margin:0;background:#191917;color:#f6f4ef;font:16px/1.6 system-ui;display:grid;min-height:100svh;place-items:center}main{margin:18px;padding:clamp(20px,4vw,36px);max-width:450px;background:#232220;border:1px solid #403f39;border-radius:22px}small,a{color:#9fdfc4}h1{font-size:24px;margin:.4em 0}p{color:#d9d5cf}button{cursor:pointer;background:#fff;color:#161616;border:0;border-radius:24px;font:600 16px system-ui;min-height:48px;width:100%;margin:8px 0}button:active{opacity:.75}details{margin:1em 0}output{white-space:pre-wrap;overflow-wrap:anywhere}</style>
<main><small>Vaenyx / App Server</small>
<h1>${phase === "ready" ? "You’re using your ChatGPT plan" : work && phase === "failed" ? "连接未完成，请返回工作窗口断开后重连。" : copy[phase]}</h1>
<p>${escape(description)}</p>
<output>${escape(summary)}</output>
<p>会使用 ChatGPT 订阅额度。若允许使用额外点数，也可能消耗点数。请先确认额度设置。不会切换到 API Key。</p>
<a href="https://chatgpt.com/settings/usage" target="_blank" rel="noreferrer">Manage usage · 管理额度</a>
${action}</main></html>`;
      return send(200, body, {
        "Content-Type": "text/html; charset=utf-8",
        ...(!present
          ? {
              "Set-Cookie":
                name +
                "=" +
                key() +
                "; HttpOnly; SameSite=Lax; Path=/; Max-Age=1800",
            }
          : {}),
        ...(working ? { Refresh: "2; url=/" } : {}),
      });
    }
    if (
      req.method !== "POST" ||
      !present ||
      req.headers.origin !== "http://" + host ||
      (req.headers["sec-fetch-site"] &&
        req.headers["sec-fetch-site"] !== "same-origin") ||
      req.headers["transfer-encoding"] ||
      req.headers["content-length"] !== "0"
    )
      return send(403);
    if (req.url === "/connect" && ["idle", "expired"].includes(phase)) {
      browser = match;
      phase = "login";
      let step = "startup";
      summary = "";
      const retry = () => {
        if (!closed) {
          phase = work ? "failed" : "expired";
          summary = issues.get(step);
          if (!work) release();
          back();
        }
      };
      try {
        const model = await connect(
          port,
          (url) => {
            const target = new URL(url);
            if (
              closed ||
              phase !== "login" ||
              target.origin !== "https://auth.openai.com" ||
              target.pathname !== "/api/accounts/authorize" ||
              target.username ||
              target.password ||
              res.headersSent
            )
              throw Error("denied");
            step = "login";
            send(303, "", { Location: target.href });
          },
          (next) => {
            if (issues.has(next)) step = next;
          },
        );
        if (!closed && model && res.headersSent) {
          summary = "Using ChatGPT plan · " + model;
          phase = "ready";
        } else retry();
      } catch {
        retry();
      }
      return;
    }
    if (!work && req.url === "/run" && phase === "ready") {
      phase = "running";
      back();
      try {
        const report = await run();
        if (!closed) {
          summary += "\n" + report;
          phase = "done";
        }
      } catch {
        phase = "failed";
      } finally {
        release();
      }
      return;
    }
    send(409);
  });
  server.requestTimeout = 10000;
  if (
    !Number.isSafeInteger(listenPort) ||
    listenPort < 0 ||
    listenPort > 65535 ||
    (listenPort > 0 && listenPort < 1024)
  )
    throw Error("invalid_port");
  server.listen(listenPort, "127.0.0.1");
  await once(server, "listening");
  port = server.address().port;
  timer = globalThis.setTimeout(stop, lifetime);
  return { url: "http://127.0.0.1:" + port + entry, status: () => phase, stop };
}
