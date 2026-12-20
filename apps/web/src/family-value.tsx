import { DeclaredRoutineField } from "./routine-result-fields";
import {
  MAX_FIELDS,
  MAX_LIST_ITEMS,
  MAX_TABLE_COLUMNS,
  safeText,
  type ValueRecord,
  type ResultLanguage,
} from "./routine-result-format";

// Render unknown tool output as text and simple structures only. Never
// interpret markup, actions, units, currencies or instructions in a result.
function isRow(item: unknown): item is ValueRecord {
  return item !== null && typeof item === "object" && !Array.isArray(item);
}

export function FamilyValue({
  label,
  value,
  language,
}: {
  label: string;
  value: unknown;
  language: ResultLanguage;
}) {
  const more = (
    <p>
      {language === "zh"
        ? "仅显示部分内容。"
        : "Only part of this result is shown."}
    </p>
  );
  const text = (item: unknown) =>
    item == null || item === ""
      ? language === "zh"
        ? "未知"
        : "Unknown"
      : safeText(item);
  const heading = (
    <strong className="routine-result-key">{safeText(label)}</strong>
  );
  if (Array.isArray(value)) {
    const rows: unknown[] = value.slice(0, MAX_LIST_ITEMS);
    const rest = value.length > rows.length ? more : null;
    if (
      rows.length &&
      rows.every(isRow) &&
      rows.every((row) =>
        Object.values(row).every(
          (cell) => cell === null || typeof cell !== "object",
        ),
      )
    ) {
      const keys = [...new Set(rows.flatMap((row) => Object.keys(row)))];
      if (keys.length && keys.length <= MAX_TABLE_COLUMNS) {
        return (
          <>
            <DeclaredRoutineField
              field={{
                key: "items",
                as: "table",
                label: safeText(label),
                columns: keys.map((key) => ({ key })),
              }}
              record={{ items: rows }}
              language={language}
            />
            {rest}
          </>
        );
      }
    }
    return (
      <>
        {heading}
        <ul>
          {rows.map((item, index) => (
            <li key={index}>{text(item)}</li>
          ))}
        </ul>
        {rest}
      </>
    );
  }
  if (isRow(value)) {
    const pairs = Object.entries(value);
    return (
      <>
        {heading}
        <dl>
          {pairs.slice(0, MAX_FIELDS).map(([key, v]) => (
            <div key={key}>
              <dt>{safeText(key)}</dt>
              <dd>{text(v)}</dd>
            </div>
          ))}
        </dl>
        {pairs.length > MAX_FIELDS ? more : null}
      </>
    );
  }
  return (
    <p>
      {heading} ·{" "}
      {typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) ? (
        <time dateTime={value}>{value}</time>
      ) : (
        text(value)
      )}
    </p>
  );
}
