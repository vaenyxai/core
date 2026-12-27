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

export function CapabilityRow({
  id, title, state, children, note,
}: {
  id: string;
  title: string;
  state: ReactNode;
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
