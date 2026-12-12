import { resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { runMigrations, type DatabaseHandle } from "../src/db/database.js";
import { listGoals, saveGoal } from "../src/modules/core/task-goals.js";
import {
  activityPreferences,
  changePreferences,
  quiet,
  runGoalReminders,
  routineSpaces,
  changeSpace,
} from "../src/modules/core/activity-preferences.js";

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
  it("defers reminders during quiet hours and isolates daily, explicit and paused reminders", () => {
    const now = new Date(2028, 2, 3, 10);
    const options = { quietStart: "22:00", quietEnd: "08:00", level: "daily" };
    expect(
      changePreferences(db, "a", { ...options, quietEnd: "99:00" }),
    ).toBeNull();
    changePreferences(db, "a", options);
    changePreferences(db, "b", { ...options, level: "paused" });
    expect(activityPreferences(db, null).level).toBe("due");
    expect(quiet(activityPreferences(db, "a"), new Date(2028, 2, 3, 23))).toBe(
      true,
    );
    const remindAt = new Date(2028, 2, 3, 5).toISOString();
    for (const mode of ["a", "b", null])
      saveGoal(db, mode, { ...draft, remindAt });
    const calls: unknown[] = [];
    const emit: Parameters<typeof runGoalReminders>[2] = (
      _db,
      payload,
      category,
      scope,
    ) => {
      calls.push([scope, category]);
      expect(JSON.stringify(payload)).not.toContain("Plan a trip");
      expect(payload.url).toBe("/?view=scheduled&tab=goals");
    };
    runGoalReminders(db, new Date(2028, 2, 3, 7), emit);
    expect(calls).toEqual([]);
    runGoalReminders(db, now, emit);
    runGoalReminders(db, now, emit);
    expect(calls).toHaveLength(2);
    expect(calls).toContainEqual([{ modeId: "a" }, "scheduled"]);
    expect(calls).toContainEqual([{ modeId: null }, "scheduled"]);
    runGoalReminders(db, new Date(2028, 2, 4, 10), emit);
    expect(calls).toHaveLength(3);
    expect(calls.at(-1)).toEqual([{ modeId: "a" }, "scheduled"]);
  });
  it("never alerts on a completed checklist or accepts a malformed reminder", () => {
    expect(() =>
      saveGoal(db, null, { ...draft, remindAt: "2028-02-31T01:00:00.000Z" }),
    ).toThrow("GOAL_INVALID");
    saveGoal(db, null, {
      ...draft,
      remindAt: "2028-02-29T01:00:00.000Z",
      steps: [{ title: "Done", done: true }],
    });
    runGoalReminders(db, new Date(2028, 2, 3, 10), () => {
      throw Error("unexpected reminder");
    });
  });
  it("keeps suggestions, layouts and result counts inside the linked conversation and mode", () => {
    db.sqlite
      .exec(`INSERT INTO owners (id,name,password_hash) VALUES ('owner','Example','dummy');
      INSERT INTO ask_vaenyx_conversations(id,mode_id,owner_id,title) VALUES ('chat','a','owner','Trips');
      INSERT INTO vaenyx_threads(id,kind,title,mode_id,conversation_id,routine_id)
      VALUES('space','chat','Trips','a','chat','trips');
      INSERT INTO routine_gallery(id,routine_id,chat_id,output) VALUES
      ('1','trips','chat','a'),('2','trips','chat','b'),('3','trips','chat','c'),('4','trips','other','d');`);
    const a = { id: "owner", modeId: "a" },
      b = { ...a, modeId: "b" };
    const preview = { threadId: "space", layout: "latest", dismiss: true };
    expect(routineSpaces(db, b)).toEqual([]);
    expect(changeSpace(db, b, preview)).toBeNull();
    expect(routineSpaces(db, a)[0]).toMatchObject({
      results: 3,
      suggestion: "gallery",
    });
    expect(changeSpace(db, a, preview)?.[0]?.suggestion).toBeNull();
    expect(
      changeSpace(db, a, { ...preview, layout: "journal" })?.[0]?.layout,
    ).toBe("journal");
  });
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
