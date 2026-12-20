import { HouseholdResult } from "./household-result";
import { householdKind, readHouseholdInput } from "./household-data";
import "./household.css";
import { DinnerResult } from "./dinner-result";
import { isDinnerView } from "./dinner-planner-data";
import "./dinner-planner.css";
import {
  MAX_FIELDS,
  parseRoutineView,
  safeText,
  type ResultLanguage,
  type ValueRecord,
} from "./routine-result-format";
import { legalFootnote } from "./i18n";
import { DeclaredRoutineField } from "./routine-result-fields";
import { FamilyValue } from "./family-value";

export {
  formatRoutineValue,
  parseRoutineView,
  spokenResultText,
} from "./routine-result-format";

function ResultActions({
  language,
  onCorrectAndRerun,
  onRerun,
}: {
  language: ResultLanguage;
  onCorrectAndRerun?: () => void;
  onRerun?: () => void;
}) {
  if (!onCorrectAndRerun && !onRerun) return null;
  return (
    <div className="routine-result-actions">
      {onCorrectAndRerun ? (
        <button
          className="text-button"
          onClick={onCorrectAndRerun}
          type="button"
        >
          {language === "zh" ? "纠正并重跑" : "Correct & Rerun"}
        </button>
      ) : null}
      {onRerun ? (
        <button className="text-button" onClick={onRerun} type="button">
          {language === "zh" ? "再做一次" : "Rerun"}
        </button>
      ) : null}
    </div>
  );
}

export function RoutineResultView({
  output,
  view,
  input,
  language = "en",
  onCorrectAndRerun,
  onRerun,
  outputValid,
}: {
  output: unknown;
  input?: unknown;
  outputValid?: boolean;
  view?: unknown;
  language?: ResultLanguage;
  onCorrectAndRerun?: () => void;
  onRerun?: () => void;
}) {
  const household = householdKind(view);
  if (household)
    return (
      <div className="household-board">
        <HouseholdResult
          kind={household}
          language={language}
          output={outputValid === false ? null : output}
          input={readHouseholdInput(input)}
        />
        <ResultActions
          language={language}
          onCorrectAndRerun={onCorrectAndRerun}
          onRerun={onRerun}
        />
      </div>
    );
  if (isDinnerView(view))
    return (
      <div className="dinner-planner">
        <DinnerResult
          output={outputValid === false ? null : output}
          language={language}
        />
        <ResultActions
          language={language}
          onCorrectAndRerun={onCorrectAndRerun}
          onRerun={onRerun}
        />
      </div>
    );
  const noResult = language === "zh" ? "没有结果。" : "No result.";
  if (output === null || output === undefined) {
    return <p className="settings-card-copy">{noResult}</p>;
  }
  if (Array.isArray(output)) {
    return (
      <FamilyValue
        label={language === "zh" ? "结果" : "Results"}
        value={output}
        language={language}
      />
    );
  }
  if (typeof output !== "object") {
    return <p>{safeText(output)}</p>;
  }
  const record = output as ValueRecord;
  const declared = parseRoutineView(view);
  const actions = (
    <ResultActions
      language={language}
      onCorrectAndRerun={onCorrectAndRerun}
      onRerun={onRerun}
    />
  );

  if (declared) {
    const fields = declared.fields.filter((field) => {
      if (field.showWhenMissing) return true;
      const value = record[field.key];
      if (value === null || value === undefined || value === "") return false;
      return !(
        (field.as === "table" || field.as === "bullets") &&
        Array.isArray(value) &&
        value.length === 0
      );
    });
    if (fields.length === 0) {
      return <p className="settings-card-copy">{noResult}</p>;
    }
    return (
      <div className="routine-result">
        {fields.map((field) => (
          <DeclaredRoutineField
            field={field}
            key={field.key}
            language={language}
            record={record}
          />
        ))}
        {declared.footnote ? (
          // Fixed copy from the legal pack, by key — never the model's words.
          // Older results that carried a model-written line show this too.
          <p className="routine-result-footnote">
            {legalFootnote(language, declared.footnote)}
          </p>
        ) : null}
        {actions}
      </div>
    );
  }

  const entries = Object.entries(record).slice(0, MAX_FIELDS);
  if (entries.length === 0) {
    return <p className="settings-card-copy">{noResult}</p>;
  }
  const single = entries.length === 1 ? entries[0] : null;
  if (single && /^(?:result|text|translation|translated|translated_?text|answer|output)$/i.test(single[0])
      && typeof single[1] === "string" && single[1].trim()) {
    return (
      <div className="routine-result">
        <p className="family-answer">{single[1]}</p>
        {actions}
      </div>
    );
  }
  const titleEntry = entries.find(
    ([key, value]) =>
      typeof value === "string" && /title|name|summary|heading/i.test(key),
  );
  return (
    <div className="routine-result">
      {titleEntry ? (
        <strong className="routine-result-title">
          {safeText(titleEntry[1])}
        </strong>
      ) : null}
      {entries
        .filter(([key]) => key !== titleEntry?.[0])
        .map(([key, value]) => (
          <div className="routine-result-field" key={key}>
            <FamilyValue label={key} value={value} language={language} />
          </div>
        ))}
      {Object.keys(record).length > MAX_FIELDS && (
        <p>
          {language === "zh"
            ? "还有更多内容未展示。"
            : "More fields are not shown."}
        </p>
      )}
      {actions}
    </div>
  );
}
