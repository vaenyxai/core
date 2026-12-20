import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  familyDefaults,
  type FamilyHome,
  type HomeChange,
  type LibraryRoutineSummary,
  type Mode,
  type VaenyxThread,
} from "@vaenyx/contracts";
import { fetchFamilyHome, changeFamilyHome, fetchModes } from "./api";
import { FamilyDialog } from "./family-dialog";
import { FamilyChecklist } from "./family-checklist";
import type { ListDraft } from "./family-lists";
import "./family-home.css";

const icons = { sun: "☀", leaf: "❦", moon: "☾", heart: "♡" };
const labels: Record<string, [string, string, string]> = {
  "vaenyx-dinner-planner": ["Dinner", "今晚吃什么", "dinner"],
  "vaenyx-family-notices": ["Read a Notice", "看懂通知", "letter"],
  "vaenyx-warranty": ["Warranty", "记下保修", "shield"],
  "@lists": ["My Lists", "我的清单", "list"],
};
const paths: Record<string, string> = {
  dinner:
    "M3 12h18a9 9 0 0 1-18 0ZM8 21h8M7 8c-2-2 2-3 0-5M12 8c-2-2 2-3 0-5M17 8c-2-2 2-3 0-5",
  letter: "M3 5h18v14H3zM3 6l9 7 9-7",
  shield: "M12 2l8 3v6q0 7-8 11-8-4-8-11V5zM8 11l3 3 5-5",
  list: "M3 5l2 2 3-4M3 12l2 2 3-4M3 19l2 2 3-4M12 6h9M12 13h9M12 20h9",
  tool: "M12 2l3 7 7 3-7 3-3 7-3-7-7-3 7-3z",
};
export function toolName(
  id: string,
  routines: LibraryRoutineSummary[],
  zh: boolean,
) {
  return (
    labels[id]?.[zh ? 1 : 0] ?? routines.find((r) => r.id === id)?.name ?? ""
  );
}
function useHome(modeId: string | null, zh: boolean) {
  const [data, setData] = useState<FamilyHome | null>(null);
  const [problem, setProblem] = useState("");
  const [busy, setBusy] = useState(false);
  const generation = useRef(0);
  const writing = useRef(false);
  const reload = useCallback(async () => {
    if (writing.current) return;
    const token = ++generation.current;
    try {
      const fresh = await fetchFamilyHome(modeId ?? undefined);
      if (token !== generation.current) return;
      if (fresh.modeId !== modeId) throw Error("Mode changed");
      setData(fresh);
      setProblem("");
    } catch {
      if (token === generation.current)
        setProblem(
          zh ? "暂时读不到，请重新加载。" : "Unable to load. Please retry.",
        );
    }
  }, [modeId, zh]);
  useEffect(() => {
    void reload();
    return () => {
      generation.current++;
    };
  }, [reload]);
  async function save(change: HomeChange) {
    if (writing.current || change.modeId !== modeId) return false;
    const token = ++generation.current;
    writing.current = true;
    setBusy(true);
    try {
      const saved = await changeFamilyHome(change);
      if (token !== generation.current) return false;
      setData(saved);
      setProblem("");
      return true;
    } catch {
      setProblem(
        zh
          ? "未能确认保存。其他设备可能刚改过，请重新加载并核对。"
          : "Could not confirm the change. Reload and check for updates from your other devices.",
      );
      return false;
    } finally {
      writing.current = false;
      setBusy(false);
    }
  }
  const error = problem ? (
    <div role="alert">
      {problem}{" "}
      <button type="button" onClick={() => void reload()}>
        {zh ? "重新加载" : "Reload"}
      </button>
    </div>
  ) : null;
  return {
    home: data?.modeId === modeId ? data : null,
    save,
    busy,
    error,
    reload,
  };
}

export async function pinSavedTool(id: string) {
  const home = await fetchFamilyHome();
  if (home.modeId || home.pins.length >= 6) return false;
  if (!home.pins.includes(id))
    await changeFamilyHome({
      action: "layout",
      modeId: null,
      revision: home.revision,
      icon: home.icon,
      hints: home.hints,
      pins: [...home.pins, id],
    });
  return true;
}

