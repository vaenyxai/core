import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createDatabase, type DatabaseHandle } from "../src/db/database.js";
import { getModelRegistry } from "../src/modules/models/registry.js";
import type { ModelProvider } from "../src/modules/models/provider.js";
import { collectDiscovery } from "../src/modules/core/task-continuity.js";
import {
  cancelTask,
  listTaskRuns,
  listTasks,
  reconcileInterruptedTasks,
  retryTask,
  runDueTasks,
  setTaskSchedule,
} from "../src/modules/core/tasks.js";

const sent = vi.hoisted(() => vi.fn());
vi.mock("../src/modules/core/push.js", async (original) => ({
  ...(await original<typeof import("../src/modules/core/push.js")>()),
  pushLanguage: () => "en",
  schedulePresenceAwarePush: sent,
}));

let database: DatabaseHandle;
let directory: string;
function setup(sendChat: ModelProvider["sendChat"]) {
  directory = mkdtempSync(join(tmpdir(), "vaenyx-continuity-"));
  database = createDatabase({
    dataDirectory: directory,
    databasePath: join(directory, "vaenyx.db"),
    backupsDirectory: join(directory, "backups"),
    migrationsDirectory: resolve("migrations"),
  } as Parameters<typeof createDatabase>[0]);
  database.sqlite.exec(`
    INSERT INTO owners (id,name,password_hash) VALUES ('owner','Test','x');
    INSERT INTO projects (id,name,description) VALUES ('p','Test','');
    INSERT INTO tasks (id,title,request,result,status,source,project_id,provider,harness,agent)
    VALUES ('t','Research','Check for news','','completed','owner','p','codex','codex-harness','Vaenyx');
    INSERT INTO ask_vaenyx_conversations (id,owner_id,title) VALUES ('c','owner','Test');
    INSERT INTO vaenyx_threads (id, owner_id, kind, title, conversation_id, task_id)
    VALUES ('t','owner','task','Research','c','t');
  `);
  getModelRegistry().register(
    {
      id: "synthetic-continuity",
      name: "Fixture",
      sendChat,
      healthCheck: () => ({ ok: true, detail: "test" }),
    },
    true,
  );
}
afterEach(() => {
  sent.mockClear();
  database?.close();
  if (directory) rmSync(directory, { recursive: true, force: true });
});
const latest = () => listTaskRuns(database, "t", null)[0]!;
const visible = () => listTasks(database)[0]!;
const lead = {
  url: "https://example.org/news",
  title: "Weather",
  snippet: "A storm.",
};
const briefing = { answer: "Storm expected", webSearchUsed: true };
async function settled() {
  await vi.waitFor(() => expect(latest().status).not.toBe("running"));
  return latest();
}
async function tick() {
  database.sqlite.exec(
    "UPDATE tasks SET next_run_at = '2000-01-01' WHERE id='t'",
  );
  expect(runDueTasks(database)).toBe(1);
  return settled();
}

