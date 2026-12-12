import { useEffect, useState } from "react";
import { actionRequest } from "./api.js";

type Choice = { id: string; kind: "read" | "write"; label: string };
type Profile = {
  name: string;
  profileId: string;
  revision: string;
  expiresAt: number;
  actions: Choice[];
};
type Entry = {
  id: string;
  name: string;
  label: string;
  input: string;
  kind: Choice["kind"];
  status: string;
  result?: string;
  expiresAt: number;
};
type Snapshot = { apps: Profile[]; requests: Entry[] };
type Proposal = {
  app: Profile;
  action: Choice;
  input: string;
  requestId: string;
};

export function AppActions({ zh }: { zh: boolean }) {
  const t = (en: string, cn: string) => (zh ? cn : en);
  const [data, setData] = useState<Snapshot | null>(null);
  const [proposal, setProposal] = useState<Proposal | null>(null);
  const [review, setReview] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const [unknown, setUnknown] = useState(false);
  const pending = data?.requests.some(
    (r) => r.status === "pending" || r.status === "claimed",
  );
  useEffect(() => {
    if (busy || proposal) return;
    let active = true;
    let timer: number | undefined;
    const refresh = async () => {
      try {
        const snapshot = await actionRequest<Snapshot>();
        if (active) {
          setData(snapshot);
          setError(false);
        }
      } catch {
        if (active) setError(true);
      }
      if (active)
        timer = window.setTimeout(() => void refresh(), pending ? 3500 : 20000);
    };
    void refresh();
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [busy, pending, proposal]);
  async function submit(id?: string) {
    if (busy || (!id && (!proposal || !review))) return;
    setBusy(true);
    setUnknown(false);
    try {
      if (id) await actionRequest("cancel", { id });
      else if (proposal) {
        const { app, action, input, requestId } = proposal;
        await actionRequest("approve", {
          profileId: app.profileId,
          revision: app.revision,
          actionId: action.id,
          kind: action.kind,
          input,
          requestId,
          approved: true,
        });
      }
    } catch {
      setUnknown(true);
    } finally {
      setBusy(false);
      setReview(false);
      setProposal(null);
    }
  }
  const kind = (k: Choice["kind"]) =>
    k === "write"
      ? t("Write · May Change Data", "写入 · 可能更改数据")
      : t("Read", "读取");
  const labels: Record<string, string> = {
    pending: "等待应用领取",
    claimed: "已领取",
    failed: "失败",
    completed: "已完成",
    expired: "已过期",
    cancelled: "已取消",
    unknown: "结果未知，请在应用内核对，勿重复执行",
  };
  return (
    <section className="scheduled-list">
      <p>
        {t(
          "Only send plain text to an app you trust. The app declares what it does. Do not include secrets or links.",
          "仅向信任的应用发送纯文字。操作类型由应用声明，请勿填写密钥或链接。",
        )}
      </p>
      {error && (
        <p role="alert">
          {t(
            "Open User Mode on the host computer and check your connection.",
            "请在主机上打开用户模式并检查连接。",
          )}
        </p>
      )}
      {unknown && (
        <p role="alert">
          {t(
            "Could not confirm. Check the history and the receiving app before retrying.",
            "未能确认，请先核对历史和接收方应用，避免重复提交。",
          )}
        </p>
      )}
      {!data && !error && <p>{t("Checking…", "正在检查…")}</p>}
      {!proposal && data && !data.apps.length && (
        <p>
          {t(
            "No actions available. Open a connected app that supports actions.",
            "暂时没有可用操作。请打开已连接且支持这项功能的应用。",
          )}
        </p>
      )}
      {!proposal &&
        !error &&
        data?.apps.map((app) => (
          <article className="scheduled-card" key={app.profileId}>
            <strong>{app.name}</strong>
            <small>{app.profileId}</small>
            <div className="scheduled-actions">
              {app.actions.map((action) => (
                <button
                  type="button"
                  disabled={busy}
                  className="text-button"
                  key={action.id}
                  onClick={() => {
                    setUnknown(false);
                    setProposal({
                      app,
                      action,
                      input: "",
                      requestId: crypto.randomUUID(),
                    });
                  }}
                >
                  {action.label} · {kind(action.kind)}
                </button>
              ))}
            </div>
          </article>
        ))}
      {proposal && (
        <article className="scheduled-card">
          <strong>
            {proposal.app.name} · {proposal.action.label}
          </strong>
          <small>
            {proposal.app.profileId} · {proposal.action.id}
          </small>
          <p>{kind(proposal.action.kind)}</p>
          {review ? (
            <>
              <strong>
                {t("Send exactly this text?", "确认只发送以下文字？")}
              </strong>
              <p className="action-copy">{proposal.input}</p>
            </>
          ) : (
            <label>
              {t("Text to send", "要发送的内容")}
              <textarea
                className="action-copy"
                maxLength={500}
                rows={4}
                value={proposal.input}
                onChange={(e) =>
                  setProposal({ ...proposal, input: e.target.value })
                }
              />
            </label>
          )}
          <div className="scheduled-actions">
            {review ? (
              <button
                className="text-button"
                disabled={busy}
                type="button"
                onClick={() => void submit()}
              >
                {busy
                  ? t("Sending…", "发送中…")
                  : proposal.action.kind === "write"
                    ? t("Approve One Write", "确认本次写入")
                    : t("Approve One Read", "确认本次读取")}
              </button>
            ) : (
              <button
                type="button"
                className="text-button"
                disabled={!proposal.input.trim()}
                onClick={() => setReview(true)}
              >
                {t("Preview", "预览")}
              </button>
            )}
            <button
              type="button"
              disabled={busy}
              className="text-button"
              onClick={() => {
                if (!review) setProposal(null);
                setReview(false);
              }}
            >
              {review ? t("Go Back", "返回") : t("Cancel", "取消")}
            </button>
          </div>
        </article>
      )}
      {!proposal &&
        data?.requests.map((row) => (
          <article className="scheduled-card" key={row.id}>
            <strong>
              {row.name} · {row.label} · {kind(row.kind)}
            </strong>
            <p role="status">
              {zh
                ? labels[row.status]
                : row.status === "unknown"
                  ? "Outcome unknown. Check the app before retrying."
                  : row.status}
            </p>
            <details>
              <summary>{t("Sent Text", "已发送内容")}</summary>
              <p className="action-copy">{row.input}</p>
            </details>
            {row.result && <p className="action-copy">{row.result}</p>}
            {row.status === "pending" && (
              <button
                className="text-button"
                type="button"
                disabled={busy || error}
                onClick={() => void submit(row.id)}
              >
                {t("Cancel Request", "取消请求")}
              </button>
            )}
          </article>
        ))}
    </section>
  );
}
