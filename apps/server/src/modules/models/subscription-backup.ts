import { AsyncLocalStorage } from "node:async_hooks";
import type { DatabaseHandle } from "../../db/database.js";
import type { ModelChatOptions } from "./provider.js";

// Token-based methods and routines can call the same internal runners.
// Scope the restriction to this request, including every asynchronous step.
const external = new AsyncLocalStorage<boolean>();
export function withAppAuthorization<T>(run: () => T): T {
  return external.run(true, run);
}

const policyKey = "assignment.subscriptionBackup.v1";

export function subscriptionBackup(db: DatabaseHandle) {
  return !external.getStore() && !!db.sqlite.prepare("SELECT 1 FROM instance_settings WHERE key=? AND value='enabled'").get(policyKey);
}

export function setSubscriptionBackup(db: DatabaseHandle, enabled: boolean) {
  db.sqlite.prepare("INSERT INTO instance_settings(key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value")
    .run(policyKey, enabled ? "enabled" : "disabled");
  return subscriptionBackup(db);
}

// Match transport codes, never arbitrary response text or a nested SDK error.
// A rejected later step cannot replay work already started on the first model.
export function rejectedBeforeWork(provider: string, error: unknown) {
  if (!(error instanceof Error) || ("modelStarted" in error && error.modelStarted)) return false;
  const code = error.message;
  if (provider === "local") return /^MODEL_PROVIDER_ERROR:local:429(:|$)/.test(code);
  if (provider === "codex") {
    if ("diagnostic" in error && /forbidden|access denied|\b403\b|billing|budget|payment|out of credits|insufficient credits|timed? out|disconnect|network error/i.test(String(error.diagnostic))) return false;
    if (code === "CODEX_QUOTA" || code === "CODEX_THREAD_START_FAILED") {
      return "diagnostic" in error && /usage limit|rate limit|too many requests/i.test(String(error.diagnostic)) &&
        !/unauthorized|authentication|sign in|log in|\b401\b/i.test(String(error.diagnostic));
    }
    return ["CODEX_RATE_LIMIT", "CODEX_START_FAILED", "CODEX_NOT_INSTALLED"].includes(code);
  }
  return provider === "claude-sub" &&
    /^MODEL_PROVIDER_ERROR:claude-sub:(rate_limit|overloaded|component-missing)$/.test(code);
}

export function compatibleInput(target: string, options?: ModelChatOptions) {
  if (!options) return true;
  const paths = options.imagePaths?.length ?? Number(!!options.imagePath);
  const images = options.imageDataUrls?.length ?? Number(!!options.imageDataUrl);
  if (target === "codex") return !options.documentBase64 && !options.documentSpill &&
    !options.fetchAccess && paths >= images;
  return target === "claude-sub" && images >= paths;
}