export function FamilyLists({
  zh,
  start,
  modeId,
  close,
  voice,
}: {
  zh: boolean;
  start: ListDraft | null;
  modeId: string | null;
  close: (saved: boolean) => void;
  voice?: (fn: (text: string) => void) => ReactNode;
}) {
  const { home, busy, save, error } = useHome(modeId, zh);
  const saved = useRef(false);
  return (
    <FamilyDialog
      busy={busy}
      title={zh ? "我的清单" : "My Lists"}
      close={() => {
        if (!busy) close(saved.current);
      }}
      zh={zh}
    >
      {error}
      {home ? (
        home.available.includes("@lists") &&
        (!modeId || home.pins.includes("@lists")) ? (
          <FamilyChecklist
            home={home}
            start={start ?? undefined}
            busy={busy}
            zh={zh}
            voice={voice}
            save={async (lists) => {
              const ok = await save({
                modeId,
                revision: home.revision,
                action: "lists",
                lists,
              });
              if (ok) saved.current = true;
              return ok;
            }}
          />
        ) : (
          <p>
            {zh
              ? "请家人先把清单放到这个首页。"
              : "Ask the owner to add lists to this home."}
          </p>
        )
      ) : null}
    </FamilyDialog>
  );
}

type Options = {
  zh: boolean;
  modeId: string | null;
  routines: LibraryRoutineSummary[];
  threads: VaenyxThread[];
  start: (id: string) => Promise<void>;
  openChat: (id: string) => void;
  go: (id: string) => void;
  compose: (words: string) => void;
  icon: (value: string) => void;
};
export function FamilyHomePanel({
  zh,
  modeId,
  routines,
  threads,
  start,
  openChat,
  go,
  compose,
  icon,
}: Options) {
  const { home, reload, error } = useHome(modeId, zh);
  const [sheet, setSheet] = useState<"tools" | "records" | "arrange" | null>(
    null,
  );
  const [opening, setOpening] = useState(false);
  const [failed, setFailed] = useState("");
  const [query, setQuery] = useState("");
  useEffect(() => {
    if (home) icon(icons[home.icon]);
  }, [home, icon]);
  useEffect(() => {
    const refresh = () => {
      if (!document.hidden && !sheet) void reload();
    };
    window.addEventListener("focus", refresh);
    return () => window.removeEventListener("focus", refresh);
  }, [reload, sheet]);
  const name = (id: string) => toolName(id, routines, zh);
  async function open(id: string) {
    if (opening) return;
    setOpening(true);
    setFailed("");
    setSheet(null);
    try {
      await start(id);
    } catch (e) {
      setFailed(
        e instanceof Error
          ? e.message
          : zh
            ? "没能打开，请重试。"
            : "Could not open. Please retry.",
      );
    } finally {
      setOpening(false);
    }
  }
  const button = (id: string) => {
    if (!name(id)) return null;
    const glyph = labels[id]?.[2] ?? "tool";
    return (
      <button
        disabled={opening}
        key={id}
        className="family-tile suggested-routine-card"
        type="button"
        onClick={() => void open(id)}
      >
        <svg
          aria-hidden="true"
          data-symbol={glyph}
          width="28"
          height="28"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.7"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d={paths[glyph]} />
        </svg>
        <span>{name(id)}</span>
      </button>
    );
  };
  const close = () => {
    setSheet(null);
    setQuery("");
  };
  const records = threads
    .filter(
      (t) =>
        t.kind === "chat" &&
        t.conversationId &&
        t.status !== "archived" &&
        (t.title + " " + (t.routineId ? name(t.routineId) : ""))
          .toLowerCase()
          .includes(query.toLowerCase()),
    )
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  const tools = zh ? "我的工具" : "My Tools",
    history = zh ? "我的记录" : "My History";
  return (
    <section className="family-home">
      {error}
      {failed && <p role="alert">{failed}</p>}
      {home && (
        <>
          <div className="family-row">
            <h3>{zh ? "我的常用" : "Favourites"}</h3>
            {!modeId && (
              <button
                type="button"
                className="family-link"
                onClick={() => setSheet("arrange")}
              >
                {zh ? "布置首页" : "Edit Home"}
              </button>
            )}
          </div>
          <div className="family-grid">{home.pins.map(button)}</div>
          <nav>
            <button type="button" onClick={() => setSheet("tools")}>
              {tools}
            </button>
            <button type="button" onClick={() => setSheet("records")}>
              {history}
            </button>
            <button type="button" onClick={() => go("family-schedule")}>
              {zh ? "我的安排" : "My Schedule"}
            </button>
          </nav>
          {home.hints && (
            <details>
              <summary>{zh ? "我可以怎么说？" : "What Can I Ask?"}</summary>
              {(zh
                ? [
                    "我有鸡蛋和番茄，晚饭怎么做？",
                    "帮我建一张购物清单，牛奶、苹果",
                    "每天早上七点帮我整理新闻",
                  ]
                : [
                    "What can I cook with eggs and tomatoes?",
                    "Make a shopping list, milk, apples",
                    "Summarise the news every day at 7 am",
                  ]
              ).map(
                (words, i) =>
                  (i !== 1 || !modeId || home.pins.includes("@lists")) && (
                    <button
                      type="button"
                      key={words}
                      onClick={() => compose(words)}
                    >
                      {words}
                    </button>
                  ),
              )}
            </details>
          )}
          {sheet === "tools" && (
            <FamilyDialog title={tools} zh={zh} close={close}>
              <div className="family-grid">
                {(modeId ? home.pins : home.available).map(button)}
              </div>
              {!modeId && (
                <>
                  <p>
                    {zh
                      ? "也可以直接说想做什么，做完后说「以后都这样做」。"
                      : "Ask for what you need. Afterwards say “Do it this way from now on”."}
                  </p>
                  <button
                    type="button"
                    className="primary-button"
                    onClick={() => {
                      close();
                      compose(zh ? "帮我做一个按钮，" : "Make me a button to ");
                    }}
                  >
                    {zh ? "做个新按钮" : "Make a Button"}
                  </button>
                  <details>
                    <summary>{zh ? "更多管理" : "Advanced"}</summary>
                    <button type="button" onClick={() => go("library")}>
                      {zh ? "工具库与步骤" : "Routines and Methods"}
                    </button>
                  </details>
                </>
              )}
            </FamilyDialog>
          )}
          {sheet === "records" && (
            <FamilyDialog title={history} zh={zh} close={close}>
              <input
                value={query}
                type="search"
                aria-label={zh ? "查找记录" : "Find Records"}
                placeholder={zh ? "按名称查找" : "Search by name"}
                onChange={(e) => setQuery(e.target.value)}
              />
              <div className="family-records">
                {records.map((t) => (
                  <button
                    type="button"
                    key={t.id}
                    onClick={() => openChat(t.conversationId!)}
                  >
                    <strong>
                      {t.routineId ? name(t.routineId) || t.title : t.title}
                    </strong>
                    <small>
                      {new Date(t.updatedAt).toLocaleDateString(
                        zh ? "zh-CN" : "en-AU",
                      )}
                    </small>
                  </button>
                ))}
                {!records.length && (
                  <p>
                    {zh ? "这里还没有匹配的记录。" : "No matching records."}
                  </p>
                )}
              </div>
            </FamilyDialog>
          )}
          {sheet === "arrange" && !modeId && (
            <ArrangeHome
              zh={zh}
              name={name}
              close={() => {
                close();
                void reload();
              }}
            />
          )}
        </>
      )}
    </section>
  );
}

