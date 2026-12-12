import { resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { runMigrations, type DatabaseHandle } from "../src/db/database.js";
import { listGoals, saveGoal } from "../src/modules/core/task-goals.js";

const draft = {
  title: "  Plan a trip  ",
  dueDate: "2028-02-29",
  steps: [{ title: "Pick a day", done: false }],
};

let db: DatabaseHandle;
beforeEach(() => {
  const sqlite = new DatabaseSync(":memory:");
  db = { sqlite, close: () => sqlite.close(), ping: () => true };
  sqlite.exec("PRAGMA foreign_keys = ON");
  runMigrations(sqlite, resolve("migrations"));
  sqlite.exec(`
    INSERT INTO modes (id, name) VALUES ('a', 'A'), ('b', 'B');
    INSERT INTO projects (id, name, description) VALUES ('test', 'Example', '');
    INSERT INTO tasks (id, title, request, result, status, source, project_id, provider,
                       harness, agent, mode_id)
    VALUES ('task', 'Check flights', 'Read', '', 'completed', 'owner', 'test',
            'codex', 'codex-harness', 'Vaenyx', 'a');
    INSERT INTO vaenyx_threads (id, kind, title, task_id, mode_id, status)
    VALUES ('thread', 'task', 'Flight quotes', 'task', 'a', 'pinned');
  `);
});
afterEach(() => db.close());

describe("task goals", () => {
  it("persists an ordered checklist, detects stale changes and archives only completed goals", () => {
    const first = saveGoal(db, null, draft);
    expect(first.id).toBeTruthy();
    expect(first.title).toBe("Plan a trip");
    expect(first.version).toBe(1);
    expect(listGoals(db, null)).toEqual([first]);
    const edit = { ...draft, id: first.id, version: first.version };
    expect(() => saveGoal(db, null, { ...edit, archived: true })).toThrow(
      "GOAL_INVALID",
    );
    const steps = [
      { title: "Pick a day", done: true },
      { title: "Plan a route", done: true },
    ];
    const next = saveGoal(db, null, { ...edit, steps });
    expect(next.version).toBe(2);
    expect(() => saveGoal(db, null, edit)).toThrow("GOAL_VERSION_CONFLICT");
    expect(listGoals(db, null)).toEqual([next]);
    const archive = { ...edit, steps, version: 2, archived: true };
    expect(saveGoal(db, null, archive).archived).toBe(true);
    expect(listGoals(db, null)).toEqual([]);
    expect(() => saveGoal(db, null, archive)).toThrow("GOAL_NOT_FOUND");
    expect(
      db.sqlite.prepare("SELECT archived FROM task_goals").get()?.archived,
    ).toBe(1);
  });

  it("keeps modes isolated on reads, writes, task lookup and mode deletion", () => {
    const linked = { ...draft, taskId: "task" };
    const first = saveGoal(db, "a", linked);
    for (const scope of [null, "b"]) {
      expect(listGoals(db, scope)).toEqual([]);
      expect(() => saveGoal(db, scope, linked)).toThrow("GOAL_TASK_NOT_FOUND");
      expect(() =>
        saveGoal(db, scope, { ...draft, id: first.id, version: 1 }),
      ).toThrow("GOAL_NOT_FOUND");
    }
    expect(listGoals(db, "a")).toEqual([first]);
    db.sqlite.exec("DELETE FROM modes WHERE id = 'a'");
    expect(listGoals(db, null)).toEqual([]);
    expect(listGoals(db, "a")).toEqual([]);
  });

  it("hides newly archived or mismatched links and preserves the goal if a task is deleted", () => {
    const linked = { ...draft, taskId: "task" };
    const first = saveGoal(db, "a", linked);
    for (const statement of [
      "UPDATE vaenyx_threads SET status = 'archived'",
      "UPDATE vaenyx_threads SET status = 'active', mode_id = NULL",
      "UPDATE vaenyx_threads SET mode_id = 'a'; UPDATE tasks SET mode_id = 'b'",
      "DELETE FROM tasks WHERE id = 'task'",
    ]) {
      db.sqlite.exec(statement);
      expect(listGoals(db, "a")).toEqual([{ ...first, taskId: null }]);
      expect(() => saveGoal(db, "a", linked)).toThrow("GOAL_TASK_NOT_FOUND");
    }
    expect(
      db.sqlite.prepare("SELECT task_id FROM task_goals").get()?.task_id,
    ).toBeNull();
    expect(db.sqlite.prepare("PRAGMA foreign_key_check").all()).toEqual([]);
  });

  it("rejects malformed or privileged fields before writing anything", () => {
    for (const patch of [
      { id: "client-selected" },
      { version: 1 },
      { modeId: "a" },
      { title: "   " },
      { title: "x".repeat(161) },
      { dueDate: "2027-02-29" },
      { dueDate: "2028-02-29T00:00:00Z" },
      { steps: [] },
      { steps: Array(31).fill(draft.steps[0]) },
      { steps: [{ title: "Fly", done: "false" }] },
      { steps: [{ title: "Fly", done: true, taskId: "task" }] },
      { archived: true },
    ]) {
      expect(() => saveGoal(db, null, { ...draft, ...patch })).toThrow(
        "GOAL_INVALID",
      );
    }
    expect(listGoals(db, null)).toEqual([]);
  });
});
