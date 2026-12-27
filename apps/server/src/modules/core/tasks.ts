import { randomUUID } from "node:crypto";

import type {
  AppProfile,
  AskVaenyxMessage,
  CreateTaskRequest,
  CreateAskVaenyxMessageResponse,
  SetTaskScheduleRequest,
  Skill,
  Task,
  TaskRun,
  TaskRunProgress,
} from "@vaenyx/contracts";

import type { DatabaseHandle } from "../../db/database.js";
import { runForgeReadOnly } from "../harness/codex.js";
import { capabilityRefusedBy } from "./capabilities.js";
import { freezeSchedules, scheduledPair } from "./schedule-assignments.js";
import { getJobProvider, getModelRegistry } from "../models/registry.js";
import {
  createAskVaenyxMessage,
  listAskVaenyxMessages,
  type CreateAskVaenyxMessageOptions,
} from "./ask-vaenyx.js";
import { listProjectMemories } from "./memory.js";
import { schedulePresenceAwarePush } from "./push.js";
import { pushLanguage } from "./push.js";
import {
  markRunWaitingForOwner,
  reconcileAnsweredRuns,
  RUN_QUESTION_INSTRUCTION,
} from "./run-questions.js";
import {
  extractStructuredQuestion,
  insertStructuredQuestion,
  STRUCTURED_QUESTION_PROTOCOL_INSTRUCTION,
  structuredQuestionAllowance,
  type StructuredQuestionDraft,
} from "./structured-questions.js";
import { ensureTaskThread } from "./threads.js";
import { ownerSafeErrorText } from "../../runtime/owner-safe-errors.js";
import {
  checkpointForRetry,
  collectDiscovery,
  continuationContext,
  MONITOR_INSTRUCTION,
  partialResult,
  unchangedMonitor,
  type Discovery,
} from "./task-continuity.js";

const GENERAL_PROJECT_ID = "general";

interface TaskRow {
  notify_on_change: number;
  can_resume: number;
  latest_state: TaskRunProgress["state"] | null;
  latest_step: string | null;
  latest_updated: string | null;
  latest_outcome: string | null;
  id: string;
  title: string;
  request: string;
  result: string;
  status: "waiting" | "running" | "completed" | "failed";
  source: "owner" | "app";
  source_app_id: string | null;
  source_app_name: string | null;
  project_id: string;
  project_name: string;
  thread_id: string | null;
  thread_status: "active" | "pinned" | "archived" | null;
  thread_project_id: string | null;
  thread_project_name: string | null;
  source_chat_id: string | null;
  source_chat_title: string | null;
  skill_id: string | null;
  skill_name: string | null;
  provider: "mock-provider" | "openai-subscription-auth";
  harness: "mock-harness" | "codex-harness";
  agent: "Vaenyx" | "Forge";
  autonomy_level: 0;
  memory_used_count: number;
  created_at: string;
  completed_at: string | null;
  schedule_cadence: "hourly" | "daily" | "weekly" | "monthly" | null;
  schedule_time: string | null;
  schedule_day_of_week: number | null;
  schedule_day_of_month: number | null;
  next_run_at: string | null;
  schedule_enabled: number;
  schedule_paused_by_archive: number;
}

interface TaskConversationSeedRow {
  mode_id: string | null;
  id: string;
  title: string;
  request: string;
  result: string;
  status: "waiting" | "running" | "completed" | "failed";
  project_id: string;
  created_at: string;
  completed_at: string | null;
  thread_id: string | null;
  conversation_id: string | null;
}

interface TaskRunRow {
  resumed_from?: string | null;
  unchanged?: number;
  partial?: number;
  id: string;
  task_id: string;
  status: "running" | "completed" | "failed";
  result: string;
  trigger: "manual" | "schedule";
  started_at: string;
  finished_at: string | null;
  progress_version: 1;
  progress_revision: number;
  progress_state: TaskRunProgress["state"];
  progress_current_step: string | null;
  progress_completed_steps_json: string;
  progress_status_text: string;
  progress_conversation_id: string | null;
  progress_outcome_message_id: string | null;
  progress_updated_at: string | null;
}

const TERMINAL_PROGRESS_REVISION = 100;
const MAX_PROGRESS_STEPS = 12;

function safeProgressText(text: string, fallback: string): string {
  const clean = [...text]
    .map((character) => {
      const code = character.codePointAt(0) ?? 0;
      return code < 32 || code === 127 ? " " : character;
    })
    .join("")
    .trim();
  return (clean || fallback).slice(0, 240);
}

function safeProgressSteps(steps: string[]): string[] {
  return steps
    .map((step) => safeProgressText(step, ""))
    .filter(Boolean)
    .slice(-MAX_PROGRESS_STEPS);
}

function parseProgressSteps(raw: string): string[] {
  try {
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed)
      ? safeProgressSteps(
          parsed.filter((item): item is string => typeof item === "string"),
        )
      : [];
  } catch {
    return [];
  }
}

function toTaskRunProgress(row: TaskRunRow): TaskRunProgress {
  return {
    version: 1,
    runId: row.id,
    taskId: row.task_id,
    conversationId: row.progress_conversation_id,
    revision: Math.max(1, row.progress_revision),
    state: row.progress_state,
    currentStep: row.progress_current_step,
    completedSteps: parseProgressSteps(row.progress_completed_steps_json),
    statusText: row.progress_status_text,
    startedAt: row.started_at,
    updatedAt: row.progress_updated_at ?? row.started_at,
    finishedAt: row.finished_at,
    outcomeMessageId: row.progress_outcome_message_id,
  };
}

function taskConversationId(
  database: DatabaseHandle,
  taskId: string,
): string | null {
  const row = database.sqlite
    .prepare(
      `SELECT conversation_id FROM vaenyx_threads
       WHERE task_id = ? AND kind = 'task' LIMIT 1`,
    )
    .get(taskId) as { conversation_id: string | null } | undefined;
  return row?.conversation_id ?? null;
}

function createTaskBriefResult({
  memoryCount,
  projectName,
  request,
  skillName,
  sourceName,
}: {
  memoryCount: number;
  projectName: string;
  request: string;
  skillName: string;
  sourceName: string;
}): string {
  return [
    `Mock Vaenyx prepared a Task Brief for ${sourceName} in the ${projectName} project.`,
    `Selected skill: ${skillName}.`,
    "",
    "Goal",
    `Clarify and plan this request: ${request}`,
    "",
    "Current Situation",
    memoryCount > 0
      ? `Vaenyx can use ${memoryCount} approved project ${memoryCount === 1 ? "memory" : "memories"} as context.`
      : "No project memory was supplied for this brief.",
    "",
    "Needed Information",
    "- What exact outcome should be produced?",
    "- Are there examples, links, files, customers, or deadlines involved?",
    "- What should be avoided?",
    "",
    "Suggested Steps",
    "1. Restate the desired outcome in one sentence.",
    "2. Gather only the context needed for that outcome.",
    "3. Produce a small first version for Owner review.",
    "4. Wait for approval before any external action.",
    "",
    "Risks",
    "- Missing context may lead to a vague recommendation.",
    "- Vaenyx is currently Level 0, so this brief is advice only.",
    "",
    "Next Action",
    "Ask Forge to inspect relevant Vaenyx project context, or add project memory before running the brief again.",
  ].join("\n");
}

function createTaskSeedResult(row: TaskConversationSeedRow): string {
  const result = row.result.trim();
  if (result) return result;

  if (row.status === "running") {
    return "This task is still running. Ask Vaenyx for a status update or next step.";
  }

  if (row.status === "waiting") {
    return "This task is waiting to start. Ask Vaenyx what context is needed next.";
  }

  return "This task did not produce a visible result yet.";
}

