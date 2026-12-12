import { describe, expect, it } from "vitest";
import type { Task, TaskRunProgressState } from "@vaenyx/contracts";
import { activityState, visibleActivity, scheduleChange } from "./activity.js";

function example(state: TaskRunProgressState, props: Partial<Task> = {}) {
  return {
    id: state,
    status: "completed",
    activity: { state, updatedAt: "2026-12-01T10:00:00Z" },
    ...props,
  } as Task;
}

describe("activity", () => {
  it("puts real questions and interruptions ahead of running and completed work", () => {
    const tasks = [
      example("completed"),
      example("running"),
      example("interrupted"),
      example("waiting_for_owner"),
      example("failed", { threadStatus: "archived" }),
    ];
    expect(visibleActivity(tasks, false).map(activityState)).toEqual([
      "waiting_for_owner",
      "interrupted",
      "running",
      "completed",
    ]);
    expect(tasks[0]?.id).toBe("completed");
  });
  it("keeps paused schedules and preserves midnight on Sunday across pause/resume", () => {
    const t = example("completed", {
      scheduleCadence: "weekly",
      scheduleEnabled: false,
      scheduleDayOfWeek: 0,
      scheduleTime: "00:00",
    });
    expect(visibleActivity([example("failed"), t], true)).toEqual([t]);
    for (const enabled of [false, true])
      expect(scheduleChange(t, enabled)).toEqual({
        cadence: "weekly",
        enabled,
        dayOfWeek: 0,
        time: "00:00",
      });
    expect(
      activityState({ ...t, status: "waiting", activity: undefined }),
    ).toBe("queued");
  });
});
