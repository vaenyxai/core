import { openAiReport } from "./ai-report.mjs";

export function ReportReplyMenu({ language }: { language: "en" | "zh" }) {
  const chinese = language === "zh";

  return (
    <details
      className="report-reply-menu"
      name="report-reply"
      onKeyDown={(event) => {
        const menu = event.currentTarget;
        if (event.key !== "Escape" || !menu.open) return;
        event.stopPropagation();
        menu.open = false;
        menu.querySelector("summary")?.focus();
      }}
    >
      <summary aria-label={chinese ? "回复选项" : "Reply Options"}>⋯</summary>
      <button
        type="button"
        onClick={(event) => {
          const menu = event.currentTarget.closest("details");
          if (menu) menu.open = false;
          menu?.querySelector("summary")?.focus();
          openAiReport(language);
        }}
      >
        {chinese ? "举报回复" : "Report Reply"}
      </button>
    </details>
  );
}
