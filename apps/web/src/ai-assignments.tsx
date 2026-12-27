import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  fetchAdoptedModels,
  fetchEnginePair,
  type EnginePairValue,
  type EngineChoiceValue,
} from "./api";

export const MODEL_DEFAULT_CHANGED = "vaenyx:model-default-changed";
export const ADOPTED_MODELS_CHANGED = "vaenyx:adopted-models-changed";
const slots = [
  "chat",
  "text",
  "voice",
  "voiceOutput",
  "vision",
  "imageOutput",
  "ocr",
];
type Pairs = Record<string, EnginePairValue | null | undefined>;
const Assignments = createContext<{
  pairs: Pairs;
  models: Record<string, string[]>;
  saved: (value: EnginePairValue) => void;
  refresh: () => void;
} | null>(null);

export function useAssignments() {
  const state = useContext(Assignments);
  if (!state) throw Error("Missing AI assignments");
  return state;
}

// Read each slot once. Editors and summaries share the same resolved pair.
export function AiAssignments({
  revision,
  children,
}: {
  revision: number;
  children: ReactNode;
}) {
  const [pairs, setPairs] = useState<Pairs>({});
  const [models, setModels] = useState<Record<string, string[]>>({});
  const [retry, setRetry] = useState(0);
  const pending = useRef<Record<string, symbol>>({});
  useEffect(() => {
    let active = true;
    function load() {
      for (const slot of slots) {
        const request = (pending.current[slot] = Symbol());
        void fetchEnginePair(slot)
          .catch(() => null)
          .then((pair) => {
            if (active && pending.current[slot] === request)
              setPairs((previous) => ({ ...previous, [slot]: pair }));
          });
      }
    }
    let catalogue = 0;
    function adopted() {
      const request = ++catalogue;
      void fetchAdoptedModels()
        .then((result) => {
          if (!active || request !== catalogue) return;
          setModels(
            Object.fromEntries(
              Object.entries(result.adopted).map(([id, entries]) => [
                id,
                entries.map((entry) => entry.id),
              ]),
            ),
          );
        })
        .catch(() => undefined);
    }
    load();
    adopted();
    window.addEventListener(MODEL_DEFAULT_CHANGED, load);
    window.addEventListener(ADOPTED_MODELS_CHANGED, adopted);
    return () => {
      active = false;
      window.removeEventListener(MODEL_DEFAULT_CHANGED, load);
      window.removeEventListener(ADOPTED_MODELS_CHANGED, adopted);
    };
  }, [revision, retry]);
  function saved(pair: EnginePairValue) {
    delete pending.current[pair.slot];
    setPairs((previous) => ({ ...previous, [pair.slot]: pair }));
  }
  return (
    <Assignments.Provider
      value={{ pairs, models, saved, refresh: () => setRetry((n) => n + 1) }}
    >
      {children}
    </Assignments.Provider>
  );
}

const devices: Record<string, string> = {
  "sd-local": "Stable Diffusion",
  "qwen-local": "Qwen3-VL",
  "windows-ocr": "Windows OCR",
  local: "Piper",
};
export function AssignmentSummary({
  slot,
  zh,
  label,
  inherited = false,
}: {
  slot: string;
  inherited?: boolean;
  zh: boolean;
  label: (id: string) => string;
}) {
  const pair = useAssignments().pairs[slot];
  if (pair === undefined) return <span>{zh ? "读取中…" : "Loading…"}</span>;
  if (!pair)
    return <span className="ai-alert">{zh ? "读取失败" : "Unavailable"}</span>;
  function name(choice: EngineChoiceValue) {
    const id = choice.provider;
    if (id === "browser") return zh ? "设备语音" : "Device Voice";
    if (devices[id] && (id !== "local" || slot === "voiceOutput"))
      return devices[id] + (zh ? " · 本机" : " · Local");
    if (id === "local-media")
      return [choice.model, zh ? "本机" : "Local"].filter(Boolean).join(" · ");
    const provider =
      id === "codex" ? "Codex" : id === "claude-sub" ? "Claude" : label(id);
    const account =
      id === "codex" || id === "claude-sub"
        ? zh
          ? "订阅"
          : "Subscription"
        : id === "local"
          ? zh
            ? "本机"
            : "Local"
          : "API";
    return [
      provider,
      choice.model || (zh ? "默认型号" : "Default"),
      account,
    ].join(" · ");
  }
  return (
    <>
      <span className="ai-primary">
        {pair.primary ? (
          name(pair.primary)
        ) : (
          <span className="ai-alert">{zh ? "未配置" : "Not Set"}</span>
        )}
        {(inherited || pair.follows?.primary) && (
          <small>
            {inherited
              ? zh
                ? "跟随文字"
                : "Follows Text"
              : zh
                ? "跟随主模型"
                : "Follows Main"}
          </small>
        )}
      </span>
      <span className="ai-secondary">
        <small className="ai-mobile-label">
          {zh ? "备用 · " : "Secondary · "}
        </small>
        {pair.backup ? name(pair.backup) : zh ? "无" : "None"}
        {!inherited && pair.follows?.backup && (
          <small>{zh ? "跟随主模型的备用" : "Follows Main Secondary"}</small>
        )}
      </span>
    </>
  );
}

export function CapabilityRow({
  id,
  title,
  icon,
  summary,
  state,
  children,
  description,
}: {
  id: string;
  title: string;
  icon: ReactNode;
  summary: ReactNode;
  state: ReactNode;
  children: ReactNode;
  description?: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  return (
    <div className="ai-row" id={"capability-block-" + id}>
      <div className="ai-row-head">
        <button
          className="ai-row-open"
          type="button"
          aria-expanded={open}
          aria-controls={"setup-" + id}
          onClick={() => setOpen(!open)}
        >
          <span className="capability-row-icon" aria-hidden="true">
            {icon}
          </span>
          <strong>{title}</strong>
          <span className="ai-row-summary">{summary}</span>
          <span aria-hidden="true" className="ai-arrow">
            ›
          </span>
        </button>
        {state}
      </div>
      <div id={"setup-" + id} className="ai-edit" hidden={!open}>
        {description && <p className="settings-card-copy">{description}</p>}
        {children}
      </div>
    </div>
  );
}
