// Stable keys shared by Settings, the assignment routes and the executing jobs.
export const TEXT_JOBS = [
  { id: "text", en: "Main", zh: "主模型" },
  { id: "web", en: "Web Search", zh: "网页搜索" },
  { id: "reading", en: "Read Documents", zh: "文档阅读" },
  { id: "manual", en: "Research", zh: "研究" },
  { id: "scheduled", en: "New Schedules", zh: "新定时任务" },
  { id: "intent", en: "Request Routing", zh: "识别请求" },
  { id: "routineDraft", en: "Create Routine", zh: "创建例程" },
  { id: "routineEdit", en: "Edit Routine", zh: "修改例程" },
  { id: "routineInput", en: "Routine Inputs", zh: "整理例程输入" },
  { id: "routineRun", en: "Run Routine", zh: "运行例程" },
  { id: "methodDraft", en: "Create Method", zh: "创建方法" },
  { id: "methodEdit", en: "Edit Method", zh: "修改方法" },
  { id: "methodRun", en: "Run Method", zh: "运行方法" },
  { id: "title", en: "Chat Titles", zh: "对话标题" },
  { id: "checkpoint", en: "Chat Summaries", zh: "对话摘要" },
  { id: "projectSummary", en: "Project Summaries", zh: "项目摘要" },
  { id: "facts", en: "Memory Extraction", zh: "提取记忆" },
  { id: "me", en: "Vaenyx Me", zh: "个人助理" },
  { id: "survey", en: "Model Research", zh: "模型调研" },
  { id: "imagePrompt", en: "Drawing Prompts", zh: "绘图提示" },
] as const;

export type TextJob = (typeof TEXT_JOBS)[number]["id"];

export function isTextJob(slot: string): slot is TextJob {
  return TEXT_JOBS.some(job => job.id === slot);
}

// Keep stored job IDs stable for upgrades, task history and existing clients.
export function assignmentGroup(job: TextJob) {
  if (job === "survey" || job === "web") return "web";
  if (job === "scheduled" || job === "manual") return "manual";
  return job === "reading" ? "reading" : "text";
}

type Selection = { provider: string; model?: string; effort?: string } | null;
type Pair = { primary: Selection; backup: Selection };
export function sameAssignments(a: Pair, b: Pair) {
  return (["primary", "backup"] as const).every(side =>
    a[side]?.provider === b[side]?.provider &&
    a[side]?.model === b[side]?.model &&
    a[side]?.effort === b[side]?.effort);
}
