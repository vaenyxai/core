import { useState } from "react";
import { ADOPTED_MODELS_CHANGED, useAssignments } from "./ai-assignments";
import {
  type EngineChoiceValue,
  testProviderModel,
  unadoptProviderModel,
} from "./api";
import { useI18n } from "./i18n";

type Discovery = {
  found?: string[];
  manual?: boolean;
  entered?: string;
  pending?: "find" | "test" | "archive";
  error?: string;
  errorModel?: string;
  tested?: string;
};

const enterId = "__enter_model_id__";
const manualId = /^[a-zA-Z0-9._:/-]{1,120}$/;

// Discovery is local to this editor. The approved catalogue is shared, and only
// the server can admit or restore a model. Discovery never writes an assignment.
export function useModelDiscovery() {
  const zh = useI18n().lang === "zh";
  const { catalogue, pairs, directories, revision, reloadCatalogue, loadLevels } = useAssignments();
  const [byProvider, setByProvider] = useState<Record<string, Discovery>>({});

  return function discovery(
    provider: string,
    current: string,
    known: string[],
    pick: (id: string, level?: EngineChoiceValue["effort"]) => void,
    locked: boolean,
    effort?: EngineChoiceValue["effort"],
  ) {
    const key = revision + ":" + provider;
    const state = byProvider[key] ?? {};
    const archived = catalogue?.archived?.[provider] ?? [];
    const added = catalogue?.adopted[provider]?.some(
      (entry) => entry.id === current,
    );
    const assigned = Object.values(pairs).some((pair) =>
      [pair?.primary, pair?.backup].some(
        (choice) => choice?.provider === provider && choice.model === current,
      ),
    );
    const directory = directories[key];
    const found = [...new Set([...(state.found ?? []), ...(directory?.result?.models ?? [])])];
    const candidates = found.filter(
      id => id && id !== enterId && id !== "__default__" && !known.includes(id) && !archived.includes(id),
    );
    const restoring = archived.includes(current) && !known.includes(current);
    const candidate = candidates.includes(current) || restoring;
    const busy = !!state.pending;
    const disabled = busy || locked;
    const manual = state.entered?.trim() ?? "";
    const test = catalogue?.tests[provider]?.[current];
    const selection = JSON.stringify([current, effort]);
    const open = state.found !== undefined || !!state.error;
    const failure =
      ((!state.errorModel || state.errorModel === selection) && state.error) ||
      (directory?.error !== undefined && (directory.error ||
        (zh ? "目录读取失败，请点找新型号重试。" : "Catalogue unavailable. Retry Find New Models.")));
    const patch = (changes: Partial<Discovery>) =>
      setByProvider((prev) => ({
        ...prev,
        [key]: { ...prev[key], ...changes },
      }));

    async function run(action: NonNullable<Discovery["pending"]>) {
      if (disabled) return;
      patch({
        pending: action,
        error: undefined,
        tested: undefined,
        errorModel: action === "find" ? undefined : selection,
      });
      try {
        if (action === "find") {
          const { models } = await loadLevels(provider, true);
          // A shorter refresh must not drop the draft or duplicate saved IDs.
          patch({
            found: [...new Set([...found, ...models])],
          });
          return;
        }
        if (action === "archive") {
          await unadoptProviderModel(provider, current);
        } else {
          const result = await testProviderModel(provider, current, true, effort);
          if (result.status !== "ok" || result.requestedModel !== current || result.effort !== effort) {
            patch({
              error:
                result.status !== "ok"
                  ? result.message
                  : zh
                    ? "返回的型号不匹配。"
                    : "The tested model did not match.",
            });
            return;
          }
        }
        window.dispatchEvent(new Event(ADOPTED_MODELS_CHANGED));
        // Keep actions locked until the shared menu reflects the server's write.
        const updated = await reloadCatalogue();
        const present = !!updated.adopted[provider]?.some(
          (entry) => entry.id === current,
        );
        if (present !== (action === "test")) {
          patch({
            error: zh
              ? "未确认列表更新，请刷新页面。"
              : "List update unconfirmed. Reload the page.",
          });
        } else if (action === "archive") {
          pick("");
        } else {
          patch({ tested: selection });
        }
      } catch (error) {
        patch({
          error:
            error instanceof Error
              ? error.message
              : zh
                ? "操作失败，请重试。"
                : "Could not complete this action.",
        });
      } finally {
        patch({ pending: undefined });
      }
    }
    return {
      busy,
      candidate,
      choose(id: string, level?: EngineChoiceValue["effort"]) {
        if (id === enterId) patch({ manual: true });
        else {
          patch({ manual: false });
          pick(id, level);
        }
      },
      manualOption: open
        ? [{ value: enterId, label: zh ? "输入型号…" : "Enter Model ID…" }]
        : [],
      options: [
        ...candidates.map((value) => ({
          value,
          label: value + (zh ? " · 候选" : " · New"),
        })),
        ...(open
          ? archived
              .filter((id) => !known.includes(id))
              .map((value) => ({
                value,
                label: value + (zh ? " · 已归档" : " · Archived"),
              }))
          : []),
      ],
      find: (
        <button
          className="assign-library"
          type="button"
          disabled={disabled || directory?.loading}
          onClick={() => void run("find")}
        >
          {state.pending === "find" || directory?.loading
            ? zh
              ? "查找中…"
              : "Finding…"
            : zh
              ? "找新型号"
              : "Find New Models"}
        </button>
      ),
      status: (open || !!directory) && (
        <span role="status" className="discovery-status">
          {" · "}
          {directory?.loading ? (
            zh ? "正在读取型号…" : "Loading models…"
          ) : failure ? (
            <span className="form-error">{failure}</span>
          ) : state.tested === selection && test?.status === "ok" && test.effort === effort && added ? (
            "✓ " +
            (zh ? "已加入" : "Added") +
            " · " +
            (test.model ?? current) +
            " · " +
            new Date(test.timestamp).toLocaleTimeString()
          ) : directory?.result?.models.length === 0 ? (
            zh ? "目录为空，请点找新型号重试。" : "Empty catalogue. Retry Find New Models."
          ) : candidates.length ? (
            zh ? (
              "型号列表新增 " + candidates.length + " 个候选"
            ) : (
              candidates.length + " new in the model list"
            )
          ) : zh ? (
            "没有新型号"
          ) : (
            "No new models"
          )}
          {!failure && candidate && !state.errorModel && test?.status === "failed" && test.effort === effort && (
            <span className="form-error"> · {test.message}</span>
          )}
        </span>
      ),
      archive: open && added && !assigned && (
        <button
          type="button"
          disabled={disabled}
          onClick={() => void run("archive")}
        >
          {state.pending === "archive"
            ? zh
              ? "归档中…"
              : "Archiving…"
            : zh
              ? "归档"
              : "Archive"}
        </button>
      ),
      manual: state.manual && (
        <div className="assign-manual">
          <input
            autoFocus
            aria-label={zh ? "型号 ID" : "Model ID"}
            placeholder={zh ? "型号 ID" : "Model ID"}
            value={state.entered ?? ""}
            maxLength={120}
            autoComplete="off"
            spellCheck={false}
            disabled={disabled}
            onChange={(e) => patch({ entered: e.target.value })}
          />
          <button
            type="button"
            disabled={
              disabled ||
              !manualId.test(manual) ||
              [enterId, "__default__"].includes(manual)
            }
            onClick={() => {
              patch({
                found: [...new Set([...(state.found ?? []), manual])],
                manual: false,
                entered: "",
                error: undefined,
              });
              pick(manual);
            }}
          >
            {zh ? "加入待测" : "Add To Test"}
          </button>
          <button
            type="button"
            disabled={disabled}
            onClick={() => patch({ manual: false })}
          >
            {zh ? "关闭" : "Close"}
          </button>
        </div>
      ),
      admit: (disabled: boolean) => (
        <button
          className="assign-save"
          type="button"
          disabled={disabled || busy}
          onClick={() => void run("test")}
        >
          {state.pending === "test"
            ? zh
              ? "测试中…"
              : "Testing…"
            : restoring
              ? zh
                ? "测试并恢复"
                : "Test And Restore"
              : zh
                ? "测试并加入"
                : "Test And Add"}
        </button>
      ),
    };
  };
}
