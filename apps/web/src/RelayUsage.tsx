import { useEffect, useState } from "react";
import type { AppProfile, RelayUsageResponse } from "@vaenyx/contracts";
import { fetchRelayUsage } from "./api";
import { PersonalProviderApprovals } from "./PersonalProviderApprovals";

const engines: Record<string, string> = {
  "openai-cli": "OpenAI",
  "claude-cli": "Anthropic",
  "api-local": "Local",
  "api-openai": "OpenAI API",
  "api-anthropic": "Anthropic API",
  "api-deepseek": "DeepSeek API",
  "api-zai": "Z.ai API",
  "api-gemini": "Gemini API",
  "api-groq": "Groq API",
  "api-grok": "Grok API",
  "api-openrouter": "OpenRouter API",
  "api-mistral": "Mistral API",
  "api-cerebras": "Cerebras API",
  "api-zhipu": "Zhipu API",
};
function provider(engine: string) {
  return Object.hasOwn(engines, engine) ? engines[engine] : engine;
}

// SQLite CURRENT_TIMESTAMP is UTC without an offset.
function callTime(value: string, zh: boolean) {
  const utc = /^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/.test(value)
    ? value.replace(" ", "T") + "Z"
    : value;
  const date = new Date(utc);
  return Number.isFinite(date.getTime())
    ? date.toLocaleString(zh ? "zh-CN" : undefined, {
        month: "short",
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      })
    : value;
}

export function RelayUsage({
  profile,
  zh,
}: {
  profile?: AppProfile;
  zh: boolean;
}) {
  const id = profile?.id;
  const [report, setReport] = useState<RelayUsageResponse>();
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    setReport(undefined);
    setFailed(false);
    void fetchRelayUsage(id)
      .then((result) => {
        if (!active) return;
        // A server without profile filtering must never display combined data here.
        if (
          id !== undefined &&
          (!Array.isArray(result.calls) ||
            result.rows.some((row) => row.appId !== id))
        ) {
          setFailed(true);
          return;
        }
        setReport(result);
      })
      .catch(() => {
        if (active) setFailed(true);
      });
    return () => {
      active = false;
    };
  }, [id, attempt]);
  const t = (cn: string, en: string) => (zh ? cn : en);
  const calls = report?.calls;
  const busy = !failed && !report;
  return (
    <div className="relay-report">
      <div className="relay-report-head" role="status">
        <strong>{profile ? t("本月用量", "This Month") : t("本月用量 · 含已移除的 App", "This Month · Including Removed Apps")}</strong>
        {report && <small>{report.month} UTC</small>}
        <button
          type="button"
          className="door-copy"
          aria-busy={busy}
          disabled={busy}
          onClick={() => setAttempt((n) => n + 1)}
        >
          {busy
            ? t("读取中…", "Loading…")
            : failed
              ? t("重试", "Retry")
              : t("刷新", "Refresh")}
        </button>
      </div>
      {failed && (
        <p role="alert">{t("无法读取用量。", "Usage unavailable.")}</p>
      )}
      {report &&
        (report.rows.length ? (
          <ul className="relay-counts">
            {report.rows.map((row) => (
              <li key={JSON.stringify([row.appId, row.engine])}>
                <span>
                  {!profile &&
                    (row.appId === "core"
                      ? "Vaenyx"
                      : row.appId === "door"
                        ? t("旧共享连接", "Previous Shared Key")
                        : row.appName === "Removed app"
                          ? t("已移除的 App", "Removed App")
                          : row.appName) + " · "}
                  {provider(row.engine)}
                </span>
                <span>
                  {row.calls.toLocaleString()}
                  {t(" 次", row.calls === 1 ? " call" : " calls")}
                </span>
                {row.inputTokens !== null && row.outputTokens !== null && (
                  <small>
                    {(row.inputTokens + row.outputTokens).toLocaleString()}{" "}
                    tokens
                  </small>
                )}
              </li>
            ))}
          </ul>
        ) : (
          <p>{t("本月暂无调用。", "No calls this month.")}</p>
        ))}
      {calls && (
        <>
          <strong className="relay-recent-heading">
            {t("最近调用", "Recent Calls")}
          </strong>
          {!calls.length && <p>{t("暂无近期记录。", "No recent calls.")}</p>}
          <ul className="relay-recent">
            {calls.map((call, index) => (
              <li key={call.createdAt + "-" + index}>
                <time>{callTime(call.createdAt, zh)}</time>
                <span>{call.task}</span>
                <span>{provider(call.engine)}</span>
                <span>{(call.ms / 1000).toFixed(1)}s</span>
                {call.ok ? (
                  <span className="relay-ok">✓ {t("成功", "OK")}</span>
                ) : (
                  <span>
                    {t("失败", "Failed")} ·{" "}
                    <span>
                      {call.failure || t("未提供原因", "No reason reported")}
                    </span>
                  </span>
                )}
              </li>
            ))}
          </ul>
        </>
      )}
      {profile?.personalEngine && (
        <PersonalProviderApprovals profileId={profile.id} zh={zh} />
      )}
    </div>
  );
}