function ensureTaskConversation(
  database: DatabaseHandle,
  taskId: string,
  ownerId: string,
): string {
  const task = database.sqlite
    .prepare(
      `SELECT tasks.id, tasks.title, tasks.request, tasks.result, tasks.status,
              tasks.project_id, tasks.mode_id, tasks.created_at, tasks.completed_at,
              task_threads.id AS thread_id,
              task_threads.conversation_id
       FROM tasks
       LEFT JOIN vaenyx_threads AS task_threads
         ON task_threads.task_id = tasks.id
        AND task_threads.kind = 'task'
       WHERE tasks.id = ?
       LIMIT 1`,
    )
    .get(taskId) as TaskConversationSeedRow | undefined;

  if (!task) {
    throw new Error("TASK_NOT_FOUND");
  }

  if (task.conversation_id) {
    database.sqlite
      .prepare(
        `UPDATE task_runs
         SET progress_conversation_id = ?,
             progress_revision = progress_revision + 1,
             progress_updated_at = ?
         WHERE id = (
           SELECT id FROM task_runs
           WHERE task_id = ?
           ORDER BY started_at DESC, rowid DESC LIMIT 1
         )
           AND progress_conversation_id IS NULL`,
      )
      .run(task.conversation_id, new Date().toISOString(), task.id);
    return task.conversation_id;
  }

  const conversationId = randomUUID();
  const now = new Date().toISOString();
  const completedAt = task.completed_at ?? now;
  const seedResult = createTaskSeedResult(task);
  const assistantStatus = task.status === "failed" ? "failed" : "completed";
  const assistantMessageId = randomUUID();

  database.sqlite
    .prepare(
      `INSERT INTO ask_vaenyx_conversations (
        id, owner_id, title, created_at, updated_at, mode_id
      ) VALUES (?, ?, ?, ?, ?, ?)`,
    )
    .run(conversationId, ownerId, task.title, task.created_at, completedAt, task.mode_id);

  database.sqlite
    .prepare(
      `INSERT INTO ask_vaenyx_messages (
        id, conversation_id, role, content, status, web_search_used, created_at
      ) VALUES (?, ?, 'owner', ?, 'completed', 0, ?)`,
    )
    .run(randomUUID(), conversationId, task.request, task.created_at);

  database.sqlite
    .prepare(
      `INSERT INTO ask_vaenyx_messages (
        id, conversation_id, role, content, status, web_search_used, created_at
      ) VALUES (?, ?, 'assistant', ?, ?, 0, ?)`,
    )
    .run(
      assistantMessageId,
      conversationId,
      seedResult,
      assistantStatus,
      completedAt,
    );

  ensureTaskThread(database, {
    taskId: task.id,
    ownerId,
    title: task.title,
    projectId: task.project_id,
    createdAt: task.created_at,
    updatedAt: completedAt,
  });

  database.sqlite
    .prepare(
      `UPDATE vaenyx_threads
       SET conversation_id = ?, updated_at = ?
       WHERE task_id = ?
         AND kind = 'task'`,
    )
    .run(conversationId, completedAt, task.id);

  database.sqlite
    .prepare(
      `UPDATE task_runs
       SET progress_conversation_id = ?,
           progress_outcome_message_id = CASE
             WHEN progress_state IN ('completed', 'failed', 'cancelled', 'interrupted')
               THEN ?
             ELSE progress_outcome_message_id
           END,
           progress_revision = progress_revision + 1,
           progress_updated_at = ?
       WHERE id = (
         SELECT id FROM task_runs
         WHERE task_id = ?
         ORDER BY started_at DESC, rowid DESC LIMIT 1
       )`,
    )
    .run(conversationId, assistantMessageId, now, task.id);

  return conversationId;
}

function getForgeSkillInstructions(skillId: string | null | undefined): string {
  if (skillId !== "task-brief") {
    return "Answer the Owner clearly and concisely.";
  }

  return [
    "Produce a structured Task Brief using exactly these headings:",
    "Goal",
    "Current Situation",
    "Needed Information",
    "Suggested Steps",
    "Risks",
    "Next Action",
    "Keep it practical, concise, and suitable for Owner review.",
    "Do not claim that any external action was taken.",
  ].join("\n");
}

function getSourceChat(
  database: DatabaseHandle,
  sourceChatId: string | null | undefined,
  ownerId: string | null,
  modeId: string | null,
): { id: string; title: string } | null {
  if (!sourceChatId) return null;
  if (!ownerId) throw new Error("SOURCE_CHAT_NOT_FOUND");

  const conversation = database.sqlite
    .prepare(
      `SELECT id, title
       FROM ask_vaenyx_conversations
       WHERE id = ? AND owner_id = ? AND mode_id IS ?`,
    )
    .get(sourceChatId, ownerId, modeId) as { id: string; title: string } | undefined;

  if (!conversation) throw new Error("SOURCE_CHAT_NOT_FOUND");
  return conversation;
}

function toTask(row: TaskRow): Task {
  return {
    id: row.id,
    title: row.title,
    request: row.request,
    result: row.result,
    status: row.status,
    source: row.source,
    sourceAppId: row.source_app_id,
    sourceAppName: row.source_app_name,
    projectId: row.project_id,
    projectName: row.project_name,
    threadId: row.thread_id,
    threadStatus: row.thread_status,
    threadProjectId: row.thread_project_id,
    threadProjectName: row.thread_project_name,
    sourceChatId: row.source_chat_id,
    sourceChatTitle: row.source_chat_title,
    skillId: row.skill_id,
    skillName: row.skill_name,
    provider: row.provider,
    harness: row.harness,
    agent: row.agent,
    autonomyLevel: row.autonomy_level,
    memoryUsedCount: row.memory_used_count,
    createdAt: row.created_at,
    completedAt: row.completed_at,
    scheduleCadence: row.schedule_cadence,
    scheduleTime: row.schedule_time ?? null,
    scheduleDayOfWeek: row.schedule_day_of_week ?? null,
    scheduleDayOfMonth: row.schedule_day_of_month ?? null,
    nextRunAt: row.next_run_at,
    scheduleEnabled: row.schedule_enabled === 1,
    schedulePausedByArchive: row.schedule_paused_by_archive === 1,
    notifyOnChange: row.notify_on_change === 1,
    canResume: row.can_resume === 1,
    ...(row.latest_state && row.latest_updated
      ? {
          activity: {
            state: row.latest_state,
            currentStep: row.latest_step,
            updatedAt: row.latest_updated,
            outcomeMessageId: row.latest_outcome,
          },
        }
      : {}),
  };
}

export function listSkills(database: DatabaseHandle): Skill[] {
  return database.sqlite
    .prepare("SELECT id, name, description FROM skills ORDER BY name")
    .all() as Skill[];
}

function listTaskProjectMemories(
  database: DatabaseHandle,
  projectId: string,
  modeId: string | null,
): ReturnType<typeof listProjectMemories> {
  if (projectId === GENERAL_PROJECT_ID) {
    return [];
  }

  return listProjectMemories(database, projectId, modeId);
}

export function listTasks(
  database: DatabaseHandle,
  modeId: string | null = null,
): Task[] {
  // Sandbox filter (Custom Mode M2): tasks belong to the mode they were
  // created in; User Mode (null) sees only User-Mode tasks.
  const rows = database.sqlite
    .prepare(
      `SELECT tasks.*, projects.name AS project_name, skills.name AS skill_name,
              (tasks.status = 'failed' AND tasks.source = 'owner'
               AND tasks.agent = 'Vaenyx' AND latest.status = 'failed'
               AND latest.progress_state IN ('failed','interrupted')
               AND latest.discovery_json IS NOT NULL
               AND latest.checkpoint_project = tasks.project_id
               AND latest.checkpoint_mode IS tasks.mode_id) AS can_resume,
              latest.progress_state AS latest_state,
              latest.progress_current_step AS latest_step,
              COALESCE(latest.progress_updated_at, latest.started_at) AS latest_updated,
              latest.progress_outcome_message_id AS latest_outcome,
              app_profiles.name AS source_app_name,
              task_threads.id AS thread_id,
              task_threads.status AS thread_status,
              task_threads.project_id AS thread_project_id,
              thread_projects.name AS thread_project_name,
              task_threads.source_chat_id AS source_chat_id,
              source_chat.title AS source_chat_title
       FROM tasks
       JOIN projects ON projects.id = tasks.project_id
       LEFT JOIN task_runs AS latest ON latest.id = (
         SELECT r.id FROM task_runs AS r WHERE r.task_id = tasks.id
         ORDER BY r.started_at DESC, r.rowid DESC LIMIT 1
       )
       LEFT JOIN skills ON skills.id = tasks.skill_id
       LEFT JOIN app_profiles ON app_profiles.id = tasks.source_app_id
       LEFT JOIN vaenyx_threads AS task_threads
         ON task_threads.task_id = tasks.id AND task_threads.kind = 'task'
       LEFT JOIN projects AS thread_projects
         ON thread_projects.id = task_threads.project_id
       LEFT JOIN ask_vaenyx_conversations AS source_chat
         ON source_chat.id = task_threads.source_chat_id
       WHERE ((? IS NULL AND tasks.mode_id IS NULL) OR tasks.mode_id = ?)
       ORDER BY tasks.created_at DESC`,
    )
    .all(modeId, modeId) as unknown as TaskRow[];

  return rows.map(toTask);
}

// Stamp a just-created task with the session's mode (Custom Mode M2). A
// separate statement so the three create paths don't each grow a column.
export function stampTaskMode(
  database: DatabaseHandle,
  taskId: string,
  modeId: string | null,
): void {
  if (!modeId) return;
  database.sqlite
    .prepare("UPDATE tasks SET mode_id = ? WHERE id = ?")
    .run(modeId, taskId);
  database.sqlite
    .prepare(
      "UPDATE task_runs SET checkpoint_mode = ? WHERE task_id = ? AND status = 'running' AND checkpoint_mode IS NULL",
    )
    .run(modeId, taskId);
  database.sqlite
    .prepare("UPDATE vaenyx_threads SET mode_id = ? WHERE task_id = ?")
    .run(modeId, taskId);
}

