import type { DatabaseHandle } from "../../db/database.js";
import type { EnginePair } from "../models/engine-slots.js";
import { jobPair } from "../models/registry.js";

// The schedule ID, not its title or display order, is the security boundary.
export function scheduleSlots(database: DatabaseHandle): string[] {
  const rows = database.sqlite.prepare(
    "SELECT id FROM tasks WHERE agent='Vaenyx' AND source='owner' AND harness='codex-harness' AND mode_id IS NULL AND schedule_cadence IS NOT NULL",
  ).all() as { id: string }[];
  return rows.map(row => "schedule-" + row.id);
}

function key(slot: string) {
  return "assignment." + slot;
}

export function freezeSchedules(database: DatabaseHandle, slot?: string) {
  const pair = jobPair("scheduled");
  if (!pair) return;
  const insert = database.sqlite.prepare("INSERT OR IGNORE INTO instance_settings(key,value) VALUES (?,?)");
  for (const id of scheduleSlots(database)) {
    if (!slot || id === slot) insert.run(key(id), JSON.stringify(pair));
  }
}

export function scheduledPair(database: DatabaseHandle, slot: string): EnginePair | undefined {
  const row = database.sqlite.prepare("SELECT value FROM instance_settings WHERE key=?")
    .get(key(slot)) as { value: string } | undefined;
  return row ? JSON.parse(row.value) as EnginePair : jobPair("scheduled");
}

export function saveSchedulePair(database: DatabaseHandle, slot: string, pair: EnginePair) {
  database.sqlite.prepare("INSERT INTO instance_settings(key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value")
    .run(key(slot), JSON.stringify(pair));
}
