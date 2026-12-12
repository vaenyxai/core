import type { DatabaseHandle } from "../../db/database.js";
import { pushLanguage, schedulePresenceAwarePush } from "./push.js";
import { listVaenyxThreads } from "./threads.js";

type Preferences = {
  level: "paused" | "due" | "daily";
  quietStart: string;
  quietEnd: string;
};
type Scope = string | null;
const defaults: Preferences = {
  level: "due",
  quietStart: "22:00",
  quietEnd: "08:00",
};
export function activityPreferences(db: DatabaseHandle, mode: Scope) {
  return (
    (db.sqlite
      .prepare(
        "SELECT level,quiet_start AS quietStart,quiet_end AS quietEnd FROM activity_preferences WHERE mode_id IS ?",
      )
      .get(mode) as Preferences | undefined) ?? defaults
  );
}
export function changePreferences(
  db: DatabaseHandle,
  mode: Scope,
  input: unknown,
) {
  const value = input as Preferences;
  if (
    !value ||
    typeof value.level !== "string" ||
    !["paused", "due", "daily"].includes(value.level) ||
    ![value.quietStart, value.quietEnd].every(
      (s) => typeof s === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(s),
    ) ||
    Object.keys(value).some(
      (k) => !["level", "quietStart", "quietEnd"].includes(k),
    )
  )
    return null;
  db.sqlite
    .prepare(
      `INSERT INTO activity_preferences(mode_id,level,quiet_start,quiet_end)
    VALUES(?,?,?,?) ON CONFLICT DO UPDATE SET level=excluded.level,quiet_start=excluded.quiet_start,quiet_end=excluded.quiet_end`,
    )
    .run(mode, value.level, value.quietStart, value.quietEnd);
  return activityPreferences(db, mode);
}
function clock(date: Date) {
  return [date.getHours(), date.getMinutes()]
    .map((x) => String(x).padStart(2, "0"))
    .join(":");
}
export function quiet(p: Preferences, now: Date) {
  const time = clock(now);
  return (
    p.level === "paused" ||
    (p.quietStart < p.quietEnd
      ? time >= p.quietStart && time < p.quietEnd
      : p.quietStart !== p.quietEnd &&
        (time >= p.quietStart || time < p.quietEnd))
  );
}
const openSteps =
  "EXISTS (SELECT 1 FROM json_each(steps_json) s WHERE json_extract(s.value,'$.done')=0)";
// A claim records scheduling, never proof of delivery. No title or private
// step is included on a lock screen. Push preferences still apply.
export function runGoalReminders(
  db: DatabaseHandle,
  now = new Date(),
  emit = schedulePresenceAwarePush,
) {
  const iso = now.toISOString();
  const today = new Date(now.getTime() - now.getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 10);
  const due = db.sqlite
    .prepare(
      "SELECT id,mode_id,remind_at FROM task_goals WHERE archived=0 AND reminder_claimed=0 AND remind_at<=? AND " +
        openSteps +
        " ORDER BY remind_at",
    )
    .all(iso) as { id: string; mode_id: Scope; remind_at: string }[];
  const zh = pushLanguage() === "zh";
  const post = (
    mode: Scope,
    daily: boolean,
    key: string,
    check: () => boolean,
  ) => {
    emit(
      db,
      {
        title: zh ? "目标提醒" : "Goal Reminder",
        body: daily
          ? zh
            ? "有目标已到期，打开查看下一步。"
            : "Review the next step for your due goals."
          : zh
            ? "到了你设置的提醒时间，打开查看下一步。"
            : "Open your goals to see the next step.",
        url: "/?view=scheduled&tab=goals",
      },
      "scheduled",
      { modeId: mode },
      {
        key,
        shouldSend: () =>
          !quiet(activityPreferences(db, mode), new Date()) && check(),
      },
    );
  };
  const sent = new Set<Scope>();
  for (const row of due) {
    if (quiet(activityPreferences(db, row.mode_id), now)) continue;
    const claimed = db.sqlite
      .prepare(
        "UPDATE task_goals SET reminder_claimed=1 WHERE id=? AND reminder_claimed=0 AND remind_at=? AND archived=0",
      )
      .run(row.id, row.remind_at);
    if (!claimed.changes) continue;
    sent.add(row.mode_id);
    post(
      row.mode_id,
      false,
      "goal:" + row.id,
      () =>
        !!db.sqlite
          .prepare(
            "SELECT 1 FROM task_goals WHERE id=? AND mode_id IS ? AND archived=0 AND remind_at=? AND " +
              openSteps,
          )
          .get(row.id, row.mode_id, row.remind_at),
    );
  }
  if (clock(now) < "09:00") return;
  const daily = db.sqlite
    .prepare(
      "SELECT mode_id FROM activity_preferences WHERE level='daily' AND last_daily IS NOT ?",
    )
    .all(today) as { mode_id: Scope }[];
  for (const { mode_id: mode } of daily) {
    const hasDue = () =>
      !!db.sqlite
        .prepare(
          "SELECT 1 FROM task_goals WHERE archived=0 AND mode_id IS ? AND due_date<=? AND " +
            openSteps +
            " LIMIT 1",
        )
        .get(mode, today);
    if (!hasDue() || quiet(activityPreferences(db, mode), now)) continue;
    if (
      !db.sqlite
        .prepare(
          "UPDATE activity_preferences SET last_daily=? WHERE mode_id IS ? AND last_daily IS NOT ?",
        )
        .run(today, mode, today).changes
    )
      continue;
    if (!sent.has(mode))
      post(
        mode,
        true,
        "daily-goals:" + JSON.stringify(mode),
        () => activityPreferences(db, mode).level === "daily" && hasDue(),
      );
  }
}

