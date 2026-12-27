import { TEXT_JOBS } from "@vaenyx/contracts";
import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  subscriptionBackupPolicy,
  fetchAdoptedModels,
  fetchProviderModels,
  type ProviderCatalogue,
  fetchEnginePair,
  type EnginePairValue,
  type AdoptedModelsValue,
} from "./api";

export const MODEL_DEFAULT_CHANGED = "vaenyx:model-default-changed";
export const ADOPTED_MODELS_CHANGED = "vaenyx:adopted-models-changed";
const slots = [
  ...TEXT_JOBS.map(job => job.id),
  "relaySubscription",
  "voice",
  "voiceOutput",
  "vision",
  "imageOutput",
  "ocr",
];
type Pairs = Record<string, EnginePairValue | null | undefined>;
type Directory = { result?: ProviderCatalogue; loading?: boolean; error?: string };
const Assignments = createContext<{
  pairs: Pairs;
  directories: Record<string, Directory>;
  loadLevels: (provider: string, refresh?: boolean) => Promise<ProviderCatalogue>;
  reloadCatalogue: () => Promise<AdoptedModelsValue>;
  revision: number;
  catalogue: AdoptedModelsValue | null;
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
  filesOnly = false,
  children,
}: {
  revision: number;
  filesOnly?: boolean;
  children: ReactNode;
}) {
  const [pairs, setPairs] = useState<Pairs>({});
  const [catalogueData, setCatalogueData] = useState<AdoptedModelsValue | null>(null);
  const [retry, setRetry] = useState(0);
  // All open assignment rows share the same subscription catalogue. A refresh
  // replaces levels, never a model selection or a test result.
  const [directories, setDirectories] = useState<Record<string, Directory>>({});
  const lookups = useRef(new Map<string, Promise<ProviderCatalogue>>());
  function loadLevels(provider: string, refresh = false) {
    if (provider !== "codex" && provider !== "claude-sub") return fetchProviderModels(provider);
    const key = revision + ":" + provider;
    const previous = lookups.current.get(key);
    if (previous && (!refresh || directories[key]?.loading)) return previous;
    const patch = (update: Directory) => setDirectories(old => ({
      ...old, [key]: { ...old[key], ...update },
    }));
    patch({ loading: true, error: undefined });
    const request = fetchProviderModels(provider).then(result => {
      if (lookups.current.get(key) === request)
        patch({ result, loading: false });
      return result;
    }).catch(error => {
      if (lookups.current.get(key) === request) {
        lookups.current.delete(key);
        patch({ loading: false, error: error instanceof Error ? error.message : "" });
      }
      throw error;
    });
    lookups.current.set(key, request);
    return request;
  }
  const pending = useRef<Record<string, symbol>>({});
  const sequence = useRef(0);
  async function reloadCatalogue() {
    const request = ++sequence.current;
    const result = await fetchAdoptedModels();
    if (request === sequence.current) setCatalogueData(result);
    return result;
  }
  useEffect(() => {
    if (filesOnly) return;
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
    load();
    void reloadCatalogue().catch(() => undefined);
    window.addEventListener(MODEL_DEFAULT_CHANGED, load);
    return () => {
      active = false;
      sequence.current++;
      window.removeEventListener(MODEL_DEFAULT_CHANGED, load);
    };
  }, [revision, retry, filesOnly]);
  function saved(pair: EnginePairValue) {
    delete pending.current[pair.slot];
    setPairs((previous) => ({ ...previous, [pair.slot]: pair }));
  }
  return (
    <Assignments.Provider
      value={{ pairs, directories, loadLevels, revision, reloadCatalogue, catalogue: catalogueData, saved, refresh: () => setRetry((n) => n + 1) }}
    >
      {children}
    </Assignments.Provider>
  );
}

export function CapabilityRow({
  id, title, state, children, note,
}: {
  id: string;
  title: string;
  state?: ReactNode;
  children: ReactNode;
  note?: ReactNode;
}) {
  return (
    <div className="ai-row" id={"capability-block-" + id} tabIndex={-1}>
      <div className="assign-title">
        <strong>{title}</strong>
        {state}
      </div>
      <div className="assign-task">
        {children}
        {note && <small>{note}</small>}
      </div>
    </div>
  );
}

export function SubscriptionBackup({zh}: {zh:boolean}) {
  const [enabled, setEnabled] = useState<boolean>();
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(true);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let active = true;
    subscriptionBackupPolicy().then(value => {
      if (active) setEnabled(value.enabled);
    }).catch(() => { if (active) setFailed(true); })
      .finally(() => { if (active) setBusy(false); });
    return () => { active = false; };
  }, []);
  async function save(value: boolean) {
    setBusy(true);
    setFailed(false);
    setConfirm(false);
    try {
      const result = await subscriptionBackupPolicy(value);
      if (result.enabled !== value) throw Error("Backup policy not saved");
      setEnabled(result.enabled);
    } catch {
      setFailed(true);
      setEnabled(undefined);
    } finally { setBusy(false); }
  }
  const label = zh ? "GPT 与 Claude 自动互备" : "GPT ↔ Claude Auto Backup";
  return <div className="assign-subscription">
    <label className="ai-switch">
      <input aria-label={label} type="checkbox" role="switch" className="door-toggle"
        checked={enabled === true} disabled={busy || enabled === undefined || confirm}
        onChange={() => enabled ? void save(false) : setConfirm(true)} />
      {label}
    </label>
    <small role="status">{failed ? (zh ? "无法确认设置，请刷新核对。" : "Could not verify. Refresh to check.")
      : busy ? "…" : enabled ? (zh ? "已开启" : "On") : (zh ? "已关闭" : "Off")}</small>
    <small>{zh ? "适用于各文字任务及定时任务。仅在主用未启动或明确被限流时尝试已验证的备用一次。"
      : "All text jobs and schedules. Tries a tested secondary once if the primary cannot start or is rate limited."}</small>
    {confirm && <div className="assign-confirm-backup">
      <span>{zh ? "允许将当前任务、相关上下文及兼容的附件交给另一家订阅？手动指定的聊天、仅本机模式、付费 API 和第三方 App 不参与。"
        : "Allow either subscription to receive the task, related context and compatible attachments? Excludes pinned chats, local-only modes, paid APIs and third-party apps."}</span>
      <button type="button" onClick={() => void save(true)}>{zh ? "允许双向备用" : "Allow Both Ways"}</button>
      <button type="button" onClick={() => setConfirm(false)}>{zh ? "取消" : "Cancel"}</button>
    </div>}
  </div>;
}
