import type { DatabaseHandle } from "../../db/database.js";
import { appendAssistantNote } from "./ask-vaenyx.js";
import type { RoutineRunResult } from "./routine-run.js";
import { listGalleryItems, listJournalEntries } from "./routine-storage.js";

// Keep a plain transcript for speech, follow-up questions and tools with no
// gallery. The structured result keeps its original view in the gallery.
function readable(value: unknown, depth = 0): string {
  if (value == null) return "—";
  if (typeof value !== "object") return String(value);
  if (depth >= 6) return JSON.stringify(value);
  if (Array.isArray(value))
    return value.map((v) => "• " + readable(v, depth + 1)).join("\n");
  return Object.entries(value)
    .map(([key, v]) => key + " · " + readable(v, depth + 1))
    .join("\n");
}
export function recordInlineResult(
  db: DatabaseHandle,
  chat: string,
  owner: string,
  content: string,
  result: RoutineRunResult,
  zh: boolean,
) {
  const warning = result.outputValid
    ? ""
    : zh
      ? "结果可能不完整，请核对。\n"
      : "This result may be incomplete. Please check it.\n";
  const output =
    readable(result.output).trim() ||
    (zh ? "没有返回内容。" : "No result was returned.");
  db.sqlite.exec("BEGIN IMMEDIATE");
  try {
    appendAssistantNote(db, chat, owner, content, "owner");
    const message = appendAssistantNote(db, chat, owner, warning + output);
    if (result.webSearchUsed)
      db.sqlite
        .prepare("UPDATE ask_vaenyx_messages SET web_search_used=1 WHERE id=?")
        .run(message.id);
    if (result.galleryItem)
      db.sqlite
        .prepare(
          "INSERT INTO inline_results(message_id,result_id) VALUES (?,?)",
        )
        .run(message.id, result.galleryItem.id);
    db.sqlite.exec("COMMIT");
  } catch (error) {
    db.sqlite.exec("ROLLBACK");
    throw error;
  }
}

export function inlineResults(db: DatabaseHandle, chat: string) {
  const rows = db.sqlite
    .prepare(
      `SELECT i.message_id, i.result_id, g.routine_id
    FROM ask_vaenyx_messages m JOIN inline_results i ON m.id=i.message_id
    JOIN routine_gallery g ON g.id=i.result_id AND g.chat_id=m.conversation_id
    WHERE m.conversation_id=?`,
    )
    .all(chat) as {
    message_id: string;
    result_id: string;
    routine_id: string;
  }[];
  if (!rows.length) return { journal: [], gallery: [], inputFields: [] };
  const ids = [...new Set(rows.map((r) => r.routine_id))];
  const results = new Set(rows.map((r) => r.result_id));
  const gallery = ids
    .flatMap((id) => listGalleryItems(db, id, chat))
    .filter((g) => results.has(g.id));
  const entries = new Set(gallery.map((g) => g.journalEntryId));
  return {
    inline: Object.fromEntries(rows.map((r) => [r.message_id, r.result_id])),
    gallery,
    inputFields: [],
    journal: ids
      .flatMap((id) => listJournalEntries(db, id, chat))
      .filter((j) => entries.has(j.id)),
  };
}
