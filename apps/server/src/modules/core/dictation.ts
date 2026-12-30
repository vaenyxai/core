import {
  safeVoiceTerm,
  type TermAction,
  type VoiceTerm,
} from "@vaenyx/contracts";
import type { DatabaseHandle } from "../../db/database.js";

export function voiceTerms(db: DatabaseHandle, input: TermAction) {
  const key =
    "dictation:" +
    JSON.stringify([input.ownerId, input.modeId, input.projectId]);
  const row = db.sqlite
    .prepare("SELECT value FROM instance_settings WHERE key=?")
    .get(key) as { value: string } | undefined;
  const saved: VoiceTerm[] = row ? JSON.parse(row.value) : [];
  const words = new Map(saved.map(({ from, to }) => [from, to]));
  if (input.action === "list") return saved;
  for (const p of input.pairs) {
    if (!safeVoiceTerm(p)) continue;
    if (input.action === "remove") {
      if (words.get(p.from) === p.to) words.delete(p.from);
    } else words.set(p.from, p.to);
  }
  const result = Array.from(words, ([from, to]) => ({ from, to }));
  if (!result.length)
    db.sqlite.prepare("DELETE FROM instance_settings WHERE key=?").run(key);
  else
    db.sqlite
      .prepare(
        "INSERT INTO instance_settings (key,value,updated_at) VALUES (?,?,CURRENT_TIMESTAMP) ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=CURRENT_TIMESTAMP",
      )
      .run(key, JSON.stringify(result));
  return result;
}
