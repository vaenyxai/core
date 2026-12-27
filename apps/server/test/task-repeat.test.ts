import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import { afterAll, describe, expect, it } from "vitest";

import { createDatabase, type DatabaseHandle } from "../src/db/database.js";
import { getModelRegistry } from "../src/modules/models/registry.js";
import { initModelRegistry, bindAssignmentEvidence } from "../src/modules/models/registry.js";
import { materializeAssignments, writeEngineChoice } from "../src/modules/models/engine-slots.js";
import { recordAssignmentTest } from "../src/modules/models/assignment-proof.js";
import { createResearchTask, retryTask, runDueTasks } from "../src/modules/core/tasks.js";

// A recurring task used to be handed its own previous outputs inside the
// "honor any format, scope or preference" transcript — which is an
// instruction to produce that same thing again, and is why a daily news task
// re-reported the same stories every morning (Oskar, 2026-08-07). These tests
// hold the fix in place: delivered CONTENT arrives under a do-not-repeat
// heading, and never under the honor-this one.

const directories: string[] = [];
const databases: DatabaseHandle[] = [];

afterAll(() => {
  for (const database of databases) {
    try {
      database.close();
    } catch {
      // Already closed.
    }
  }
  for (const directory of directories) {
    rmSync(directory, { force: true, recursive: true });
  }
});

const YESTERDAY_DELIVERY =
  "1. Royal Commission terms of reference still unpublished.\n2. ABS building approvals due Friday.";

function seedTask(database: DatabaseHandle): string {
  const sql = database.sqlite;
  sql
    .prepare("INSERT INTO owners (id, name, password_hash) VALUES (?, ?, ?)")
    .run("owner-1", "Owner", "x");
  sql
    .prepare(
      "INSERT INTO projects (id, name, description) VALUES (?, ?, ?) ON CONFLICT DO NOTHING",
    )
    .run("proj-1", "News", "");
  sql
    .prepare(
      `INSERT INTO tasks (id, title, request, result, status, source, project_id,
        provider, harness, agent)
       VALUES (?, ?, ?, '', 'completed', 'owner', 'proj-1', 'codex', 'codex-harness', 'Vaenyx')`,
    )
    .run("task-1", "Construction news", "Today's construction news, please.");
  sql
    .prepare(
      "INSERT INTO ask_vaenyx_conversations (id, owner_id, title) VALUES (?, ?, ?)",
    )
    .run("conv-1", "owner-1", "Construction news");
  sql
    .prepare(
      `INSERT INTO vaenyx_threads (id, owner_id, kind, title, conversation_id, task_id)
       VALUES (?, ?, 'task', ?, ?, ?)`,
    )
    .run("thread-1", "owner-1", "Construction news", "conv-1", "task-1");
  // Yesterday's run: recorded as a run AND posted into the task's chat, which
  // is exactly how the real thing stores it.
  sql
    .prepare(
      `INSERT INTO task_runs (id, task_id, status, result, trigger, started_at, finished_at)
       VALUES (?, ?, 'completed', ?, 'schedule', ?, ?)`,
    )
    .run(
      "run-1",
      "task-1",
      YESTERDAY_DELIVERY,
      "2026-08-06T21:00:00.000Z",
      "2026-08-06T21:02:00.000Z",
    );
  sql
    .prepare(
      `INSERT INTO ask_vaenyx_messages (id, conversation_id, role, content, status,
        web_search_used, created_at)
       VALUES (?, ?, 'assistant', ?, 'completed', 0, ?)`,
    )
    .run("msg-1", "conv-1", YESTERDAY_DELIVERY, "2026-08-06T21:02:00.000Z");
  return "task-1";
}

function createTestDatabase(): DatabaseHandle {
  const dataDirectory = mkdtempSync(resolve(tmpdir(), "vaenyx-taskrepeat-"));
  directories.push(dataDirectory);
  const database = createDatabase({
    dataDirectory,
    databasePath: join(dataDirectory, "vaenyx.db"),
    backupsDirectory: join(dataDirectory, "backups"),
    migrationsDirectory: resolve("migrations"),
  } as Parameters<typeof createDatabase>[0]);
  databases.push(database);
  return database;
}

// Runs the task for real and hands back the context the provider was given.
async function contextForNextRun(database: DatabaseHandle): Promise<string> {
  let captured = "";
  let resolveSeen: (value: string) => void = () => undefined;
  const seen = new Promise<string>((resolveContext) => {
    resolveSeen = resolveContext;
  });
  getModelRegistry().register(
    {
      id: "test-capture",
      name: "Test capture",
      healthCheck: () => ({ detail: "test", ok: true }),
      sendChat: (_messages, projectContext) => {
        captured = projectContext ?? "";
        resolveSeen(captured);
        return Promise.resolve({ answer: "new answer", webSearchUsed: false });
      },
    },
    true,
  );
  retryTask(database, "task-1");
  return await seen;
}

