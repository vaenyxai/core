import { useState, useEffect, useRef } from "react";
import { Icon } from "./forge-preview";
import type { useForge } from "./use-forge";
import "./forge-live.css";
type State = ReturnType<typeof useForge>;

function Progress({ s }: { s: State }) {
  const { job, t, data, act, working } = s;
  const approval = data?.approval;
  const project = (id: string) => data?.projects.find((p) => p.id === id);
  const locked = s.writing || s.rechecking || s.unknown || s.state !== "ready";
  return (
    <>
      {approval && (
        <section className="forge-review" aria-label={t("Approval", "审批")}>
          <strong role="alert">
            {t("Approval Required", "待审批")} · {project(approval.pid)?.name}
          </strong>
          <small>
            {project(approval.pid)?.threads.find((r) => r.id === approval.tid)
              ?.title || t("New Chat", "新对话")}
          </small>
          {approval.desktopOnly && !approval.token ? (
            <p>
              {t(
                "Confirm this on the project computer.",
                "请回项目所在电脑确认本次操作。",
              )}
            </p>
          ) : (
            <>
              <b>{approval.title}</b>
              <pre>{approval.detail}</pre>
              {approval.files.map((file, i) => (
                <code key={i}>{file}</code>
              ))}
              <div className="fg-buttons" key={approval.token}>
                {[false, true].map((allow) => (
                  <button
                    key={String(allow)}
                    disabled={locked || !approval.token}
                    className={allow ? "forge-solid" : "fg-red"}
                    onClick={() =>
                      void act({
                        op: "approve",
                        pid: approval.pid,
                        tid: approval.tid,
                        token: approval.token,
                        allow,
                      })
                    }
                  >
                    {allow
                      ? t("Approve Once", "仅批准这次")
                      : t("Decline", "拒绝")}
                  </button>
                ))}
              </div>
            </>
          )}
        </section>
      )}
      {job && (
        <section className="fg-progress">
          <div className="fg-buttons">
            <strong>
              {job.failed
                ? t("Failed", "失败")
                : working
                  ? t("Running", "进行中")
                  : t("Completed", "已完成")}
            </strong>
            <small>{Math.round(job.seconds)} s</small>
            {working && (
              <button
                className="fg-red"
                disabled={locked}
                onClick={() => void act({ op: "stop", job: job.id })}
              >
                {t("Stop", "停止")}
              </button>
            )}
          </div>
          <button
            className="fg-link"
            disabled={!project(job.pid) || s.writing}
            onClick={() => s.choose({ pid: job.pid, tid: job.tid })}
          >
            {project(job.pid)?.name} · {t("View Task", "查看任务")} →
          </button>
          <p>{job.step}</p>
          {job.plan?.map((item, i) => (
            <div className="fg-step" key={i}>
              <small>
                {
                  {
                    active: t("Running", "执行中"),
                    done: t("Done", "完成"),
                    failed: t("Failed", "失败"),
                    waiting: t("Waiting", "等待"),
                    skipped: t("Skipped", "略过"),
                  }[item.state]
                }
              </small>{" "}
              {item.title}
            </div>
          ))}
          {job.question && <p className="fg-question">{job.question}</p>}
        </section>
      )}
    </>
  );
}

function History({ s }: { s: State }) {
  const { page, t, read, pageError, loading } = s;
  const area = useRef<HTMLDivElement>(null);
  const end = page?.items.at(-1)?.id;
  useEffect(() => {
    if (end && area.current) area.current.scrollTop = area.current.scrollHeight;
  }, [end, s.target.tid]);
  return (
    <div ref={area} className="forge-timeline">
      {pageError ? (
        <div role="alert">
          {pageError}
          <button onClick={() => void read()}>{t("Retry", "重试")}</button>
        </div>
      ) : null}
      {loading && <small role="status">{t("Loading…", "加载中…")}</small>}
      {page?.older && page.items[0] && (
        <button
          className="forge-outline"
          disabled={loading}
          onClick={() => void read(page.items[0]?.id)}
        >
          {t("Earlier Messages", "更早的消息")}
        </button>
      )}
      {!s.target.tid && (
        <div className="fg-empty">
          <Icon name="forge" />
          <h2>
            {s.project
              ? t("New Chat", "新对话")
              : t("Choose a trusted project", "选择受信任项目")}
          </h2>
          <p>
            {s.project
              ? t(
                  "Ask a question or choose Code to work on this project.",
                  "可以提问，或选择编程来修改当前项目。",
                )
              : t(
                  "Projects and conversations stay on the selected computer.",
                  "项目和对话保留在当前电脑上。",
                )}
          </p>
        </div>
      )}
      {page?.items.map((item) => (
        <article key={item.id}>
          <div className="forge-bubble">{item.request}</div>
          <div className="forge-name">
            <Icon name="forge" />
            Forge
          </div>
          <div className="fg-answer">{item.answer}</div>
          <small>
            {item.failed
              ? t("Failed", "失败")
              : item.verified
                ? t("Verified", "已验证")
                : t("Not verified", "未验证")}{" "}
            · {Math.round(item.elapsed)} s ·{" "}
            {new Date(item.completedAt).toLocaleString()}
          </small>
          {item.changes.map(({ file, diff }, i) => (
            <details key={i}>
              <summary>{file}</summary>
              <pre>{diff}</pre>
            </details>
          ))}
        </article>
      ))}
    </div>
  );
}

