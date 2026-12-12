import { useEffect, useState } from "react";
import type { Task } from "@vaenyx/contracts";
import { getGoals, putGoal, type GoalInput, type TaskGoal } from "./api.js";
import { ReminderOptions, localMinute } from "./activity-spaces.js";

function draft({
  id,
  version,
  title,
  dueDate,
  remindAt,
  steps,
  taskId,
  archived,
}: TaskGoal): GoalInput {
  return { id, version, title, dueDate, remindAt, steps, taskId, archived };
}

export function TaskGoals({
  tasks,
  zh,
  onOpen,
}: {
  tasks: Task[];
  zh: boolean;
  onOpen: (task: Task) => void;
}) {
  const say = (en: string, cn: string) => (zh ? cn : en);
  const [goals, setGoals] = useState<TaskGoal[]>([]);
  const [edit, setEdit] = useState<GoalInput | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [refresh, setRefresh] = useState(0);
  useEffect(() => {
    let live = true;
    setLoading(true);
    setError("");
    getGoals()
      .then((items) => {
        if (live) setGoals(items);
      })
      .catch(() => {
        if (live) setError("read");
      })
      .finally(() => {
        if (live) setLoading(false);
      });
    return () => {
      live = false;
    };
  }, [refresh]);

  async function save(value: GoalInput) {
    if (saving) return;
    setSaving(true);
    setError("");
    try {
      const next = await putGoal(value);
      setGoals((items) => {
        if (next.archived) return items.filter((item) => item.id !== next.id);
        return value.id
          ? items.map((item) => (item.id === next.id ? next : item))
          : [next, ...items];
      });
      setEdit(null);
    } catch (reason) {
      setError(
        reason instanceof Error &&
          reason.message.startsWith("GOAL_VERSION_CONFLICT")
          ? "conflict"
          : "write",
      );
    } finally {
      setSaving(false);
    }
  }

  const busy = loading || saving;
  const update = (change: Partial<GoalInput>) =>
    edit && setEdit({ ...edit, ...change });
  return (
    <div className="scheduled-list">
      {!edit && <ReminderOptions zh={zh}/>}
      {error ? (
        <div role="alert">
          {error === "read"
            ? say("Cannot load goals.", "无法读取目标。")
            : error === "conflict"
              ? say(
                  "Someone changed this goal. Reload to see the latest version.",
                  "目标已更新，请重新加载。",
                )
              : say(
                  "Could not confirm the save. Check your steps and linked task.",
                  "无法确认保存结果，请检查步骤和关联任务。",
                )}
          <button
            className="text-button"
            disabled={busy}
            onClick={() => {
              setEdit(null);
              setRefresh((n) => n + 1);
            }}
          >
            {edit
              ? say("Discard Edits and Reload", "放弃修改并重载")
              : say("Reload", "重新加载")}
          </button>
        </div>
      ) : null}
      {loading ? <p role="status">{say("Loading…", "加载中…")}</p> : null}
      {!edit && !loading && error !== "read" ? (
        <div className="scheduled-actions">
          <button
            className="text-button"
            disabled={busy}
            onClick={() =>
              setEdit({
                title: "",
                steps: [{ title: "", done: false }],
                dueDate: null,
                remindAt: null,
                taskId: null,
                archived: false,
              })
            }
          >
            {say("New Goal", "新建目标")}
          </button>
        </div>
      ) : null}
      {edit ? (
        <form
          className="scheduled-card goal-edit"
          onSubmit={(e) => {
            e.preventDefault();
            void save(edit);
          }}
        >
          <label>
            {say("What do you want to achieve?", "你想完成什么？")}
            <input
              required
              autoFocus
              maxLength={160}
              value={edit.title}
              disabled={busy}
              onChange={(e) => update({ title: e.target.value })}
            />
          </label>
          {edit.steps.map((step, index) => (
            <div key={index} className="goal-step">
              <label>
                {say("Step ", "步骤 ") + (index + 1)}
                <input
                  required
                  maxLength={180}
                  value={step.title}
                  disabled={busy}
                  onChange={(e) =>
                    update({
                      steps: edit.steps.map((s, i) =>
                        i === index
                          ? {
                              title: e.target.value,
                              done: s.done && e.target.value === s.title,
                            }
                          : s,
                      ),
                    })
                  }
                />
              </label>
              {edit.steps.length > 1 && (
                <button
                  type="button"
                  className="text-button"
                  disabled={busy}
                  onClick={() =>
                    update({ steps: edit.steps.filter((_, i) => i !== index) })
                  }
                >
                  {say("Remove", "移除")}
                </button>
              )}
            </div>
          ))}
          {edit.steps.length < 30 && (
            <button
              type="button"
              className="text-button"
              disabled={busy}
              onClick={() =>
                update({ steps: [...edit.steps, { title: "", done: false }] })
              }
            >
              {say("Add Step", "添加步骤")}
            </button>
          )}
          <label>
            {say("Due Date (Optional)", "截止日期（可选）")}
            <input
              type="date"
              value={edit.dueDate ?? ""}
              disabled={busy}
              onChange={(e) => update({ dueDate: e.target.value || null })}
            />
          </label>
          <label>
            {say("Remind Me Once (Device Time)", "单次提醒（当前设备时间）")}
            <input type="datetime-local" step={60} disabled={busy}
              value={edit.remindAt?localMinute(edit.remindAt):""}
              onChange={e=>update({remindAt:e.target.value?new Date(e.target.value).toISOString():null})} />
          </label>
          <label>
            {say("Linked Task (Optional)", "关联任务（可选）")}
            <select
              value={edit.taskId ?? ""}
              disabled={busy}
              onChange={(e) => update({ taskId: e.target.value || null })}
            >
              <option value="">{say("None", "不关联")}</option>
              {tasks.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.title}
                </option>
              ))}
            </select>
          </label>
          <div className="scheduled-actions">
            <button
              className="text-button"
              type="submit"
              disabled={
                busy ||
                !edit.title.trim() ||
                edit.steps.some((s) => !s.title.trim())
              }
            >
              {saving
                ? say("Saving…", "保存中…")
                : say("Save Goal", "保存目标")}
            </button>
            <button
              className="text-button"
              type="button"
              disabled={busy}
              onClick={() => {
                setEdit(null);
                setError("");
              }}
            >
              {say("Cancel", "取消")}
            </button>
          </div>
        </form>
      ) : null}
      {!busy && !error && !edit && !goals.length && (
        <p className="text-faint">
          {say(
            "Create a checklist and tick off each step as you go.",
            "把目标拆成几步，做完一项就勾选一项。",
          )}
        </p>
      )}
      {!edit &&
        goals.map((goal) => {
          const done = goal.steps.filter((step) => step.done).length;
          const task = tasks.find((t) => t.id === goal.taskId);
          return (
            <article key={goal.id} className="scheduled-card">
              <div className="scheduled-card-head">
                <strong>{goal.title}</strong>
                <span className="schedule-pill">
                  {done} / {goal.steps.length}
                </span>
              </div>
              <progress
                aria-label={goal.title}
                value={done}
                max={goal.steps.length}
              />
              {goal.dueDate && (
                <time dateTime={goal.dueDate}>
                  {say("Due ", "截止 ") + goal.dueDate}
                </time>
              )}
              {goal.steps.map((step, i) => (
                <label key={i} className="goal-check">
                  <input
                    type="checkbox"
                    checked={step.done}
                    disabled={busy}
                    onChange={() =>
                      void save({
                        ...draft(goal),
                        steps: goal.steps.map((s, j) =>
                          i === j ? { ...s, done: !s.done } : s,
                        ),
                      })
                    }
                  />
                  {step.done ? <s>{step.title}</s> : i===goal.steps.findIndex(s=>!s.done)?<strong>{say("Next · ","下一步 · ")}{step.title}</strong>:step.title}
                </label>
              ))}
              {goal.remindAt && done<goal.steps.length && <time dateTime={goal.remindAt}>
                {Date.parse(goal.remindAt)<=Date.now()?say("Reminder time reached · ","已到提醒时间 · "):say("Reminder · ","提醒 · ")}
                {new Date(goal.remindAt).toLocaleString(zh?"zh-CN":"en")}
              </time>}
              <div className="scheduled-actions">
                {task && (
                  <button className="text-button" onClick={() => onOpen(task)}>
                    {task.title}
                  </button>
                )}
                <button
                  className="text-button"
                  disabled={busy}
                  onClick={() => setEdit(draft(goal))}
                >
                  {say("Edit", "编辑")}
                </button>
                {done === goal.steps.length && (
                  <button
                    className="text-button"
                    disabled={busy}
                    onClick={() =>
                      void save({ ...draft(goal), archived: true })
                    }
                  >
                    {say("Archive Goal", "归档目标")}
                  </button>
                )}
              </div>
            </article>
          );
        })}
    </div>
  );
}
