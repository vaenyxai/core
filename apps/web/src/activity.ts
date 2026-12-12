import type { Task, TaskRunProgressState } from "@vaenyx/contracts";

export function activityState(task: Task): TaskRunProgressState {
  return (
    task.activity?.state ?? (task.status === "waiting" ? "queued" : task.status)
  );
}

const priority: Record<TaskRunProgressState, number> = {
  waiting_for_owner: 0,
  interrupted: 1,
  failed: 1,
  running: 2,
  queued: 2,
  completed: 3,
  cancelled: 3,
};

export function activityTime(task: Task) {
  return task.activity?.updatedAt ?? task.completedAt ?? task.createdAt;
}

export function visibleActivity(tasks: Task[], scheduledOnly: boolean) {
  return tasks
    .filter(
      (task) =>
        task.threadStatus !== "archived" &&
        (!scheduledOnly || task.scheduleCadence),
    )
    .sort(
      (a, b) =>
        priority[activityState(a)] - priority[activityState(b)] ||
        activityTime(b).localeCompare(activityTime(a)),
    );
}

export function scheduleChange(task: Task, enabled: boolean) {
  return {
    cadence: task.scheduleCadence,
    enabled,
    ...(task.scheduleTime ? { time: task.scheduleTime } : {}),
    ...(task.scheduleDayOfWeek != null
      ? { dayOfWeek: task.scheduleDayOfWeek }
      : {}),
    ...(task.scheduleDayOfMonth != null
      ? { dayOfMonth: task.scheduleDayOfMonth }
      : {}),
  };
}
