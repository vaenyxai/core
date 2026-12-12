import { randomUUID } from "node:crypto";

import type { DatabaseHandle } from "../../db/database.js";

export interface TaskGoal {
  id: string;
  version: number;
  title: string;
  dueDate: string | null;
  remindAt: string | null;
  steps: { title: string; done: boolean }[];
  taskId: string | null;
  archived: boolean;
  updatedAt: string;
}

function invalid(): never {
  throw new Error("GOAL_INVALID");
}

function fields(input: unknown, keys: string[]): Record<string, unknown> {
  if (
    !input ||
    typeof input !== "object" ||
    Array.isArray(input) ||
    Object.keys(input).some((key) => !keys.includes(key))
  ) {
    return invalid();
  }
  return input as Record<string, unknown>;
}

function label(value: unknown, limit: number): string {
  if (typeof value !== "string" || value.includes("\0")) return invalid();
  const text = value.trim();
  if (!text || text.length > limit) return invalid();
  return text;
}

function dateOnly(value: unknown): string | null {
  if (value === undefined || value === null) return null;
  if (
    typeof value !== "string" ||
    !/^\d{4}-\d{2}-\d{2}$/.test(value) ||
    value.startsWith("0000-")
  ) {
    return invalid();
  }
  const date = new Date(value);
  if (
    !Number.isFinite(date.getTime()) ||
    date.toISOString().slice(0, 10) !== value
  ) {
    return invalid();
  }
  return value;
}

function parseGoal(input: unknown): TaskGoal {
  const data = fields(input, [
    "id",
    "version",
    "title",
    "dueDate",
    "remindAt",
    "steps",
    "taskId",
    "archived",
  ]);
  const creating = data.id === undefined;
  const version = data.version;
  if (
    creating
      ? version !== undefined
      : typeof version !== "number" ||
        !Number.isSafeInteger(version) ||
        version < 1 ||
        version >= Number.MAX_SAFE_INTEGER
  ) {
    return invalid();
  }
  if (
    !Array.isArray(data.steps) ||
    data.steps.length < 1 ||
    data.steps.length > 30
  ) {
    return invalid();
  }
  const steps = Array.from(data.steps, (item) => {
    const step = fields(item, ["title", "done"]);
    if (typeof step.done !== "boolean") return invalid();
    return { title: label(step.title, 180), done: step.done };
  });
  const archived = data.archived === undefined ? false : data.archived;
  if (
    typeof archived !== "boolean" ||
    (archived && (creating || steps.some((step) => !step.done)))
  ) {
    return invalid();
  }
  const remindAt = data.remindAt ?? null;
  if (remindAt !== null && (typeof remindAt !== "string" ||
    !/^\d{4}-\d\d-\d\dT\d\d:\d\d:00\.000Z$/.test(remindAt) ||
    !Number.isFinite(Date.parse(remindAt)) || new Date(remindAt).toISOString() !== remindAt)) invalid();
  return {
    id: creating ? randomUUID() : label(data.id, 128),
    remindAt,
    version: typeof version === "number" ? version + 1 : 1,
    title: label(data.title, 160),
    dueDate: dateOnly(data.dueDate),
    steps,
    taskId: data.taskId == null ? null : label(data.taskId, 128),
    archived,
    updatedAt: new Date().toISOString(),
  };
}

// Evaluate visibility on reads AND writes. A task may be archived or moved
// between saving this reference and the next time its goal is opened.
const visibleTask = `NOT EXISTS (
  SELECT 1 FROM vaenyx_threads th
  WHERE th.task_id = t.id
    AND (th.status = 'archived' OR th.mode_id IS NOT t.mode_id OR th.kind != 'task')
)`;

export function listGoals(
  database: DatabaseHandle,
  modeId: string | null,
): TaskGoal[] {
  const rows = database.sqlite
    .prepare(
      `SELECT g.id, g.version, g.title, g.due_date AS dueDate, g.steps_json,
              t.id AS taskId, g.updated_at AS updatedAt, g.remind_at AS remindAt
       FROM task_goals g
       LEFT JOIN tasks t ON t.id = g.task_id AND t.mode_id IS g.mode_id
         AND ${visibleTask}
       WHERE g.mode_id IS ? AND g.archived = 0
       ORDER BY g.updated_at DESC, g.id`,
    )
    .all(modeId) as unknown as (Omit<TaskGoal, "steps" | "archived"> & {
    steps_json: string;
  })[];
  return rows.map(({ steps_json, ...row }) => ({
    ...row,
    steps: JSON.parse(steps_json) as TaskGoal["steps"],
    archived: false,
  }));
}

export function saveGoal(
  database: DatabaseHandle,
  modeId: string | null,
  input: unknown,
): TaskGoal {
  const goal = parseGoal(input);
  const { sqlite } = database;
  sqlite.exec("BEGIN IMMEDIATE");
  try {
    if (goal.version > 1) {
      const current = sqlite
        .prepare(
          "SELECT version FROM task_goals WHERE id = ? AND mode_id IS ? AND archived = 0",
        )
        .get(goal.id, modeId);
      if (!current) throw new Error("GOAL_NOT_FOUND");
      if (current.version !== goal.version - 1) {
        throw new Error("GOAL_VERSION_CONFLICT");
      }
    }
    if (goal.taskId !== null) {
      const task = sqlite
        .prepare(
          `SELECT 1 FROM tasks t WHERE t.id = ? AND t.mode_id IS ? AND ${visibleTask}`,
        )
        .get(goal.taskId, modeId);
      if (!task) throw new Error("GOAL_TASK_NOT_FOUND");
    }

    const args = [
      goal.title,
      goal.dueDate,
      JSON.stringify(goal.steps),
      goal.taskId,
      goal.updatedAt,
      goal.id,
      modeId,
    ];
    if (goal.version === 1) {
      sqlite
        .prepare(
          `INSERT INTO task_goals
           (remind_at, title, due_date, steps_json, task_id, updated_at, id, mode_id)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(goal.remindAt, ...args);
    } else {
      sqlite
        .prepare(
          `UPDATE task_goals SET archived = ?, version = version + 1,
             reminder_claimed = CASE WHEN remind_at IS ? THEN reminder_claimed ELSE 0 END,
             remind_at = ?,
             title = ?, due_date = ?, steps_json = ?, task_id = ?, updated_at = ?
           WHERE id = ? AND mode_id IS ? AND archived = 0`,
        )
        .run(Number(goal.archived), goal.remindAt, goal.remindAt, ...args);
    }
    sqlite.exec("COMMIT");
    return goal;
  } catch (error) {
    sqlite.exec("ROLLBACK");
    throw error;
  }
}