export function createMockTask(
  database: DatabaseHandle,
  input: CreateTaskRequest,
  sourceApp: AppProfile | null = null,
  ownerId: string | null = null,
  modeId: string | null = null,
): Task {
  const project = database.sqlite
    .prepare("SELECT id, name FROM projects WHERE id = ?")
    .get(input.projectId) as { id: string; name: string } | undefined;

  if (!project) {
    throw new Error("PROJECT_NOT_FOUND");
  }

  const skill = input.skillId
    ? (database.sqlite
        .prepare("SELECT id, name FROM skills WHERE id = ?")
        .get(input.skillId) as { id: string; name: string } | undefined)
    : undefined;

  if (input.skillId && !skill) {
    throw new Error("SKILL_NOT_FOUND");
  }

  const request = input.request.trim();
  const id = randomUUID();
  const now = new Date().toISOString();
  const title = request.length > 64 ? `${request.slice(0, 61)}...` : request;
  const source = sourceApp ? "app" : "owner";
  const sourceChat = getSourceChat(
    database,
    input.sourceChatId ?? null,
    ownerId,
    modeId,
  );
  // App requests never read project memory (an App Profile has no project /
  // memory access); only the Owner's own tasks read memory.
  const memories = sourceApp
    ? []
    : listTaskProjectMemories(database, project.id, modeId);
  const result =
    skill?.id === "task-brief"
      ? createTaskBriefResult({
          memoryCount: memories.length,
          projectName: project.name,
          request,
          skillName: skill.name,
          sourceName: sourceApp?.name ?? "the Owner",
        })
      : [
          `Mock Vaenyx received your request from ${sourceApp?.name ?? "the Owner"} in the ${project.name} project.`,
          `It used ${skill?.name ?? "no selected skill"} with the Mock Harness and Mock Provider.`,
          "No external service, real AI provider, file, or tool was used.",
          memories.length > 0
            ? `It read ${memories.length} project ${memories.length === 1 ? "memory" : "memories"}: ${memories.map((memory) => memory.title).join(", ")}.`
            : "It used no project memory.",
          `Your request: ${request}`,
        ].join("\n\n");

  database.sqlite
    .prepare(
      `INSERT INTO tasks (
        id, title, request, result, status, source, project_id, skill_id,
        provider, harness, agent, autonomy_level, created_at, completed_at, source_app_id,
        memory_used_count
      ) VALUES (?, ?, ?, ?, 'completed', ?, ?, ?, 'mock-provider', 'mock-harness', 'Vaenyx', 0, ?, ?, ?, ?)`,
    )
    .run(
      id,
      title,
      request,
      result,
      source,
      project.id,
      skill?.id ?? null,
      now,
      now,
      sourceApp?.id ?? null,
      memories.length,
    );

  ensureTaskThread(database, {
    taskId: id,
    ownerId,
    title,
    projectId: project.id,
    sourceChatId: sourceChat?.id ?? null,
    createdAt: now,
    updatedAt: now,
  });
  stampTaskMode(database,id,modeId);

  return {
    id,
    title,
    request,
    result,
    status: "completed",
    source,
    sourceAppId: sourceApp?.id ?? null,
    sourceAppName: sourceApp?.name ?? null,
    projectId: project.id,
    projectName: project.name,
    threadId: id,
    threadStatus: "active",
    threadProjectId: project.id,
    threadProjectName: project.name,
    sourceChatId: sourceChat?.id ?? null,
    sourceChatTitle: sourceChat?.title ?? null,
    skillId: skill?.id ?? null,
    skillName: skill?.name ?? null,
    provider: "mock-provider",
    harness: "mock-harness",
    agent: "Vaenyx",
    autonomyLevel: 0,
    memoryUsedCount: memories.length,
    createdAt: now,
    completedAt: now,
    scheduleCadence: null,
    scheduleTime: null,
    scheduleDayOfWeek: null,
    scheduleDayOfMonth: null,
    nextRunAt: null,
    scheduleEnabled: false,
    schedulePausedByArchive: false,
  };
}

export async function createForgeTask(
  database: DatabaseHandle,
  input: CreateTaskRequest,
  ownerId: string | null = null,
  modeId: string | null = null,
): Promise<Task> {
  if (input.projectId !== "vaenyx") {
    throw new Error("FORGE_PROJECT_NOT_ALLOWED");
  }

  const project = database.sqlite
    .prepare("SELECT id, name FROM projects WHERE id = ?")
    .get(input.projectId) as { id: string; name: string } | undefined;
  const skill = input.skillId
    ? (database.sqlite
        .prepare("SELECT id, name FROM skills WHERE id = ?")
        .get(input.skillId) as { id: string; name: string } | undefined)
    : undefined;

  if (!project) throw new Error("PROJECT_NOT_FOUND");
  if (input.skillId && !skill) throw new Error("SKILL_NOT_FOUND");

  const request = input.request.trim();
  const id = randomUUID();
  const now = new Date().toISOString();
  const title = request.length > 64 ? `${request.slice(0, 61)}...` : request;
  const memories = listTaskProjectMemories(database, project.id, modeId);
  const sourceChat = getSourceChat(
    database,
    input.sourceChatId ?? null,
    ownerId,
    modeId,
  );

  database.sqlite
    .prepare(
      `INSERT INTO tasks (
        id, title, request, result, status, source, project_id, skill_id,
        provider, harness, agent, autonomy_level, created_at, completed_at,
        source_app_id, memory_used_count
      ) VALUES (?, ?, ?, '', 'running', 'owner', ?, ?,
        'openai-subscription-auth', 'codex-harness', 'Forge', 0, ?, NULL, NULL, ?)`,
    )
    .run(
      id,
      title,
      request,
      project.id,
      skill?.id ?? null,
      now,
      memories.length,
    );

  ensureTaskThread(database, {
    taskId: id,
    ownerId,
    title,
    projectId: project.id,
    sourceChatId: sourceChat?.id ?? null,
    createdAt: now,
    updatedAt: now,
  });
  stampTaskMode(database,id,modeId);

  const prompt = buildForgePrompt({
    request,
    skillName: skill?.name,
    skillId: skill?.id ?? null,
    memories,
  });

  // Run Forge in the background so the request returns immediately with a
  // "running" task; the result + final status are written on completion. If the
  // server restarts mid-run, reconcileInterruptedTasks() marks it failed.
  void executeTaskRun(database, id, "manual", (signal) =>
    runForgeReadOnly(prompt, signal),
  );

  return {
    id,
    title,
    request,
    result: "",
    status: "running",
    source: "owner",
    sourceAppId: null,
    sourceAppName: null,
    projectId: project.id,
    projectName: project.name,
    threadId: id,
    threadStatus: "active",
    threadProjectId: project.id,
    threadProjectName: project.name,
    sourceChatId: sourceChat?.id ?? null,
    sourceChatTitle: sourceChat?.title ?? null,
    skillId: skill?.id ?? null,
    skillName: skill?.name ?? null,
    provider: "openai-subscription-auth",
    harness: "codex-harness",
    agent: "Forge",
    autonomyLevel: 0,
    memoryUsedCount: memories.length,
    createdAt: now,
    completedAt: null,
    scheduleCadence: null,
    scheduleTime: null,
    scheduleDayOfWeek: null,
    scheduleDayOfMonth: null,
    nextRunAt: null,
    scheduleEnabled: false,
    schedulePausedByArchive: false,
  };
}

// A research task: a chat-style turn (with web search) that can be scheduled.
// Unlike Forge it has no repository, so it works in any project and produces an
// answer rather than a code review.
export function createResearchTask(
  database: DatabaseHandle,
  input: CreateTaskRequest,
  ownerId: string | null = null,
  modeId: string | null = null,
): Task {
  const project = database.sqlite
    .prepare("SELECT id, name FROM projects WHERE id = ?")
    .get(input.projectId) as { id: string; name: string } | undefined;
  const skill = input.skillId
    ? (database.sqlite
        .prepare("SELECT id, name FROM skills WHERE id = ?")
        .get(input.skillId) as { id: string; name: string } | undefined)
    : undefined;
  if (!project) throw new Error("PROJECT_NOT_FOUND");
  if (input.skillId && !skill) throw new Error("SKILL_NOT_FOUND");

  const request = input.request.trim();
  const id = randomUUID();
  const now = new Date().toISOString();
  // A supplied short title wins; deriving from the request is the fallback,
  // and for a long instruction it makes an unreadable header.
  const title =
    input.title?.trim() ||
    (request.length > 64 ? `${request.slice(0, 61)}...` : request);
  const memories = listTaskProjectMemories(database, project.id, modeId);
  const sourceChat = getSourceChat(
    database,
    input.sourceChatId ?? null,
    ownerId,
    modeId,
  );

  database.sqlite
    .prepare(
      `INSERT INTO tasks (
        id, title, request, result, status, source, project_id, skill_id,
        provider, harness, agent, autonomy_level, created_at, completed_at,
        source_app_id, memory_used_count
      ) VALUES (?, ?, ?, '', 'running', 'owner', ?, ?,
        'openai-subscription-auth', 'codex-harness', 'Vaenyx', 0, ?, NULL, NULL, ?)`,
    )
    .run(
      id,
      title,
      request,
      project.id,
      skill?.id ?? null,
      now,
      memories.length,
    );

  ensureTaskThread(database, {
    taskId: id,
    ownerId,
    title,
    projectId: project.id,
    sourceChatId: sourceChat?.id ?? null,
    createdAt: now,
    updatedAt: now,
  });
  stampTaskMode(database,id,modeId);

  const context = [
    buildResearchContext(memories),
    RUN_RESULT_INSTRUCTION,
    RUN_QUESTION_INSTRUCTION,
    STRUCTURED_QUESTION_PROTOCOL_INSTRUCTION,
  ]
    .filter(Boolean)
    .join("\n\n");
  void executeTaskRun(database, id, "manual", (signal, onTaskSearch) =>
    researchProvider(database, modeId)
      .sendChat([{ content: request, role: "owner" }], context, {
        signal,
        allowWeb: !capabilityRefusedBy(database, "web", modeId),
        onTaskSearch,
      })
      .then(taskAnswer),
  );

  return {
    id,
    title,
    request,
    result: "",
    status: "running",
    source: "owner",
    sourceAppId: null,
    sourceAppName: null,
    projectId: project.id,
    projectName: project.name,
    threadId: id,
    threadStatus: "active",
    threadProjectId: project.id,
    threadProjectName: project.name,
    sourceChatId: sourceChat?.id ?? null,
    sourceChatTitle: sourceChat?.title ?? null,
    skillId: skill?.id ?? null,
    skillName: skill?.name ?? null,
    provider: "openai-subscription-auth",
    harness: "codex-harness",
    agent: "Vaenyx",
    autonomyLevel: 0,
    memoryUsedCount: memories.length,
    createdAt: now,
    completedAt: null,
    scheduleCadence: null,
    scheduleTime: null,
    scheduleDayOfWeek: null,
    scheduleDayOfMonth: null,
    nextRunAt: null,
    scheduleEnabled: false,
    schedulePausedByArchive: false,
  };
}