describe("a recurring task is told not to repeat itself", () => {
  it("hands the previous delivery over as delivered, never as a template", async () => {
    const database = createTestDatabase();
    seedTask(database);
    const context = await contextForNextRun(database);

    // The delivery is there, once, under the do-not-repeat heading.
    expect(context).toContain("already delivered");
    expect(context).toContain(YESTERDAY_DELIVERY);
    expect(context).toContain("ALREADY READ");
    expect(context).toContain("Widen the net on purpose");
    // …and the honour-this transcript, which is what made it repeat, is not
    // where that delivery ended up.
    const honourIndex = context.indexOf("FINISHED SETTINGS");
    const deliveredIndex = context.indexOf("already delivered");
    if (honourIndex >= 0) {
      const honourBlock = context.slice(honourIndex, deliveredIndex);
      expect(honourBlock).not.toContain(YESTERDAY_DELIVERY);
    }
  });

  it("says nothing about repeats on a task's first ever run", async () => {
    const database = createTestDatabase();
    seedTask(database);
    database.sqlite.prepare("DELETE FROM task_runs").run();
    database.sqlite.prepare("DELETE FROM ask_vaenyx_messages").run();
    const context = await contextForNextRun(database);

    expect(context).not.toContain("already delivered");
    expect(context).not.toContain("ALREADY READ");
  });

  it("keeps the Owner's own instructions as settings to honour", async () => {
    const database = createTestDatabase();
    seedTask(database);
    database.sqlite
      .prepare(
        `INSERT INTO ask_vaenyx_messages (id, conversation_id, role, content, status,
          web_search_used, created_at)
         VALUES (?, ?, 'owner', ?, 'completed', 0, ?)`,
      )
      .run(
        "msg-2",
        "conv-1",
        "Keep it to five bullets and always link the source.",
        "2026-08-06T22:00:00.000Z",
      );
    const context = await contextForNextRun(database);

    expect(context).toContain("FINISHED SETTINGS");
    expect(context).toContain("Keep it to five bullets");
  });
});

it("uses current Main on every scheduled run, ignoring legacy overrides and respecting backup evidence", async () => {
  const db = createTestDatabase();
  seedTask(db);
  db.sqlite.exec(`
    INSERT INTO tasks (id,title,request,result,status,source,project_id,provider,harness,agent)
    SELECT 'task-2',title,'Other news','','completed',source,project_id,provider,harness,agent
    FROM tasks WHERE id = 'task-1';
    UPDATE tasks SET schedule_cadence='daily', schedule_time='07:00', schedule_enabled=1,
      next_run_at='2025-01-01T00:00:00.000Z';
    UPDATE task_runs SET progress_state='completed';
  `);
  const dir = mkdtempSync(resolve(tmpdir(), "vaenyx-assignment-"));
  directories.push(dir);
  const primary = {provider:"codex",model:"alpha",effort:"low"} as const;
  const backup = {provider:"codex",model:"alpha",effort:"high"} as const;
  writeEngineChoice(dir,"chat","primary",primary);
  writeEngineChoice(dir,"chat","backup",backup);
  materializeAssignments(dir);
  initModelRegistry({secretsDirectory:dir});
  bindAssignmentEvidence(db);
  const second = {provider:"codex",model:"beta",effort:"medium"} as const;
  db.sqlite.prepare("INSERT INTO instance_settings(key,value) VALUES (?,?)")
    .run("assignment.schedule-task-2",JSON.stringify({primary:second,backup:null}));
  writeEngineChoice(dir,"manual","primary",second);
  recordAssignmentTest(db,dir,"text","backup",backup,true);
  recordAssignmentTest(db,dir,"text","backup",second,false);
  const calls: string[] = [];
  getModelRegistry().register({
    id:"codex", name:"Example", healthCheck:()=>({ok:true,detail:""}),
    async sendChat(_,__,options) {
      calls.push(options?.model + ":" + options?.reasoningEffort);
      if (options?.reasoningEffort === "low") throw new Error("MODEL:429");
      return {answer:"News result",webSearchUsed:true,model:options?.model};
    },
  });
  expect(runDueTasks(db)).toBe(2);
  await expect.poll(() => db.sqlite.prepare("SELECT count(*) AS n FROM tasks WHERE status='completed'").get()).toEqual({n:2});
  expect(calls.sort()).toEqual(["alpha:high","alpha:high","alpha:low","alpha:low"]);
  calls.length = 0;
  retryTask(db, "task-1");
  await expect.poll(() => db.sqlite.prepare("SELECT status FROM tasks WHERE id='task-1'").get()).toMatchObject({status:"completed"});
  expect(calls).toEqual(["alpha:low","alpha:high"]);
  const input = {projectId:"proj-1", request:"Example news", executionMode:"research" as const};
  for (const scheduledStart of [false, true]) {
    calls.length = 0;
    const task = createResearchTask(db, {...input,scheduledStart}, "owner-1");
    await expect.poll(() => db.sqlite.prepare("SELECT status, schedule_cadence FROM tasks WHERE id=?").get(task.id))
      .toMatchObject({status:"completed",schedule_cadence:null});
    expect(calls).toEqual(scheduledStart ? ["alpha:low","alpha:high"] : ["beta:medium"]);
  }
  calls.length = 0;
  writeEngineChoice(dir,"text","primary",second);
  db.sqlite.exec("UPDATE tasks SET next_run_at='2025-01-01T00:00:00.000Z' WHERE schedule_cadence IS NOT NULL");
  expect(runDueTasks(db)).toBe(2);
  await expect.poll(() => db.sqlite.prepare("SELECT count(*) AS n FROM tasks WHERE status='completed'").get()).toEqual({n:4});
  expect(calls).toEqual(["beta:medium","beta:medium"]);
  expect(db.sqlite.prepare("SELECT count(*) AS n FROM instance_settings WHERE key LIKE 'assignment.schedule-%'").get()).toEqual({n:1});
});
