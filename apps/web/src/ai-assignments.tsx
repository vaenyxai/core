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
  scheduleIds = "",
  children,
}: {
  revision: number;
  filesOnly?: boolean;
  scheduleIds?: string;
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
      for (const slot of [...slots, ...scheduleIds.split(",").filter(Boolean)]) {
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
  }, [revision, retry, scheduleIds, filesOnly]);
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