// In-flight task executions, keyed by task id, so the Owner can cancel them.
const runningTasks = new Map<string, AbortController>();

/**
 * Replace the one durable snapshot only when the incoming revision is newer.
 * Providers never supply these strings: callers use short, reviewed status
 * copy, so chain-of-thought, stderr and secrets have no path into this row.
 */
export function advanceTaskRunProgress(
  database: DatabaseHandle,
  runId: string,
  revision: number,
  update: {
    state: TaskRunProgress["state"];
    currentStep: string | null;
    completedSteps: string[];
    statusText: string;
    finishedAt?: string | null;
    outcomeMessageId?: string | null;
    conversationId?: string | null;
  },
): TaskRunProgress | null {
  const now = new Date().toISOString();
  database.sqlite
    .prepare(
      `UPDATE task_runs
       SET progress_revision = ?, progress_state = ?,
           progress_current_step = ?, progress_completed_steps_json = ?,
           progress_status_text = ?, progress_updated_at = ?,
           finished_at = COALESCE(?, finished_at),
           progress_outcome_message_id = COALESCE(?, progress_outcome_message_id),
           progress_conversation_id = COALESCE(?, progress_conversation_id)
       WHERE id = ? AND progress_revision < ?`,
    )
    .run(
      Math.max(1, Math.trunc(revision)),
      update.state,
      update.currentStep
        ? safeProgressText(update.currentStep, "Working")
        : null,
      JSON.stringify(safeProgressSteps(update.completedSteps)),
      safeProgressText(update.statusText, "Progress updated."),
      now,
      update.finishedAt ?? null,
      update.outcomeMessageId ?? null,
      update.conversationId ?? null,
      runId,
      Math.max(1, Math.trunc(revision)),
    );
  const row = database.sqlite
    .prepare(
      `SELECT id, task_id, status, result, trigger, started_at, finished_at,
              progress_version, progress_revision, progress_state,
              progress_current_step, progress_completed_steps_json,
              progress_status_text, progress_conversation_id,
              progress_outcome_message_id, progress_updated_at
       FROM task_runs WHERE id = ?`,
    )
    .get(runId) as TaskRunRow | undefined;
  return row ? toTaskRunProgress(row) : null;
}

function assertTaskInMode(
  database: DatabaseHandle,
  taskId: string,
  modeId: string | null,
): void {
  const row = database.sqlite
    .prepare(
      `SELECT id FROM tasks
       WHERE id = ?
         AND ((? IS NULL AND mode_id IS NULL) OR mode_id = ?)`,
    )
    .get(taskId, modeId, modeId) as { id: string } | undefined;
  if (!row) throw new Error("TASK_NOT_FOUND");
}

export function getLatestTaskRunProgress(
  database: DatabaseHandle,
  taskId: string,
  modeId: string | null,
): TaskRunProgress | null {
  assertTaskInMode(database, taskId, modeId);
  const row = database.sqlite
    .prepare(
      `SELECT id, task_id, status, result, trigger, started_at, finished_at,
              progress_version, progress_revision, progress_state,
              progress_current_step, progress_completed_steps_json,
              progress_status_text, progress_conversation_id,
              progress_outcome_message_id, progress_updated_at
       FROM task_runs WHERE task_id = ?
       ORDER BY started_at DESC, rowid DESC LIMIT 1`,
    )
    .get(taskId) as TaskRunRow | undefined;
  return row ? toTaskRunProgress(row) : null;
}

// Every run's result also lands in the task's conversation as a new assistant
// message (Owner decision 2026-07-22): the task page reads like received
// deliveries — newest at the bottom — while History keeps the per-run copies.
// Only an already-seeded conversation is appended to; an unopened task seeds
// lazily with the latest result anyway, so nothing is shown twice.
function appendRunResultToConversation(
  database: DatabaseHandle,
  taskId: string,
  result: string,
  status: "completed" | "failed",
  finishedAt: string,
): { conversationId: string; messageId: string } | null {
  if (!result.trim()) return null;
  try {
    // The thread rises in the sidebar the moment a run lands, whether or not
    // its conversation was ever opened (Oskar, 2026-08-12: a scheduled task
    // that wrote today sat buried under yesterday's chats — this bump used to
    // live BEHIND the conversation-exists check, and an unopened task has no
    // conversation yet). The sidebar orders by exactly this column.
    database.sqlite
      .prepare(
        `UPDATE vaenyx_threads SET updated_at = ?
         WHERE task_id = ? AND kind = 'task'`,
      )
      .run(finishedAt, taskId);
    const row = database.sqlite
      .prepare(
        `SELECT conversation_id FROM vaenyx_threads
         WHERE task_id = ? AND kind = 'task' AND conversation_id IS NOT NULL`,
      )
      .get(taskId) as { conversation_id: string } | undefined;
    if (!row) return null;
    const messageId = randomUUID();
    database.sqlite
      .prepare(
        `INSERT INTO ask_vaenyx_messages (
          id, conversation_id, role, content, status, web_search_used, created_at
        ) VALUES (?, ?, 'assistant', ?, ?, 0, ?)`,
      )
      .run(messageId, row.conversation_id, result, status, finishedAt);
    database.sqlite
      .prepare(
        `UPDATE ask_vaenyx_conversations SET updated_at = ? WHERE id = ?`,
      )
      .run(finishedAt, row.conversation_id);
    return { conversationId: row.conversation_id, messageId };
  } catch {
    // Best-effort: a missed append never fails the run itself.
    return null;
  }
}

// Detached Forge run. Writes the final result/status when done. Errors become a
// "failed" task instead of a stuck "running" one. A DB-closed error (server
// stopping) is swallowed; reconcileInterruptedTasks() cleans up on next start.
function researchProvider(database: DatabaseHandle, modeId: string | null, schedule?: string) {
  if (modeId && database.sqlite.prepare("SELECT 1 FROM modes WHERE id=? AND local_only=1").get(modeId)) {
    const local = getModelRegistry().get("local");
    if (!local) throw new Error("MODE_LOCAL_ONLY_UNAVAILABLE");
    return local;
  }
  if (schedule && !modeId) return getJobProvider("scheduled", scheduledPair(database, schedule), schedule);
  return getJobProvider("manual");
}

function taskAnswer(reply: {answer: string; secondary?: boolean; model?: string}) {
  if (!reply.secondary) return reply.answer;
  const label = pushLanguage() === "zh" ? "备用" : "Secondary";
  return reply.answer + "\n\n" + label + (reply.model ? " · " + reply.model : "");
}