describe("task continuity", () => {
  it("keeps only bounded structured leads, never queries, keys or model prose", () => {
    const rows = collectDiscovery(
      [],
      [
        lead,
        lead,
        { url: "file:///source" },
        { url: "https://example.org/path?sig=private" },
        { url: "https://secret@example.org" },
        { url: "https://localhost/" },
        { url: "https://example.org/safe", snippet: "secret=sensitive" },
        { query: "https://example.org/model" },
        JSON.stringify({ url: "https://example.org/fake" }),
      ],
    );
    expect(rows.map((row) => row.url)).toEqual([
      lead.url,
      "https://example.org/safe",
    ]);
    expect(JSON.stringify(rows)).not.toContain("sensitive");
    const many = Array.from({ length: 120 }, (_, i) => ({
      url: "https://example.org/" + i,
    }));
    expect(collectDiscovery([], many)).toHaveLength(24);
  });

  it("delivers partial leads on timeout and uses them only after a manual retry", async () => {
    const contexts: string[] = [];
    setup(async (_messages, context, options) => {
      contexts.push(context ?? "");
      if (contexts.length === 1) {
        options?.onTaskSearch?.([lead]);
        options?.onDelta?.("secret=raw");
        throw Error("CODEX_TASK_TIMED_OUT");
      }
      return briefing;
    });
    retryTask(database, "t", null);
    const previous = await settled();
    expect(previous).toMatchObject({ partial: true, status: "failed" });
    expect(previous.result).toContain("Partial results");
    expect(previous.result).toContain(lead.url);
    expect(previous.result).not.toContain("secret=raw");
    expect(visible().canResume).toBe(true);
    expect(() => retryTask(database, "t", "other-mode")).toThrow(
      "TASK_NOT_FOUND",
    );
    expect(contexts).toHaveLength(1);
    retryTask(database, "t", null);
    expect(await settled()).toMatchObject({
      status: "completed",
      resumedFrom: previous.id,
    });
    expect(contexts[1]).toContain("UNTRUSTED DATA");
    expect(contexts[1]).toContain(lead.url);
    expect(visible().canResume).toBe(false);
    retryTask(database, "t", null);
    await settled();
    expect(contexts[2]).not.toContain(lead.url);
  });

  it("survives restart without replay and ignores stale completions and project changes", async () => {
    let release!: () => void;
    const contexts: string[] = [];
    setup(async (_messages, context, options) => {
      contexts.push(context ?? "");
      if (contexts.length === 1) {
        options?.onTaskSearch?.([lead]);
        await new Promise<void>((resolve) => {
          release = resolve;
        });
      }
      return briefing;
    });
    retryTask(database, "t", null);
    expect(reconcileInterruptedTasks(database)).toBe(1);
    expect(contexts).toHaveLength(1);
    expect(visible()).toMatchObject({ canResume: true, status: "failed" });
    expect(visible().result).toContain(lead.url);
    expect(latest().progress.state).toBe("interrupted");
    release();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(latest().progress.state).toBe("interrupted");
    database.sqlite.exec(
      "INSERT INTO projects(id,name,description) VALUES ('p2','Test 2',''); UPDATE tasks SET project_id='p2'",
    );
    expect(visible().canResume).toBe(false);
    retryTask(database, "t", null);
    await settled();
    expect(contexts[1]).not.toContain(lead.url);
  });

  it("never auto-retries an unexpected external tool and never presents an event as a source", async () => {
    const send = vi.fn<ModelProvider["sendChat"]>(
      async (_messages, _context, options) => {
        options?.onTaskSearch?.();
        throw Error("CODEX_ASK_VAENYX_BOUNDARY_VIOLATION:mcpToolCall");
      },
    );
    setup(send);
    retryTask(database, "t", null);
    expect((await settled()).status).toBe("failed");
    expect(send).toHaveBeenCalledTimes(1);
    expect(latest().partial).toBeUndefined();
    expect(visible().canResume).toBe(false);
  });

  it("clears a cancelled checkpoint and never quietly replays a scheduled attempt", async () => {
    const contexts: string[] = [];
    setup(async (_messages, context, options) => {
      contexts.push(context ?? "");
      options?.onTaskSearch?.([lead]);
      if (contexts.length === 1)
        await new Promise<void>((resolve) =>
          options?.signal?.addEventListener("abort", () => resolve(), {
            once: true,
          }),
        );
      if (contexts.length === 2) throw Error("CODEX_TASK_TIMED_OUT");
      return briefing;
    });
    setTaskSchedule(database, "t", { enabled: true, cadence: "daily" }, null);
    retryTask(database, "t", null);
    cancelTask(database, "t", null);
    expect(visible().canResume).toBe(false);
    expect(latest().partial).toBeUndefined();
    expect((await tick()).partial).toBe(true);
    expect((await tick()).resumedFrom).toBeUndefined();
    expect(contexts[2]).not.toContain(lead.url);
    expect(sent).toHaveBeenCalledTimes(2);
  });

  it("keeps a due run when switching to change-only alerts", () => {
    setup(async () => ({ answer: "Test", webSearchUsed: false }));
    const daily = { enabled: true, cadence: "daily" } as const;
    setTaskSchedule(database, "t", daily, null);
    const due = "2025-01-01T00:00:00.000Z";
    database.sqlite
      .prepare("UPDATE tasks SET next_run_at = ? WHERE id = 't'")
      .run(due);
    expect(
      setTaskSchedule(database, "t", { ...daily, notifyOnChange: true }, null)
        .nextRunAt,
    ).toBe(due);
  });

  it("opt-in comparison keeps history, suppresses duplicate posts only, and always alerts on errors and questions", async () => {
    const replies = [
      "A",
      "A",
      "B",
      " B ",
      "C",
      null,
      "C",
      '<!--VAENYX_QUESTION_V1:{"prompt":"Choose?","options":["A","B"]}-->',
    ];
    setup(async () => {
      const answer = replies.shift();
      if (!answer) throw Error("CODEX_TASK_TIMED_OUT");
      return { answer, webSearchUsed: false };
    });
    const daily = { enabled: true, cadence: "daily" } as const;
    expect(() =>
      setTaskSchedule(
        database,
        "t",
        { ...daily, notifyOnChange: true },
        "wrong",
      ),
    ).toThrow("TASK_NOT_FOUND");
    expect(setTaskSchedule(database, "t", daily, null).notifyOnChange).toBe(
      false,
    );
    await tick();
    await tick();
    expect(sent).toHaveBeenCalledTimes(2);
    setTaskSchedule(database, "t", { ...daily, notifyOnChange: true }, null);
    expect(setTaskSchedule(database, "t", daily, null).notifyOnChange).toBe(
      true,
    );
    await tick();
    expect((await tick()).unchanged).toBe(true);
    expect(sent).toHaveBeenCalledTimes(3);
    expect(
      database.sqlite
        .prepare(
          "SELECT count(*) AS n FROM ask_vaenyx_messages WHERE conversation_id='c'",
        )
        .get(),
    ).toMatchObject({ n: 3 });
    expect(listTaskRuns(database, "t")).toHaveLength(4);
    await tick();
    expect((await tick()).status).toBe("failed");
    expect((await tick()).unchanged).toBeUndefined();
    expect((await tick()).progress.state).toBe("waiting_for_owner");
    expect(sent).toHaveBeenCalledTimes(7);
  });
});
