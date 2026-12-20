import { useState, type ReactNode } from "react";
import type { ClassifyRoutineResponse } from "@vaenyx/contracts";
import { FamilyDialog } from "./family-dialog";

export type FamilySchedule = NonNullable<
  ClassifyRoutineResponse["taskSchedule"]
>;

export function ScheduleReview({
  request,
  schedule,
  approve,
  cancel,
  zh,
  duplicate,
  describe,
  children,
}: {
  request: string;
  schedule: FamilySchedule;
  approve: (choice: FamilySchedule) => Promise<void>;
  cancel: () => void;
  zh: boolean;
  duplicate: boolean;
  describe: (choice: FamilySchedule, language: "zh" | "en") => string;
  children: ReactNode;
}) {
  const [choice, setChoice] = useState(schedule);
  const { cadence, time, dayOfWeek, dayOfMonth } = choice;
  const days = zh
    ? ["周日", "周一", "周二", "周三", "周四", "周五", "周六"]
    : [
        "Sunday",
        "Monday",
        "Tuesday",
        "Wednesday",
        "Thursday",
        "Friday",
        "Saturday",
      ];
  const complete =
    cadence === "hourly" ||
    (!!time &&
      (cadence !== "weekly" || dayOfWeek != null) &&
      (cadence !== "monthly" || dayOfMonth != null));
  return (
    <FamilyDialog
      zh={zh}
      title={zh ? "要重复做这件事吗？" : "Repeat This Task?"}
      close={cancel}
    >
      <p>{request}</p>
      {cadence !== "hourly" && (
        <div className="family-line">
          {cadence === "weekly" && (
            <label>
              {zh ? "每周哪一天" : "Day of Week"}
              <select
                value={dayOfWeek ?? ""}
                onChange={(e) =>
                  setChoice({
                    ...choice,
                    dayOfWeek:
                      e.target.value === "" ? null : Number(e.target.value),
                  })
                }
              >
                <option value="">{zh ? "请选择" : "Choose"}</option>
                {days.map((day, index) => (
                  <option key={day} value={index}>
                    {day}
                  </option>
                ))}
              </select>
            </label>
          )}
          {cadence === "monthly" && (
            <label>
              {zh ? "每月几号" : "Day of Month"}
              <select
                value={dayOfMonth ?? ""}
                onChange={(e) =>
                  setChoice({
                    ...choice,
                    dayOfMonth:
                      e.target.value === "" ? null : Number(e.target.value),
                  })
                }
              >
                <option value="">{zh ? "请选择" : "Choose"}</option>
                {Array.from({ length: 31 }, (_, i) => (
                  <option key={i} value={i + 1}>
                    {i + 1}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label>
            {zh ? "几点" : "Time"}
            <input
              type="time"
              value={time ?? ""}
              onChange={(e) =>
                setChoice({ ...choice, time: e.target.value || null })
              }
            />
          </label>
        </div>
      )}
      <strong aria-live="polite">
        {complete
          ? describe(choice, zh ? "zh" : "en")
          : zh
            ? "请先选好日期和时间"
            : "Choose the missing day or time"}
      </strong>
      <p>
        {zh
          ? "确认后现在先做一次，再按电脑时间重复。电脑要开机，每次可能消耗模型额度。可在「我的安排」暂停。"
          : "Runs once now, then on this computer’s clock. Keep it on. Each run may use model credit. Pause in My Schedule."}
      </p>
      {children}
      {duplicate && (
        <p role="alert">
          {zh
            ? "已经有相同内容的安排，再开一个会重复执行。"
            : "This task already has a schedule. A second one may repeat the work."}
        </p>
      )}
      <div className="family-line">
        <button type="button" onClick={cancel}>
          {zh ? "先不做，改一下" : "Cancel and Edit"}
        </button>
        <button
          type="button"
          className="primary-button"
          disabled={!complete}
          onClick={() => void approve(choice)}
        >
          {duplicate
            ? zh
              ? "仍要新增"
              : "Add Another"
            : zh
              ? "确认开启"
              : "Start Schedule"}
        </button>
      </div>
    </FamilyDialog>
  );
}