async function executeTaskRun(
  database: DatabaseHandle,
  id: string,
  trigger: "manual" | "schedule",
  run: (
    signal: AbortSignal,
    onTaskSearch: (results?: unknown) => void,
  ) => Promise<string>,
  resume?: Discovery,
): Promise<void> {
  // Each execution is a durable run; the task keeps the latest result/status.
  const runId = randomUUID();
  const startedAt = new Date().toISOString();
  try {
    database.sqlite
      .prepare(
        `INSERT INTO task_runs (
           id, task_id, status, result, trigger, started_at, finished_at,
           progress_version, progress_revision, progress_state,
           progress_current_step, progress_completed_steps_json,
           progress_status_text, progress_conversation_id,
           progress_outcome_message_id, progress_updated_at,
           checkpoint_project, checkpoint_mode, discovery_json, resumed_from
         ) VALUES (
           ?, ?, 'running', '', ?, ?, NULL,
           1, 1, 'queued', 'Preparing task', '[]', 'Queued to start.', ?, NULL, ?,
           (SELECT project_id FROM tasks WHERE id = ?),
           (SELECT mode_id FROM tasks WHERE id = ?), ?, ?
         )`,
      )
      .run(
        runId,
        id,
        trigger,
        startedAt,
        taskConversationId(database, id),
        startedAt,
        id,
        id,
        resume ? JSON.stringify(resume.leads) : null,
        resume?.id ?? null,
      );
    advanceTaskRunProgress(database, runId, 2, {
      state: "running",
      currentStep: resume
        ? "Continuing from saved search leads"
        : "Working on your task",
      completedSteps: ["Started"],
      statusText: "Task is running.",
    });
  } catch {
    // Never dispatch untracked work when persistence has failed.
    try {
      const at = new Date().toISOString();
      const failure =
        "Task could not save its progress. No model call was made.";
      database.sqlite
        .prepare(
          `UPDATE task_runs SET status = 'failed', result = ?, finished_at = ?,
         progress_state = 'failed', progress_status_text = ?, progress_current_step = NULL,
         progress_revision = progress_revision + 1, progress_updated_at = ?
         WHERE id = ? AND status = 'running'`,
        )
        .run(failure, at, failure, at, runId);
      database.sqlite
        .prepare(
          "UPDATE tasks SET status='failed', result=?, completed_at=? WHERE id=? AND status='running'",
        )
        .run(failure, at, id);
    } catch {
      // A closed database is reconciled on the next startup.
    }
    return;
  }

  const controller = new AbortController();
  runningTasks.set(id, controller);

  let revision = 2;
  let searches = 0;
  let leads = resume?.leads ?? [];
  const onSearch = (results?: unknown) => {
    if (controller.signal.aborted || runningTasks.get(id) !== controller)
      return;
    searches++;
    try {
      const next = collectDiscovery(leads, results);
      if (next.length && JSON.stringify(next) !== JSON.stringify(leads)) {
        database.sqlite
          .prepare(
            "UPDATE task_runs SET discovery_json = ? WHERE id = ? AND status = 'running'",
          )
          .run(JSON.stringify(next), runId);
        leads = next;
      }
      if (revision >= TERMINAL_PROGRESS_REVISION - 2) return;
      advanceTaskRunProgress(database, runId, ++revision, {
        state: "running",
        currentStep: "Search events: " + searches,
        completedSteps: ["Started"],
        statusText: "Research in progress.",
      });
    } catch {
      // A late event during database shutdown cannot change the outcome.
    }
  };
  let result: string;
  let status: "completed" | "failed";
  try {
    result = await run(controller.signal, onSearch);
    status = "completed";
  } catch (error) {
    // An unexpected tool item may already have run. Never replay it.
    result = ownerSafeErrorText(
      error,
      trigger === "schedule" ? "scheduled-run" : "model-response",
      pushLanguage(),
    ).text;
    status = "failed";
  } finally {
    if (runningTasks.get(id) === controller) runningTasks.delete(id);
  }

  await finishTaskRun(database, id, runId, trigger, result, status);
}

// Record the outcome and, for a scheduled run, tell the Owner's devices.
function finishTaskRun(
  database: DatabaseHandle,
  id: string,
  runId: string,
  trigger: "manual" | "schedule",
  rawResult: string,
  status: "completed" | "failed",
): Promise<void> {
  const finishedAt = new Date().toISOString();
  // H-013 addendum: a finished run may end by asking the Owner one structured
  // question. The stored result is the readable text (question included as
  // plain options), and the run then waits for the Owner's answer.
  const question =
    status === "completed" ? extractStructuredQuestion(rawResult) : null;
  let result = question?.draft ? question.content : rawResult;
  let waiting = false;
  try {
    const current = database.sqlite
      .prepare(
        "SELECT progress_state, progress_revision, discovery_json FROM task_runs WHERE id = ? AND status = 'running'",
      )
      .get(runId) as
      | {
          progress_state: TaskRunProgress["state"];
          progress_revision: number;
          discovery_json: string | null;
        }
      | undefined;
    if (!current || current.progress_state === "cancelled")
      return Promise.resolve();
    if (status === "failed") {
      result = partialResult(
        rawResult,
        current.discovery_json,
        pushLanguage() === "zh",
      );
    }
    const unchanged =
      status === "completed" &&
      trigger === "schedule" &&
      !question?.draft &&
      unchangedMonitor(database, id, runId, result);
    const terminalRevision = Math.max(
      TERMINAL_PROGRESS_REVISION,
      (current?.progress_revision ?? 0) + 1,
    );

    const progressState = status === "completed" ? "completed" : "failed";
    const completedSteps =
      status === "completed"
        ? ["Started", "Worked on task", "Result saved"]
        : ["Started"];
    const statusText = unchanged
      ? "No change. Saved to history without a notification."
      : status === "completed"
        ? "Task completed. The result is ready."
        : "Task failed. Review the safe error and retry when ready.";

    database.sqlite.exec("BEGIN IMMEDIATE");
    try {
      database.sqlite
        .prepare(
          `UPDATE task_runs
           SET status = ?, result = ?, finished_at = ?,
               unchanged = ?, discovery_json = CASE WHEN ? = 'failed' THEN discovery_json ELSE NULL END,
               progress_revision = ?, progress_state = ?,
               progress_current_step = NULL,
               progress_completed_steps_json = ?,
               progress_status_text = ?, progress_updated_at = ?
           WHERE id = ? AND progress_state != 'cancelled'`,
        )
        .run(
          status,
          result,
          finishedAt,
          unchanged ? 1 : 0,
          status,
          terminalRevision,
          progressState,
          JSON.stringify(completedSteps),
          statusText,
          finishedAt,
          runId,
        );
      database.sqlite
        .prepare(
          `UPDATE tasks SET result = ?, status = ?, completed_at = ? WHERE id = ?`,
        )
        .run(result, status, finishedAt, id);
      database.sqlite.exec("COMMIT");
    } catch (error) {
      database.sqlite.exec("ROLLBACK");
      throw error;
    }

    if (unchanged) return Promise.resolve();
    let outcome = appendRunResultToConversation(
      database,
      id,
      result,
      status,
      finishedAt,
    );
    if (question?.draft) {
      // An unopened task has no Conversation yet; the question needs one.
      outcome ??= seedRunConversation(database, id, runId);
      waiting = Boolean(
        outcome &&
        askRunQuestion(database, runId, outcome, question.draft, finishedAt),
      );
    }
    if (outcome && !waiting) {
      advanceTaskRunProgress(database, runId, terminalRevision + 1, {
        state: progressState,
        currentStep: null,
        completedSteps,
        statusText,
        finishedAt,
        conversationId: outcome.conversationId,
        outcomeMessageId: outcome.messageId,
      });
    }
    // Scheduled runs notify subscribed devices — but only if the result stays
    // unseen for ~30s (a device viewing the app counts as seen; see
    // schedulePresenceAwarePush). Manual runs never push: the Owner just
    // pressed the button and is looking at the task.
    if (
      trigger === "schedule" &&
      scheduledResultStillNotifiable(database, id)
    ) {
      const titleRow = database.sqlite
        .prepare("SELECT title, mode_id FROM tasks WHERE id = ?")
        .get(id) as { title: string; mode_id: string | null } | undefined;
      // In the app's language, not English under a Chinese title (Oskar,
      // 2026-08-22: 改成跟 app 语言走).
      const zh = pushLanguage() === "zh";
      const safeCode = result.match(/VX-[A-Z-]+/)?.[0] ?? "VX-REQUEST";
      schedulePresenceAwarePush(
        database,
        {
          title: titleRow?.title ?? (zh ? "Vaenyx 任务" : "Vaenyx task"),
          body: waiting
            ? zh
              ? "Vaenyx 有个问题要问你,回答后继续。"
              : "Vaenyx has a question for you. Answer it to continue."
            : status === "completed"
              ? zh
                ? "有新结果了。"
                : "New result is ready."
              : zh
                ? `这次定时运行失败了(${safeCode})。打开这项任务查看原因并点重试。`
                : `The scheduled run failed (${safeCode}). Open this task for the safe reason and press Retry.`,
          // Open the task itself, not the home screen: a notification that
          // announces a result should land on that result.
          url: `/?task=${encodeURIComponent(id)}`,
        },
        "scheduled",
        // Only the devices in the mode this task belongs to (Oskar,
        // 2026-08-30): a kid-mode task's result must not buzz the Owner's
        // phone, and an Owner task must not buzz the kid's.
        { modeId: titleRow?.mode_id ?? null },
        {
          key: `scheduled-task:${id}`,
          shouldSend: () => scheduledResultStillNotifiable(database, id),
          suppressedReason:
            "the scheduled Conversation was archived before the notification was sent.",
        },
      );
    }
  } catch {
    // Server shutting down (database closed); reconcile handles it next start.
  }
  return Promise.resolve();
}

// The Conversation for a run whose task was never opened: seeded the ordinary
// way, with this run's result as its assistant message.
function seedRunConversation(
  database: DatabaseHandle,
  taskId: string,
  runId: string,
): { conversationId: string; messageId: string } | null {
  try {
    const thread = database.sqlite
      .prepare(
        `SELECT owner_id FROM vaenyx_threads WHERE task_id = ? AND kind = 'task'`,
      )
      .get(taskId) as { owner_id: string } | undefined;
    if (!thread) return null;
    const conversationId = ensureTaskConversation(
      database,
      taskId,
      thread.owner_id,
    );
    const run = database.sqlite
      .prepare("SELECT progress_outcome_message_id FROM task_runs WHERE id = ?")
      .get(runId) as { progress_outcome_message_id: string | null } | undefined;
    return run?.progress_outcome_message_id
      ? { conversationId, messageId: run.progress_outcome_message_id }
      : null;
  } catch {
    return null;
  }
}

