import { afterEach, expect, it, vi } from "vitest";
import { turnDeadline } from "../src/modules/harness/turn-deadline.js";

afterEach(() => {
  vi.useRealTimers();
});
it("keeps a firm three-minute limit for regular turns and idle research", () => {
  vi.useFakeTimers();
  const expire = vi.fn();
  const regular = turnDeadline(expire, false);
  turnDeadline(expire, true);
  vi.advanceTimersByTime(160_000);
  regular.progress();
  vi.advanceTimersByTime(20_000);
  expect(expire).toHaveBeenCalledTimes(2);
});
it("renews active research but never beyond ten minutes", () => {
  vi.useFakeTimers();
  const expire = vi.fn();
  const task = turnDeadline(expire, true);
  for (let i = 0; i < 5; i++) {
    vi.advanceTimersByTime(110_000);
    task.progress();
    expect(expire).not.toHaveBeenCalled();
  }
  vi.advanceTimersByTime(50_000);
  task.progress();
  vi.advanceTimersByTime(180_000);
  expect(expire).toHaveBeenCalledTimes(1);
});
it("clears both timers after cancellation or a finished turn", () => {
  vi.useFakeTimers();
  const expire = vi.fn();
  const task = turnDeadline(expire, true);
  task.stop();
  task.progress();
  vi.advanceTimersByTime(600_000);
  expect(expire).not.toHaveBeenCalled();
});