type Layout = "latest" | "gallery" | "journal";
export function routineSpaces(
  db: DatabaseHandle,
  owner: { id: string; modeId: Scope },
) {
  const count = db.sqlite
    .prepare(`SELECT count(*) AS results, sum(CASE WHEN output_valid=0 THEN 1 ELSE 0 END) AS invalid
    FROM routine_gallery WHERE routine_id=? AND chat_id=?`);
  const settings = db.sqlite.prepare(
    "SELECT layout,dismissed FROM routine_space_settings WHERE thread_id=?",
  );
  return listVaenyxThreads(db, owner.id, owner.modeId).flatMap((t) => {
    if (!t.routineId || !t.conversationId || t.status === "archived") return [];
    const { results, invalid } = count.get(t.routineId, t.conversationId) as {
      results: number;
      invalid: number | null;
    };
    const prefs = settings.get(t.id) as
      | { layout: Layout; dismissed: string | null }
      | undefined;
    const layout = prefs?.layout ?? "latest";
    const suggestion =
      (invalid ?? 0) >= 2
        ? "review"
        : results >= 3 && layout === "latest"
          ? "gallery"
          : null;
    return [
      {
        threadId: t.id,
        chatId: t.conversationId,
        title: t.title,
        layout,
        results,
        invalid: invalid ?? 0,
        suggestion: suggestion === prefs?.dismissed ? null : suggestion,
      },
    ];
  });
}
export function changeSpace(
  db: DatabaseHandle,
  owner: { id: string; modeId: Scope },
  input: unknown,
) {
  const data = input as { threadId: string; layout: Layout; dismiss?: boolean };
  if (
    !data ||
    typeof data.threadId !== "string" ||
    typeof data.layout !== "string" ||
    !["latest", "gallery", "journal"].includes(data.layout) ||
    (data.dismiss !== undefined && typeof data.dismiss !== "boolean")
  )
    return null;
  const item = routineSpaces(db, owner).find(
    (row) => row.threadId === data.threadId,
  );
  if (!item) return null;
  db.sqlite
    .prepare(
      `INSERT INTO routine_space_settings(thread_id,layout,dismissed)
      VALUES(?,?,?) ON CONFLICT(thread_id) DO UPDATE SET layout=excluded.layout,dismissed=excluded.dismissed`,
    )
    .run(item.threadId, data.layout, data.dismiss ? item.suggestion : null);
  return routineSpaces(db, owner);
}
