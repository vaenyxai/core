import { useEffect, useState } from "react";

type State = "checking" | "remote" | "missing" | "failed" | URL;

// This endpoint reports installation only. Suite owns the signed-in member's
// connection, app permissions and revocation in its own browser context.
export function WorkSettings({ zh, compact = false }: {
  zh: boolean;
  compact?: boolean;
}) {
  const t = (cn: string, en: string) => zh ? cn : en;
  const [state, setState] = useState<State>("checking");
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!["127.0.0.1", "localhost"].includes(window.location.hostname)) {
      setState("remote");
      return;
    }
    const control = new AbortController();
    let current = true;
    const timer = window.setTimeout(() => control.abort(), 8000);
    async function read() {
      const res = await fetch("/v1/settings/work", {
        cache: "no-store",
        redirect: "error",
        credentials: "same-origin",
        signal: control.signal,
      });
      if (res.status === 403) return "remote" as const;
      if (!res.ok) throw Error();
      const { site } = await res.json();
      if (site === null) return "missing" as const;
      const url = new URL(site);
      if (url.protocol !== "https:" || site !== url.origin + "/#ai") throw Error();
      return url;
    }
    void read()
      .then(next => { if (current) setState(next); })
      .catch(() => { if (current) setState("failed"); })
      .finally(() => window.clearTimeout(timer));
    return () => {
      current = false;
      control.abort();
      window.clearTimeout(timer);
    };
  }, [attempt]);

  const site = state instanceof URL ? state : null;
  const note = site ? site.host + " · " + t("本机组件已就绪", "Local Component Ready")
    : state === "checking" ? t("正在检查本机组件…", "Checking this computer…")
    : state === "remote" ? t("请在运行 Vaenyx 的电脑上用用户模式打开此页。", "Open this page in User Mode on the computer running Vaenyx.")
    : state === "missing" ? t("请管理员检查本机的工作组件和 Suite 网址。", "Ask your administrator to check the work component and Suite address on this computer.")
    : t("未能检查本机组件，请重试。", "Could not check this computer. Try again.");
  return (
    <section className={compact ? "work-entry" : "settings-card work-entry"}>
      {compact
        ? <h3 className="ai-group">3 · AI App Server</h3>
        : <h2>AI App Server</h2>}
      <div className="work-summary">
        <div>
          <strong>OpenAI · ChatGPT</strong>
          <p className="ai-hint" role="status">{note}</p>
        </div>
        {site ? (
          <a className="work-open" href={site.href} target="_blank" rel="noopener noreferrer">
            {t("打开 Suite", "Open Suite")} <span aria-hidden="true">↗</span>
          </a>
        ) : state !== "remote" && (
          <button type="button" disabled={state === "checking"} onClick={() => {
            setState("checking");
            setAttempt(n => n + 1);
          }}>{state === "checking" ? t("检查中…", "Checking…") : t("重新检查", "Check Again")}</button>
        )}
      </div>
      {!compact && <>
        <ol>
          <li>{t("在本机打开 Suite，选择 Core，登录自己的 ChatGPT 账号。", "Open Suite on this computer, select Core and sign in with your own ChatGPT account.")}</li>
          <li>{t("在 Suite 确认连接，逐个允许工作应用。使用时保留该标签页。", "Check the connection in Suite and allow each work app individually. Keep that tab open.")}</li>
          <li>{t("回到应用的「分配」测试任务。在 Suite 可随时撤销授权或断开连接。", "Test each task in the app’s Assign tab. Revoke access or disconnect in Suite.")}</li>
        </ol>
        <p className="ai-hint">{t("仅限本机文字任务。内容发给 OpenAI，使用你的订阅额度，启用额外点数后也可能消耗点数。个人 CLI 和 App Relay 保持独立。", "Text tasks on this computer go to OpenAI and use your plan allowance, including extra credits if enabled. Your personal CLI and App Relay stay separate.")}</p>
      </>}
    </section>
  );
}