// Register the run's question on its outcome message and mark it waiting, in
// one transaction. False when the Conversation already holds the maximum open
// questions; the run then completes with the question as plain text.
function askRunQuestion(
  database: DatabaseHandle,
  runId: string,
  outcome: { conversationId: string; messageId: string },
  draft: StructuredQuestionDraft,
  now: string,
): boolean {
  if (!structuredQuestionAllowance(database, outcome.conversationId).allowed) {
    return false;
  }
  database.sqlite.exec("BEGIN IMMEDIATE");
  try {
    insertStructuredQuestion(database, {
      id: randomUUID(),
      conversationId: outcome.conversationId,
      assistantMessageId: outcome.messageId,
      draft,
      loopDepth: 1,
      createdAt: now,
    });
    markRunWaitingForOwner(
      database,
      runId,
      outcome.conversationId,
      outcome.messageId,
      now,
    );
    database.sqlite.exec("COMMIT");
    return true;
  } catch {
    try {
      database.sqlite.exec("ROLLBACK");
    } catch {
      // Preserve the original failure.
    }
    return false;
  }
}

function scheduledResultStillNotifiable(
  database: DatabaseHandle,
  taskId: string,
): boolean {
  const row = database.sqlite
    .prepare(
      `SELECT tasks.schedule_paused_by_archive,
              task_threads.status AS thread_status
       FROM tasks
       LEFT JOIN vaenyx_threads AS task_threads
         ON task_threads.task_id = tasks.id
        AND task_threads.kind = 'task'
       WHERE tasks.id = ?`,
    )
    .get(taskId) as
    | {
        schedule_paused_by_archive: number;
        thread_status: "active" | "pinned" | "archived" | null;
      }
    | undefined;

  return (
    row?.schedule_paused_by_archive === 0 &&
    (row.thread_status === "active" || row.thread_status === "pinned")
  );
}

// On startup, any task left "running" was interrupted by a restart/crash. Mark
// it failed so it is no longer stuck and the Owner can retry it.
export function reconcileInterruptedTasks(database: DatabaseHandle): number {
  // A run resumed by an answer whose reply the restart cut off. Runs still
  // waiting for the Owner are untouched: their question is still open.
  reconcileAnsweredRuns(database);
  const interrupted = database.sqlite
    .prepare("SELECT COUNT(*) AS total FROM tasks WHERE status = 'running'")
    .get() as { total: number };
  if (interrupted.total === 0) return 0;
  const now = new Date().toISOString();
  const message = ownerSafeErrorText(
    new Error("TASK_INTERRUPTED_BY_RESTART"),
    "scheduled-run",
    pushLanguage(),
  ).text;

  database.sqlite.exec("SAVEPOINT reconcile_task_checkpoints");
  try {
    const pending = database.sqlite
      .prepare(
        `SELECT id, discovery_json FROM task_runs
       WHERE status = 'running' AND discovery_json IS NOT NULL`,
      )
      .all() as { id: string; discovery_json: string }[];
    for (const row of pending) {
      database.sqlite
        .prepare(
          "UPDATE task_runs SET result = ? WHERE id = ? AND status = 'running'",
        )
        .run(
          partialResult(message, row.discovery_json, pushLanguage() === "zh"),
          row.id,
        );
    }
    database.sqlite
      .prepare(
        `UPDATE task_runs
       SET status = 'failed', finished_at = ?,
           result = CASE WHEN result = '' THEN ? ELSE result END,
           progress_revision = CASE
             WHEN progress_revision < ? THEN ? ELSE progress_revision + 1 END,
           progress_state = 'interrupted', progress_current_step = NULL,
           progress_completed_steps_json = '["Started"]',
           progress_status_text = 'Task was interrupted by a restart. Retry when ready.',
           progress_updated_at = ?
       WHERE status = 'running'`,
      )
      .run(
        now,
        message,
        TERMINAL_PROGRESS_REVISION,
        TERMINAL_PROGRESS_REVISION,
        now,
      );

    const result = database.sqlite
      .prepare(
        `UPDATE tasks
       SET status = 'failed',
           completed_at = ?,
           result = COALESCE((
             SELECT result FROM task_runs
             WHERE task_id = tasks.id AND progress_state = 'interrupted'
               AND finished_at = ? AND discovery_json IS NOT NULL
             ORDER BY started_at DESC, rowid DESC LIMIT 1
           ), NULLIF(result, ''), ?)
       WHERE status = 'running'`,
      )
      .run(now, now, message);
    database.sqlite.exec("RELEASE reconcile_task_checkpoints");
    return Number(result.changes ?? 0);
  } catch (error) {
    database.sqlite.exec(
      "ROLLBACK TO reconcile_task_checkpoints; RELEASE reconcile_task_checkpoints",
    );
    throw error;
  }
}

function buildForgePrompt(args: {
  request: string;
  skillName?: string;
  skillId: string | null;
  memories: ReturnType<typeof listTaskProjectMemories>;
}): string {
  const memoryContext =
    args.memories.length === 0
      ? "No Vaenyx project memories were supplied."
      : args.memories
          .map((memory) => `Memory: ${memory.title}\n${memory.content}`)
          .join("\n\n");
  return [
    "Answer the Owner's request by inspecting only the current Vaenyx repository.",
    "This is a read-only task. Do not modify files, use network tools, or request elevated permissions.",
    `Selected skill: ${args.skillName ?? "Forge Read-only Review"}.`,
    getForgeSkillInstructions(args.skillId),
    memoryContext,
    `Owner request: ${args.request}`,
  ].join("\n\n");
}

type Cadence = "hourly" | "daily" | "weekly" | "monthly";

interface ScheduleSpec {
  cadence: Cadence;
  time: string | null; // "HH:MM" local
  dayOfWeek: number | null; // 0-6 (Sun-Sat), weekly
  dayOfMonth: number | null; // 1-31, monthly
}

function parseTimeOfDay(time: string | null): {
  hours: number;
  minutes: number;
} {
  if (!time) return { hours: 9, minutes: 0 };
  const [rawH, rawM] = time.split(":");
  const hours = Number.parseInt(rawH ?? "", 10);
  const minutes = Number.parseInt(rawM ?? "", 10);
  return {
    hours: Number.isInteger(hours) && hours >= 0 && hours <= 23 ? hours : 9,
    minutes:
      Number.isInteger(minutes) && minutes >= 0 && minutes <= 59 ? minutes : 0,
  };
}

// Next run timestamp (ISO) at or after `from`, in the server's local time zone.
// hourly = +1h (time/day ignored); daily/weekly/monthly land on the chosen time
// (and weekday / day-of-month), rolling forward to the next match.
export function computeNextRun(spec: ScheduleSpec, from: number): string {
  if (spec.cadence === "hourly") {
    return new Date(from + 60 * 60 * 1000).toISOString();
  }

  const { hours, minutes } = parseTimeOfDay(spec.time);
  const next = new Date(from);
  next.setHours(hours, minutes, 0, 0);

  if (spec.cadence === "daily") {
    if (next.getTime() <= from) next.setDate(next.getDate() + 1);
    return next.toISOString();
  }

  if (spec.cadence === "weekly") {
    const target =
      spec.dayOfWeek != null && spec.dayOfWeek >= 0 && spec.dayOfWeek <= 6
        ? spec.dayOfWeek
        : next.getDay();
    let delta = (target - next.getDay() + 7) % 7;
    if (delta === 0 && next.getTime() <= from) delta = 7;
    next.setDate(next.getDate() + delta);
    return next.toISOString();
  }

  // monthly
  const dom =
    spec.dayOfMonth != null && spec.dayOfMonth >= 1 ? spec.dayOfMonth : 1;
  const clampToMonth = (date: Date): void => {
    const lastDay = new Date(
      date.getFullYear(),
      date.getMonth() + 1,
      0,
    ).getDate();
    date.setDate(Math.min(dom, lastDay));
  };
  clampToMonth(next);
  if (next.getTime() <= from) {
    next.setDate(1);
    next.setMonth(next.getMonth() + 1);
    clampToMonth(next);
  }
  return next.toISOString();
}