export function LiveForge({ s, notes }: { s: State; notes: () => void }) {
  const { data, draft, t, act, writing, project, thread, working, inJob, job } =
    s;
  const [nav, show] = useState(false);
  const review = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (data?.approval) {
      show(false);
      if (review.current) review.current.scrollTop = 0;
    }
  }, [data?.approval?.token]);
  const [mode, change] = useState<"ask" | "code">("ask");
  const locked = writing || s.rechecking || s.unknown || s.state !== "ready";
  const unavailable =
    locked ||
    !project ||
    !!data?.approval ||
    !!thread?.archived ||
    !!(s.target.tid && !thread && !inJob) ||
    (working ? !inJob : !!data?.busy);
  function select(pid: string, tid: string) {
    s.choose({ pid, tid });
    change("ask");
    show(false);
  }
  function submit() {
    if (unavailable || !draft.trim()) return;
    if (inJob && job) void act({ op: "steer", job: job.id, text: draft });
    else
      void act({
        op: "start",
        pid: s.target.pid,
        tid: s.target.tid,
        text: draft,
        mode,
        requestId: crypto.randomUUID(),
      });
  }
  return (
    <section
      className="fg-live"
      data-nav={nav || (!project && !data?.approval && !working)}
    >
      <aside className="fg-side">
        <div className="fg-buttons">
          <strong>{t("Projects", "项目")}</strong>
          <button className="fg-compact" disabled={writing} onClick={s.reload}>
            {t("Refresh", "刷新")}
          </button>
          {(project || data?.approval || working) && (
            <button className="fg-compact" onClick={() => show(false)}>
              {t("Back", "返回")}
            </button>
          )}
        </div>
        {s.connection && (
          <p className="fg-compact" role="status">
            {s.connection}
          </p>
        )}
        {!data?.projects.length && (
          <p>
            {t(
              "No trusted projects yet. Trust a project on this computer first.",
              "还没有受信任项目。请先在电脑上设置信任。",
            )}
          </p>
        )}
        {data?.projects.map((p) => (
          <section className="fg-group" key={p.id}>
            <strong>{p.name}</strong>
            <button
              className="fg-new"
              disabled={writing}
              aria-pressed={p.id === project?.id && !s.target.tid}
              onClick={() => select(p.id, "")}
            >
              <Icon name="add" />
              {t("New Chat", "新对话")}
            </button>
            {p.threads.map((row) => (
              <button
                key={row.id}
                disabled={writing}
                aria-pressed={project?.id === p.id && s.target.tid === row.id}
                onClick={() => select(p.id, row.id)}
              >
                {row.title || t("Untitled", "未命名")}
                {row.archived && <small>{t("Archived", "已归档")}</small>}
              </button>
            ))}
          </section>
        ))}
        <button
          className="forge-outline"
          disabled={writing || !!data?.approval}
          onClick={notes}
        >
          {t("Planning Notes", "规划草稿")}
        </button>
      </aside>
      <main className="fg-main">
        <div className="fg-heading">
          <button
            aria-label={t("Projects", "项目")}
            className="fg-compact"
            onClick={() => show(true)}
          >
            <Icon name="folder" />
          </button>
          <strong>
            {project?.name || t("Forge Workspace", "Forge 工作区")}
          </strong>
          {project && <span>{thread?.title || t("New Chat", "新对话")}</span>}
          <button onClick={s.reload} disabled={writing}>
            {t("Refresh", "刷新")}
          </button>
        </div>
        <History s={s} />
        <div className="fg-controls" ref={review}>
          <Progress s={s} />
          {(s.notice || s.connection || writing) && (
            <div className="fg-message" role="status">
              {writing ? t("Submitting…", "提交中…") : s.connection || s.notice}
              {s.unknown && s.state === "ready" && (
                <button onClick={s.reviewed}>
                  {t("I Checked Progress", "我已核对进度")}
                </button>
              )}
            </div>
          )}
          {project && !data?.approval && (
            <div className="forge-composer">
              <textarea
                aria-label={t("Message Forge", "发送给 Forge")}
                placeholder={
                  thread?.archived
                    ? t("Archived chat", "已归档对话")
                    : inJob
                      ? t("Add guidance to this task…", "补充当前任务的要求…")
                      : t("Message Forge…", "给 Forge 发消息…")
                }
                value={draft}
                disabled={writing || thread?.archived}
                maxLength={20000}
                onChange={(e) => s.edit(e.target.value)}
              />
              <div className="fg-buttons">
                {!inJob &&
                  (["ask", "code"] as const).map((m) => (
                    <button
                      disabled={unavailable}
                      key={m}
                      aria-pressed={mode === m}
                      onClick={() => change(m)}
                    >
                      {m === "code" ? t("Code", "编程") : t("Ask", "提问")}
                    </button>
                  ))}
                <button
                  className="forge-solid"
                  onClick={submit}
                  disabled={unavailable || !draft.trim()}
                >
                  {inJob ? t("Guide Task", "补充指令") : t("Send", "发送")}
                  <Icon name="send" />
                </button>
              </div>
            </div>
          )}
        </div>
      </main>
    </section>
  );
}
