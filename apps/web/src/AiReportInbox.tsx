import { useState } from "react";
import { fetchAiReports, type AiReportReceipt } from "./api.js";
import { useI18n } from "./i18n.js";

export function AiReportInbox() {
  const { lang } = useI18n();
  const [reports, setReports] = useState<AiReportReceipt[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [more, setMore] = useState(false);
  const title = lang === "zh" ? "AI 举报收件箱" : "AI Report Inbox";

  async function load(before?: string) {
    setBusy(true);
    try {
      const next = (await fetchAiReports(before)).reports;
      setReports((previous) => before ? [...(previous ?? []), ...next] : next);
      setMore(next.length === 100);
    } catch {
      // The shared API handler reports the failure to the operator.
    } finally {
      setBusy(false);
    }
  }

  const last = reports?.at(-1);
  return (
    <section aria-label={title}>
      <h3>{title}</h3>
      <button className="secondary-button" disabled={busy} onClick={() => void load()} type="button">
        {lang === "zh" ? "刷新收件箱" : "Refresh Inbox"}
      </button>
      {reports?.length === 0 ? <p>{lang === "zh" ? "暂无举报。" : "No reports."}</p> : null}
      {reports?.map((report) => (
        <article key={report.id}>
          <p><strong>{report.category}</strong> · {report.receivedAt} UTC · {report.language}</p>
          <p style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{report.detail}</p>
          <small>{report.id} · {report.noticeVersion}</small>
        </article>
      ))}
      {more && last ? (
        <button className="secondary-button" disabled={busy} type="button"
          onClick={() => void load(`${last.receivedAt}/${last.id}`)}>
          {lang === "zh" ? "查看更早举报" : "Load Older Reports"}
        </button>
      ) : null}
    </section>
  );
}