// Owner sets/clears a task's schedule. Off by default; enabling a cadence is the
// Owner's explicit approval for the task to re-run on its own. Only read-only
// Forge (Vaenyx repo) tasks actually execute on a schedule today, so a scheduled
// run produces information and never acts outside the repo (autonomyLevel 0).
export function setTaskSchedule(
  database: DatabaseHandle,
  taskId: string,
  input: SetTaskScheduleRequest,
  modeId?: string | null,
): Task {
  if (modeId !== undefined) assertTaskInMode(database, taskId, modeId);
  const existing = database.sqlite
    .prepare(
      `SELECT tasks.id, tasks.mode_id,
              tasks.schedule_cadence, tasks.schedule_time, tasks.schedule_day_of_week,
              tasks.schedule_day_of_month, tasks.schedule_enabled,
              task_threads.status AS thread_status
       FROM tasks
       LEFT JOIN vaenyx_threads AS task_threads
         ON task_threads.task_id = tasks.id
        AND task_threads.kind = 'task'
       WHERE tasks.id = ?`,
    )
    .get(taskId) as
    | {
        id: string;
        mode_id: string | null;
        schedule_cadence: string | null;
        schedule_time: string | null;
        schedule_day_of_week: number | null;
        schedule_day_of_month: number | null;
        schedule_enabled: number;
        thread_status: "active" | "pinned" | "archived" | null;
      }
    | undefined;
  if (!existing) throw new Error("TASK_NOT_FOUND");

  const enabled = input.enabled && input.cadence !== null;
  if (enabled && existing.thread_status === "archived") {
    throw new Error("TASK_THREAD_ARCHIVED");
  }
  const time = input.time ?? null;
  const dayOfWeek = input.dayOfWeek ?? null;
  const dayOfMonth = input.dayOfMonth ?? null;
  // A notification-only toggle must not move the next run or skip one
  // already due. Archive pause state belongs to the schedule itself.
  if (input.notifyOnChange !== undefined && existing.schedule_cadence === input.cadence &&
      existing.schedule_time === time && existing.schedule_day_of_week === dayOfWeek &&
      existing.schedule_day_of_month === dayOfMonth && existing.schedule_enabled === Number(enabled)) {
    database.sqlite.prepare("UPDATE tasks SET notify_on_change = ? WHERE id = ?")
      .run(Number(input.notifyOnChange), taskId);
    const task = listTasks(database, existing.mode_id).find(row => row.id === taskId);
    if (!task) throw new Error("TASK_NOT_FOUND");
    return task;
  }
  const nextRunAt =
    enabled && input.cadence
      ? computeNextRun(
          { cadence: input.cadence, time, dayOfWeek, dayOfMonth },
          Date.now(),
        )
      : null;

  database.sqlite
    .prepare(
      `UPDATE tasks
       SET schedule_cadence = ?, schedule_time = ?, schedule_day_of_week = ?,
           schedule_day_of_month = ?, schedule_enabled = ?, next_run_at = ?,
           notify_on_change = COALESCE(?, notify_on_change), schedule_paused_by_archive = 0
       WHERE id = ?`,
    )
    .run(
      input.cadence,
      time,
      dayOfWeek,
      dayOfMonth,
      enabled ? 1 : 0,
      nextRunAt,
      input.notifyOnChange === undefined ? null : Number(input.notifyOnChange),
      taskId,
    );

  if (input.cadence) freezeSchedules(database, "schedule-" + taskId);
  const updated = listTasks(database, existing.mode_id).find(
    (task) => task.id === taskId,
  );
  if (!updated) throw new Error("TASK_NOT_FOUND");
  return updated;
}

function buildResearchContext(
  memories: ReturnType<typeof listTaskProjectMemories>,
): string | undefined {
  if (memories.length === 0) return undefined;
  return memories
    .map((memory) => `Memory: ${memory.title}\n${memory.content}`)
    .join("\n\n");
}

// A run must hand back the finished, ready-to-read deliverable — without this
// the model tends to return a thin recap (~300 chars) instead of the thing the
// Owner actually wants to read.
// "Not an acknowledgement" is in here because it happened, twice: with the
// tuning discussion in view, the model read the run as "the Owner restated
// their preferences" and replied 收到/明白 + a bullet list of the rules —
// a receipt where the newspaper should be (Oskar, 2026-07-27).
const RUN_RESULT_INSTRUCTION =
  "This is a background run of a saved task, executing NOW. Produce the complete, ready-to-read deliverable itself — organized for reading, with source links where relevant. Never reply with an acknowledgement, a confirmation of rules, a restatement of preferences, or a plan: if you find yourself writing '收到', '明白', 'Understood' or listing the task's own settings, stop and produce the actual result instead.";

// How many past deliveries the next run is told about, and how much of each.
// Five days of a daily task is enough for it to see its own habits; more than
// that costs tokens to say the same thing.
const DELIVERED_RUNS_IN_CONTEXT = 5;
const DELIVERED_RUN_EXCERPT = 1200;

function recentCompletedRuns(
  database: DatabaseHandle,
  taskId: string,
  limit: number,
): { result: string; finished_at: string }[] {
  return database.sqlite
    .prepare(
      `SELECT result, finished_at FROM task_runs
       WHERE task_id = ? AND status = 'completed' AND result != ''
       ORDER BY finished_at DESC
       LIMIT ?`,
    )
    .all(taskId, limit) as { result: string; finished_at: string }[];
}

// What a recurring task has ALREADY given the Owner — and the standing order
// not to give it again.
//
// This block exists because of the opposite mistake. Every run used to be
// handed its own previous outputs inside the "honor any format, scope or
// preference agreed there" transcript, which is the strongest possible
// instruction to produce that same thing once more: a daily news task spent
// each morning re-reporting the previous morning, from the same handful of
// sources (Oskar, 2026-08-07 — "每天推送的都是类似的新闻,广度不够"). The
// format was never the problem; treating delivered CONTENT as a template was.
function buildDeliveredContext(
  database: DatabaseHandle,
  taskId: string,
): string | undefined {
  const runs = recentCompletedRuns(database, taskId, DELIVERED_RUNS_IN_CONTEXT);
  if (runs.length === 0) return undefined;
  const delivered = runs
    .map(
      (run) =>
        `--- already delivered ${run.finished_at} ---\n${run.result.slice(0, DELIVERED_RUN_EXCERPT)}`,
    )
    .join("\n\n");
  return [
    `This task has run before. The Owner has ALREADY READ everything below, so this run's job is what they do not have yet.`,
    `- Do not deliver an item that already appears below. If one of them has materially changed, lead with WHAT CHANGED and say so — never restate it as though it were new.`,
    `- Widen the net on purpose: sources, subtopics and angles the runs below never touched. Returning to the same few sources every run is exactly the failure this instruction exists to prevent.`,
    `- Prefer what is genuinely new since ${runs[0]?.finished_at ?? "the last run"}.`,
    `- If there is honestly nothing new worth their time, say so in one line. Padding with what they have already read is worse than a short answer.`,
    `The FORMAT and scope of the runs below are settled — keep them. It is the CONTENT that has to be new.`,
    delivered,
  ].join("\n");
}

function buildTaskConversationContext(
  database: DatabaseHandle,
  taskId: string,
): string | undefined {
  const row = database.sqlite
    .prepare(
      `SELECT conversation_id FROM vaenyx_threads
       WHERE task_id = ? AND kind = 'task' AND conversation_id IS NOT NULL`,
    )
    .get(taskId) as { conversation_id: string } | undefined;
  if (!row) return undefined;
  const messages = database.sqlite
    .prepare(
      `SELECT role, content FROM ask_vaenyx_messages
       WHERE conversation_id = ? AND status != 'failed'
       ORDER BY created_at DESC
       LIMIT 10`,
    )
    .all(row.conversation_id) as { role: string; content: string }[];
  // Past run results are posted into this same conversation, so without this
  // they would arrive here too — under the "honor this" framing that
  // buildDeliveredContext exists to undo. A wider net than the digest itself,
  // so an older delivery still sitting in the window is caught as well.
  const deliveredBefore = new Set(
    recentCompletedRuns(database, taskId, 40).map((run) => run.result),
  );
  const discussion = messages.filter(
    (message) =>
      message.role === "owner" || !deliveredBefore.has(message.content),
  );
  if (discussion.length === 0) return undefined;
  const transcript = discussion
    .reverse()
    .map(
      (message) =>
        `${message.role === "owner" ? "Owner" : "Vaenyx"}: ${message.content.slice(0, 1500)}`,
    )
    .join("\n");
  return `The Owner and Vaenyx have discussed this task before. Honor any format, scope or preference agreed there — but that discussion is FINISHED SETTINGS, not the current request. Do not reply to it and do not confirm it; apply it silently to this run's deliverable:\n${transcript}`;
}

// Re-run a codex-harness task by id: Forge (read-only repo) or Vaenyx research
// (web-search chat). Rebuilds inputs from the stored request, marks it running,
// and executes in the background. Shared by the scheduler and manual retry.
function runTaskById(
  database: DatabaseHandle,
  taskId: string,
  trigger: "manual" | "schedule",
): boolean {
  const scheduleFence =
    trigger === "schedule"
      ? ` AND tasks.schedule_enabled = 1
          AND NOT EXISTS (
            SELECT 1 FROM vaenyx_threads
            WHERE vaenyx_threads.task_id = tasks.id
              AND vaenyx_threads.kind = 'task'
              AND vaenyx_threads.status = 'archived'
          )`
      : "";
  const task = database.sqlite
    .prepare(
      `SELECT tasks.id, tasks.request, tasks.skill_id, tasks.project_id,
              tasks.agent, tasks.mode_id, tasks.notify_on_change
       FROM tasks
       WHERE tasks.id = ?
         AND tasks.harness = 'codex-harness'${scheduleFence}`,
    )
    .get(taskId) as
    | {
        id: string;
        request: string;
        skill_id: string | null;
        project_id: string;
        mode_id: string | null;
        agent: "Vaenyx" | "Forge";
        notify_on_change: number;
      }
    | undefined;
  if (!task) return false;

  const memories = listTaskProjectMemories(database, task.project_id, task.mode_id);
  const resume =
    trigger === "manual" ? checkpointForRetry(database, taskId) : undefined;
  let run: (
    signal: AbortSignal,
    onTaskSearch: (results?: unknown) => void,
  ) => Promise<string>;
  if (task.agent === "Forge") {
    const skill = task.skill_id
      ? (database.sqlite
          .prepare("SELECT id, name FROM skills WHERE id = ?")
          .get(task.skill_id) as { id: string; name: string } | undefined)
      : undefined;
    const prompt = buildForgePrompt({
      request: task.request,
      skillName: skill?.name,
      skillId: skill?.id ?? null,
      memories,
    });
    run = (signal) => runForgeReadOnly(prompt, signal);
  } else {
    const context = [
      buildResearchContext(memories),
      buildTaskConversationContext(database, task.id),
      task.notify_on_change && trigger === "schedule"
        ? MONITOR_INSTRUCTION
        : buildDeliveredContext(database, task.id),
      continuationContext(resume),
      RUN_RESULT_INSTRUCTION,
      RUN_QUESTION_INSTRUCTION,
      STRUCTURED_QUESTION_PROTOCOL_INSTRUCTION,
    ]
      .filter(Boolean)
      .join("\n\n");
    run = (signal, onTaskSearch) =>
      researchProvider(database, task.mode_id, trigger === "schedule" ? "schedule-" + taskId : undefined)
        .sendChat([{ content: task.request, role: "owner" }], context, {
          signal,
          allowWeb: !capabilityRefusedBy(database, "web", task.mode_id),
          onTaskSearch,
        })
        .then(taskAnswer);
  }

  const started = database.sqlite
    .prepare(
      `UPDATE tasks
       SET status = 'running', result = '', completed_at = NULL
       WHERE id = ?
         AND status != 'running'${scheduleFence}`,
    )
    .run(taskId);
  if (started.changes === 0) return false;
  void executeTaskRun(database, taskId, trigger, run, resume);
  return true;
}

