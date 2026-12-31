import type { ForgeRequest, ForgePage, ForgeList } from "@vaenyx/contracts";

type Result<T extends ForgeRequest> = T extends { op: "list" }
  ? ForgeList
  : T extends { op: "page" }
    ? ForgePage
    : T extends { op: "start" }
      ? { job: string }
      : { ok: true };
export async function workspace<T extends ForgeRequest>(
  request: T,
  abort?: AbortSignal,
): Promise<Result<T>> {
  const timeout = AbortSignal.timeout(14000);
  const response = await fetch("/v1/forge/workspace", {
    method: "POST",
    mode: "same-origin",
    credentials: "same-origin",
    cache: "no-store",
    redirect: "error",
    referrerPolicy: "strict-origin",
    headers: { "content-type": "application/json", "x-vaenyx-action": "1" },
    body: JSON.stringify(request),
    signal: abort ? AbortSignal.any([timeout, abort]) : timeout,
  });
  if (!response.ok) {
    const error = await response.json().catch(() => null);
    throw new Error(
      response.status === 403 ? "denied" : error?.error || "offline",
    );
  }
  return response.json();
}

export type Lang = (en: string, cn: string) => string;
export function problem(error: unknown, t: Lang, writing = false) {
  switch (error instanceof Error ? error.message : "") {
    case "denied":
      return t(
        "Owner access required. Check this computer and sign in again.",
        "需要主人权限，请核对电脑并重新登录。",
      );
    case "busy":
      return t(
        "Forge is busy. The existing session stays in control.",
        "Forge 正忙。原有会话仍在运行，不会抢占。",
      );
    case "stale":
      return t(
        "This task or approval has changed. Refresh first.",
        "任务或审批已变化，请先刷新。",
      );
    case "duplicate":
      return t("Already submitted. Check progress.", "已提交，请查看进度。");
    case "too_large":
      return t("This exceeds the transfer limit.", "内容超出传输上限。");
    case "missing":
      return t(
        "This trusted project or chat is no longer available.",
        "此受信任项目或对话已不可用。",
      );
    case "invalid":
      return t("Check the selection and input.", "请检查选择及输入内容。");
    default:
      return writing
        ? t(
            "Outcome unknown. Check progress before another action.",
            "结果未知，请先检查进度，勿重复操作。",
          )
        : t(
            "Forge engine disconnected. Check the engine on this computer.",
            "编程引擎未连接，请在这台电脑上检查 Forge。",
          );
  }
}
