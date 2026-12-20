import { useEffect, useState } from "react";
import {
  getSpaces,
  reminders,
  fetchChatRoutineData,
  type ReminderSettings,
  type RoutineSpace,
} from "./api.js";
import { RoutineResultView } from "./routine-result-view.js";

export function localMinute(value: string) {
  const time = new Date(value);
  return new Date(time.getTime() - time.getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 16);
}

export function ReminderOptions({ zh }: { zh: boolean }) {
  const [prefs, setPrefs] = useState<ReminderSettings | null>(null);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const t = (en: string, cn: string) => (zh ? cn : en);
  useEffect(() => {
    let live = true;
    reminders()
      .then((p) => {
        if (live) setPrefs(p);
      })
      .catch(() => {
        if (live) setStatus("error");
      });
    return () => {
      live = false;
    };
  }, []);
  return (
    <details className="scheduled-card">
      <summary>
        {t("Goal Reminders", "目标提醒")} ·{" "}
        {prefs?.level === "paused"
          ? t("Paused", "已暂停")
          : prefs?.level === "daily"
            ? t("Daily Summary", "每日汇总")
            : t("As Scheduled", "按设定时间")}
      </summary>
      <p>
        {t(
          "Uses scheduled notifications. Quiet hours and the 9 am daily review follow the computer clock. Set equal times to skip quiet hours.",
          "使用定时任务通知。安静时段和每天早上 9 点的汇总按主机时间计算。起止时间相同表示不设安静时段。",
        )}
      </p>
      {prefs && (
        <form
          className="scheduled-card goal-edit"
          onSubmit={async (e) => {
            e.preventDefault();
            setBusy(true);
            try {
              setPrefs(await reminders(prefs));
              setStatus("saved");
            } catch {
              setStatus("error");
            } finally {
              setBusy(false);
            }
          }}
          onChange={() => setStatus("")}
        >
          <label>
            {t("Frequency", "提醒频率")}
            <select
              disabled={busy}
              value={prefs.level}
              onChange={(e) =>
                setPrefs({
                  ...prefs,
                  level: e.target.value as ReminderSettings["level"],
                })
              }
            >
              <option value="due">{t("Only Times I Set", "仅指定时间")}</option>
              <option value="daily">
                {t("Also Summarize Due Goals Daily", "另加每天到期目标汇总")}
              </option>
              <option value="paused">
                {t("Pause All Goal Reminders", "暂停全部目标提醒")}
              </option>
            </select>
          </label>
          {(["quietStart", "quietEnd"] as const).map((k) => (
            <label key={k}>
              {k === "quietStart"
                ? t("Quiet From", "免打扰开始")
                : t("Quiet Until", "免打扰结束")}
              <input
                type="time"
                required
                disabled={busy}
                value={prefs[k]}
                onChange={(e) => setPrefs({ ...prefs, [k]: e.target.value })}
              />
            </label>
          ))}
          <button type="submit" className="text-button" disabled={busy}>
            {busy ? t("Saving…", "保存中…") : t("Save Preferences", "保存设置")}
          </button>
        </form>
      )}
      <span role="status">
        {status === "error"
          ? t(
              "Could not confirm settings. Reopen to check.",
              "未能确认设置，请重新打开检查。",
            )
          : status
            ? t("Saved", "已保存")
            : ""}
      </span>
    </details>
  );
}