function ArrangeHome({
  zh,
  name,
  close,
}: {
  zh: boolean;
  name: (id: string) => string;
  close: () => void;
}) {
  const [modes, setModes] = useState<Mode[]>([]);
  const [failed, setFailed] = useState(false);
  const [modeId, setMode] = useState<string | null>(null);
  const { home, busy, save, error } = useHome(modeId, zh);
  const [draft, setDraft] = useState<FamilyHome | null>(null);
  useEffect(() => {
    void fetchModes()
      .then(setModes)
      .catch(() => setFailed(true));
  }, []);
  useEffect(() => setDraft(home), [home]);
  const current = draft?.modeId === modeId ? draft : null;
  const target =
    modes.find((m) => m.id === modeId)?.name ?? (zh ? "我的首页" : "My Home");
  return (
    <FamilyDialog
      busy={busy}
      title={zh ? "布置首页" : "Edit Home"}
      close={() => {
        if (!busy) close();
      }}
      zh={zh}
    >
      <label>
        {zh ? "给谁布置" : "Whose Home"}
        <select
          disabled={busy}
          value={modeId ?? ""}
          onChange={(e) => setMode(e.target.value || null)}
        >
          <option value="">{zh ? "我的首页" : "My Home"}</option>
          {modes.map((m) => (
            <option key={m.id} value={m.id}>
              {m.name}
            </option>
          ))}
        </select>
      </label>
      {failed && (
        <p role="alert">
          {zh ? "暂时读不到其他模式。" : "Other modes could not be loaded."}
        </p>
      )}
      {error}
      {current && (
        <>
          <p>
            {modeId
              ? zh
                ? "这个模式可用下方选中的工具。其他权限保持原样。"
                : "This mode can use the selected tools within its existing permissions."
              : zh
                ? "最多放六个，位置由你决定。"
                : "Choose up to six. They stay in this order."}
          </p>
          <div className="family-grid">{current.pins.map(buttonPreview)}</div>
          {current.pins.map((id, i) => (
            <div className="family-row" key={id}>
              <strong>{name(id)}</strong>
              <div className="family-line">
                {i > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      const pins = current.pins.slice();
                      pins.splice(i, 1);
                      pins.splice(i - 1, 0, id);
                      setDraft({ ...current, pins });
                    }}
                  >
                    {zh ? "上移" : "Move Up"}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() =>
                    setDraft({
                      ...current,
                      pins: current.pins.filter((p) => p !== id),
                    })
                  }
                >
                  {zh ? "移出" : "Unpin"}
                </button>
              </div>
            </div>
          ))}
          <div className="family-line">
            {current.available
              .filter((id) => !current.pins.includes(id) && name(id))
              .map((id) => (
                <button
                  type="button"
                  key={id}
                  disabled={current.pins.length >= 6}
                  onClick={() =>
                    setDraft({ ...current, pins: [...current.pins, id] })
                  }
                >
                  ＋ {name(id)}
                </button>
              ))}
          </div>
          <div className="family-line">
            {(Object.keys(icons) as FamilyHome["icon"][]).map((id, i) => (
              <button
                key={id}
                type="button"
                aria-pressed={current.icon === id}
                aria-label={
                  (zh
                    ? ["太阳", "叶子", "月亮", "爱心"]
                    : ["Sun", "Leaf", "Moon", "Heart"])[i]
                }
                onClick={() => setDraft({ ...current, icon: id })}
              >
                {icons[id]}
              </button>
            ))}
          </div>
          <label className="family-check">
            <input
              type="checkbox"
              checked={current.hints}
              onChange={(e) =>
                setDraft({ ...current, hints: e.target.checked })
              }
            />
            {zh ? "显示说话示例" : "Show examples"}
          </label>
          <div className="family-line">
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                setDraft({
                  ...current,
                  pins: familyDefaults.filter((id) =>
                    current.available.includes(id),
                  ),
                  icon: "sun",
                  hints: true,
                })
              }
            >
              {zh ? "恢复默认" : "Restore Defaults"}
            </button>
            <button
              className="primary-button"
              type="button"
              disabled={busy}
              onClick={async () => {
                const { pins, revision, hints, icon } = current;
                if (
                  await save({
                    modeId,
                    revision,
                    pins,
                    hints,
                    icon,
                    action: "layout",
                  })
                )
                  close();
              }}
            >
              {zh ? "保存给 " : "Save for "}
              {target}
            </button>
          </div>
        </>
      )}
    </FamilyDialog>
  );
  function buttonPreview(id: string) {
    return (
      <span key={id} className="family-tile">
        {name(id)}
      </span>
    );
  }
}