// The scheduler tick: run every enabled task whose next run is due. Skips tasks
// already running, atomically claims the due timestamp, queues the next run,
// and records each as a scheduled run. The optional hook is a deterministic
// test seam for "Archive wins after polling but before claim".
export function runDueTasks(
  database: DatabaseHandle,
  beforeClaim?: (taskId: string) => void,
): number {
  const now = Date.now();
  const dueAt = new Date(now).toISOString();
  const dueRows = database.sqlite
    .prepare(
      `SELECT tasks.id, tasks.schedule_cadence, tasks.schedule_time,
              tasks.schedule_day_of_week, tasks.schedule_day_of_month,
              tasks.next_run_at
       FROM tasks
       WHERE tasks.schedule_enabled = 1
         AND tasks.status != 'running'
         AND COALESCE((SELECT progress_state FROM task_runs WHERE task_id = tasks.id
                       ORDER BY started_at DESC, rowid DESC LIMIT 1), '')
             NOT IN ('waiting_for_owner', 'queued', 'running')
         AND tasks.harness = 'codex-harness'
         AND tasks.next_run_at IS NOT NULL
         AND tasks.next_run_at <= ?
         AND NOT EXISTS (
           SELECT 1 FROM vaenyx_threads
           WHERE vaenyx_threads.task_id = tasks.id
             AND vaenyx_threads.kind = 'task'
             AND vaenyx_threads.status = 'archived'
         )`,
    )
    .all(dueAt) as {
    id: string;
    schedule_cadence: Cadence | null;
    schedule_time: string | null;
    schedule_day_of_week: number | null;
    schedule_day_of_month: number | null;
    next_run_at: string;
  }[];

  let launched = 0;
  for (const due of dueRows) {
    beforeClaim?.(due.id);
    const successor = due.schedule_cadence
      ? computeNextRun(
          {
            cadence: due.schedule_cadence,
            time: due.schedule_time,
            dayOfWeek: due.schedule_day_of_week,
            dayOfMonth: due.schedule_day_of_month,
          },
          now,
        )
      : null;
    // The original due timestamp is the claim token. A competing scheduler,
    // or Archive's transaction, changes it first and makes this UPDATE a no-op.
    const claim = database.sqlite
      .prepare(
        `UPDATE tasks
         SET next_run_at = ?
         WHERE id = ?
           AND schedule_enabled = 1
           AND status != 'running'
           AND COALESCE((SELECT progress_state FROM task_runs WHERE task_id = tasks.id
                         ORDER BY started_at DESC, rowid DESC LIMIT 1), '')
               NOT IN ('waiting_for_owner', 'queued', 'running')
           AND harness = 'codex-harness'
           AND next_run_at = ?
           AND next_run_at <= ?
           AND NOT EXISTS (
             SELECT 1 FROM vaenyx_threads
             WHERE vaenyx_threads.task_id = tasks.id
               AND vaenyx_threads.kind = 'task'
               AND vaenyx_threads.status = 'archived'
           )`,
      )
      .run(successor, due.id, due.next_run_at, dueAt);
    if (claim.changes === 0) continue;
    if (runTaskById(database, due.id, "schedule")) launched += 1;
  }

  return launched;
}

// Manually re-run a failed/completed Forge task. Returns the now-running task.
export function retryTask(
  database: DatabaseHandle,
  taskId: string,
  modeId?: string | null,
): Task {
  if (modeId !== undefined) assertTaskInMode(database, taskId, modeId);
  const existing = database.sqlite
    .prepare("SELECT id, status, harness FROM tasks WHERE id = ?")
    .get(taskId) as { id: string; status: string; harness: string } | undefined;
  if (!existing) throw new Error("TASK_NOT_FOUND");
  if (existing.status === "running") throw new Error("TASK_ALREADY_RUNNING");
  if (existing.harness !== "codex-harness") {
    throw new Error("TASK_NOT_RETRIABLE");
  }

  runTaskById(database, taskId, "manual");

  const updated = listTasks(database, modeId).find(
    (task) => task.id === taskId,
  );
  if (!updated) throw new Error("TASK_NOT_FOUND");
  return updated;
}

// Cancel a running task: abort the Codex child and mark the task/run failed.
export function cancelTask(
  database: DatabaseHandle,
  taskId: string,
  modeId?: string | null,
): Task {
  if (modeId !== undefined) assertTaskInMode(database, taskId, modeId);
  runningTasks.get(taskId)?.abort();

  const now = new Date().toISOString();
  const message = "This task was cancelled.";
  const runningRun = database.sqlite
    .prepare(
      `SELECT id, progress_revision FROM task_runs
       WHERE task_id = ? AND status = 'running'
       ORDER BY started_at DESC, rowid DESC LIMIT 1`,
    )
    .get(taskId) as { id: string; progress_revision: number } | undefined;
  database.sqlite
    .prepare(
      `UPDATE task_runs SET status = 'failed', finished_at = ?,
           discovery_json = NULL,
           result = CASE WHEN result = '' THEN ? ELSE result END
       WHERE task_id = ? AND status = 'running'`,
    )
    .run(now, message, taskId);
  if (runningRun) {
    advanceTaskRunProgress(
      database,
      runningRun.id,
      Math.max(TERMINAL_PROGRESS_REVISION, runningRun.progress_revision + 1),
      {
        state: "cancelled",
        currentStep: null,
        completedSteps: ["Started"],
        statusText: "Task was cancelled. Retry when ready.",
        finishedAt: now,
      },
    );
  }
  database.sqlite
    .prepare(
      "UPDATE tasks SET status = 'failed', completed_at = ?, result = ? WHERE id = ? AND status = 'running'",
    )
    .run(now, message, taskId);

  const updated = listTasks(database, modeId).find(
    (task) => task.id === taskId,
  );
  if (!updated) throw new Error("TASK_NOT_FOUND");
  return updated;
}

export function listTaskRuns(
  database: DatabaseHandle,
  taskId: string,
  modeId?: string | null,
): TaskRun[] {
  if (modeId !== undefined) assertTaskInMode(database, taskId, modeId);
  const rows = database.sqlite
    .prepare(
      `SELECT id, task_id, status, result, trigger, started_at, finished_at,
              resumed_from, unchanged, (status = 'failed' AND discovery_json IS NOT NULL) AS partial,
              progress_version, progress_revision, progress_state,
              progress_current_step, progress_completed_steps_json,
              progress_status_text, progress_conversation_id,
              progress_outcome_message_id, progress_updated_at
       FROM task_runs WHERE task_id = ? ORDER BY started_at DESC, rowid DESC`,
    )
    .all(taskId) as unknown as TaskRunRow[];

  return rows.map((row) => ({
    id: row.id,
    taskId: row.task_id,
    status: row.status,
    result: row.result,
    trigger: row.trigger,
    startedAt: row.started_at,
    finishedAt: row.finished_at,
    progress: toTaskRunProgress(row),
    ...(row.resumed_from ? { resumedFrom: row.resumed_from } : {}),
    ...(row.partial ? { partial: true } : {}),
    ...(row.unchanged ? { unchanged: true } : {}),
  }));
}

export function listTaskMessages(
  database: DatabaseHandle,
  taskId: string,
  ownerId: string,
): AskVaenyxMessage[] {
  const conversationId = ensureTaskConversation(database, taskId, ownerId);
  return listAskVaenyxMessages(database, conversationId, ownerId);
}

export async function createTaskMessage(
  database: DatabaseHandle,
  taskId: string,
  ownerId: string,
  content: string,
  options?: CreateAskVaenyxMessageOptions,
): Promise<CreateAskVaenyxMessageResponse> {
  const conversationId = ensureTaskConversation(database, taskId, ownerId);
  return createAskVaenyxMessage(
    database,
    conversationId,
    ownerId,
    content,
    { ...options, researchTask: true },
  );
}