export function RoutineSpaces({
  zh,
  onOpen,
}: {
  zh: boolean;
  onOpen: (chatId: string, threadId: string) => void;
}) {
  const [items, setItems] = useState<RoutineSpace[] | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [preview, setPreview] = useState<RoutineSpace["layout"] | null>(null);
  const [data, setData] = useState<Awaited<
    ReturnType<typeof fetchChatRoutineData>
  > | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const [version, setVersion] = useState(0);
  const t = (en: string, cn: string) => (zh ? cn : en);
  const current = items?.find((i) => i.threadId === selected);
  const layout = preview ?? current?.layout;
  useEffect(() => {
    let live = true;
    setError(false);
    getSpaces()
      .then((list) => {
        if (live) setItems(list);
      })
      .catch(() => {
        if (live) setError(true);
      });
    return () => {
      live = false;
    };
  }, [version]);
  useEffect(() => {
    let live = true;
    setData(null);
    setPreview(null);
    if (current)
      fetchChatRoutineData(current.chatId)
        .then((d) => {
          if (live) setData(d);
        })
        .catch(() => {
          if (live) setError(true);
        });
    return () => {
      live = false;
    };
  }, [current?.chatId, version]);
  async function apply(dismiss = false) {
    if (!current || !layout || busy) return;
    setBusy(true);
    setError(false);
    try {
      setItems(
        await getSpaces({
          threadId: current.threadId,
          layout: dismiss ? current.layout : layout,
          dismiss,
        }),
      );
      setPreview(null);
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  }
  const names = {
    latest: t("Latest", "最新结果"),
    gallery: t("Gallery", "成果集"),
    journal: t("Journal", "输入记录"),
  };
  return (
    <section className="scheduled-list">
      {error && (
        <p role="alert">
          {t("Cannot confirm this page.", "无法确认页面状态。")}{" "}
          <button
            className="text-button"
            onClick={() => setVersion((n) => n + 1)}
          >
            {t("Reload", "重新加载")}
          </button>
        </p>
      )}
      {!items && !error && <p>{t("Loading…", "加载中…")}</p>}
      {items?.length === 0 && (
        <p>
          {t(
            "Open a tool from Home and run it to see its results here.",
            "从首页打开一个工具，用过后就能在这里看到结果。",
          )}
        </p>
      )}
      {!current &&
        items?.map((i) => (
          <button
            key={i.threadId}
            className="scheduled-card"
            onClick={() => {
              setError(false);
              setData(null);
              setSelected(i.threadId);
            }}
          >
            <strong>{i.title}</strong>
            <span>
              {names[i.layout]} · {i.results} {t("results", "项结果")}
            </span>
            {i.suggestion && (
              <span className="schedule-pill">
                {t("Suggestion available", "有整理建议")}
              </span>
            )}
          </button>
        ))}
      {current && (
        <>
          <div className="scheduled-actions">
            <button
              disabled={busy}
              className="text-button"
              onClick={() => {
                setSelected(null);
                setError(false);
              }}
            >
              {t("All Spaces", "全部页面")}
            </button>
            <button
              className="text-button"
              onClick={() => onOpen(current.chatId, current.threadId)}
            >
              {t("Open Routine", "打开 Routine")}
            </button>
          </div>
          <h3>{current.title}</h3>
          {current.suggestion && (
            <div className="scheduled-card">
              {current.suggestion === "review"
                ? t(
                    "Several results failed validation. Check the original inputs before rerunning.",
                    "有多项结果未通过校验，建议重跑前核对输入。",
                  )
                : t(
                    "Compare saved results side by side in the gallery.",
                    "已有多次结果，建议用成果集对比。",
                  )}
              <div className="scheduled-actions">
                <button
                  className="text-button"
                  disabled={busy}
                  onClick={() =>
                    setPreview(
                      current.suggestion === "review" ? "journal" : "gallery",
                    )
                  }
                >
                  {t("Preview", "预览")}
                </button>
                <button
                  className="text-button"
                  disabled={busy}
                  onClick={() => void apply(true)}
                >
                  {t("Dismiss", "忽略")}
                </button>
              </div>
            </div>
          )}
          <div className="activity-filters">
            {(Object.keys(names) as Array<keyof typeof names>).map((k) => (
              <button
                type="button"
                disabled={busy}
                aria-pressed={layout === k}
                key={k}
                onClick={() => setPreview(k)}
              >
                {names[k]}
              </button>
            ))}
          </div>
          {preview && preview !== current.layout && (
            <div className="scheduled-actions">
              <button
                disabled={busy}
                className="text-button"
                onClick={() => void apply()}
              >
                {t("Use This Layout", "保存这个版式")}
              </button>
              <button
                disabled={busy}
                className="text-button"
                onClick={() => setPreview(null)}
              >
                {t("Cancel", "取消")}
              </button>
            </div>
          )}
          {!data && !error && <p>{t("Loading…", "加载中…")}</p>}
          {data && (
            <div
              className={layout === "gallery" ? "space-grid" : "scheduled-list"}
            >
              {layout === "journal"
                ? data.journal.map((j) => (
                    <article className="scheduled-card" key={j.id}>
                      <time>{new Date(j.createdAt).toLocaleString()}</time>
                      <RoutineResultView
                        output={j.content}
                        language={zh ? "zh" : "en"}
                      />
                    </article>
                  ))
                : [...data.gallery]
                    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
                    .slice(0, layout === "latest" ? 1 : undefined)
                    .map((g) => (
                      <article className="scheduled-card" key={g.id}>
                        <time>{new Date(g.createdAt).toLocaleString()}</time>
                        {!g.outputValid && (
                          <p role="status">
                            {t("Check this result", "此项需要核对")}
                          </p>
                        )}
                        <RoutineResultView
                          output={g.output}
                          view={g.viewSnapshot}
                          outputValid={g.outputValid}
                          language={zh ? "zh" : "en"}
                        />
                      </article>
                    ))}
              {!(layout === "journal" ? data.journal : data.gallery).length && (
                <p>{t("No entries yet.", "还没有记录。")}</p>
              )}
            </div>
          )}
        </>
      )}
    </section>
  );
}
