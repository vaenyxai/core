import { useState, type ReactNode } from "react";
import type { FamilyHome, HomeList } from "@vaenyx/contracts";
import { planList, type ListDraft } from "./family-lists";

export function FamilyChecklist({
  home,
  start,
  save,
  busy,
  zh,
  voice,
}: {
  home: FamilyHome;
  start?: ListDraft;
  save: (lists: HomeList[]) => Promise<boolean>;
  busy: boolean;
  zh: boolean;
  voice?: (receive: (value: string) => void) => ReactNode;
}) {
  const lists = home.lists;
  const [draft, setDraft] = useState<ListDraft>(
    start ?? {
      name: lists[0]?.name ?? (zh ? "购物清单" : "Shopping List"),
      words: "",
    },
  );
  const [undo, setUndo] = useState<{
    lists: HomeList[];
    revision: number;
  } | null>(null);
  const [review, setReview] = useState(Boolean(start));
  const [note, setNote] = useState("");
  const current = lists.find(
    (l) => l.name.toLowerCase() === draft.name.trim().toLowerCase(),
  );
  const plan = (() => {
    try {
      return planList(lists, draft, zh);
    } catch (err) {
      return String((err as Error).message);
    }
  })();
  const write = async (next: HomeList[], undoing = false) => {
    if (busy) return;
    if (await save(next)) {
      setUndo(undoing ? null : { lists, revision: home.revision + 1 });
      setNote(undoing ? (zh ? "已撤销" : "Undone") : zh ? "已保存" : "Saved");
      setReview(false);
      setDraft({ ...draft, words: "" });
    }
  };
  function choose(name: string) {
    setDraft({ name, words: "" });
    setReview(false);
    setNote("");
  }
  return (
    <>
      <div className="family-line">
        {lists.map((l) => (
          <button
            type="button"
            key={l.name}
            aria-pressed={l === current}
            disabled={busy || !!draft.words}
            onClick={() => choose(l.name)}
          >
            {l.name}
          </button>
        ))}
        {lists.length < 12 && (
          <button
            type="button"
            disabled={busy || !!draft.words}
            onClick={() => choose("")}
          >
            {zh ? "＋ 新清单" : "+ New List"}
          </button>
        )}
      </div>
      <label>
        {zh ? "清单名称" : "List Name"}
        <input
          maxLength={48}
          disabled={busy}
          value={draft.name}
          onChange={(e) => {
            setReview(false);
            setDraft({ ...draft, name: e.target.value });
          }}
        />
      </label>
      <label>
        {zh ? "要记下什么？" : "What do you need?"}
        <textarea
          rows={2}
          value={draft.words}
          disabled={busy}
          placeholder={zh ? "例如　鸡蛋、牛奶、面包" : "Eggs, milk, bread"}
          onChange={(e) => {
            setReview(false);
            setDraft({ ...draft, words: e.target.value });
          }}
        />
      </label>
      <div className="family-line">
        {voice?.((words) => {
          setDraft({
            ...draft,
            words: [draft.words, words].filter(Boolean).join("，"),
          });
          setReview(true);
        })}
        {!review ? (
          <button
            type="button"
            className="primary-button"
            disabled={busy || (!draft.words.trim() && !!current)}
            onClick={() => setReview(true)}
          >
            {zh ? "看一下" : "Preview"}
          </button>
        ) : null}
        {draft.words && (
          <button
            type="button"
            disabled={busy}
            onClick={() => choose(draft.name)}
          >
            {zh ? "取消" : "Cancel"}
          </button>
        )}
      </div>
      {review &&
        (typeof plan === "string" ? (
          <p role="alert">{plan}</p>
        ) : (
          <section className="family-preview">
            <strong>{draft.name}</strong>
            {plan.changes.length ? (
              plan.changes.map((text, i) => <div key={i}>{text}</div>)
            ) : (
              <p>
                {zh ? "已经记好了，没有重复添加。" : "Already on your list."}
              </p>
            )}
            {!!plan.changes.length && (
              <button
                className="primary-button"
                type="button"
                disabled={busy}
                onClick={() => void write(plan.next)}
              >
                {zh ? "确认保存" : "Save Changes"}
              </button>
            )}
          </section>
        ))}
      <div className="family-line">
        <span role="status">{note}</span>
        {undo?.revision === home.revision && (
          <button
            type="button"
            disabled={busy}
            onClick={() => void write(undo.lists, true)}
          >
            {zh ? "撤销上一步" : "Undo"}
          </button>
        )}
      </div>
      {current && (
        <>
          <h3>
            {current.name} · {current.items.filter((i) => !i.done).length}{" "}
            {zh ? "项待办" : "left"}
          </h3>
          {current.items.map((item, i) => (
            <div key={i} className="family-row">
              <label className="family-check">
                <input
                  type="checkbox"
                  checked={item.done}
                  disabled={busy || !!draft.words}
                  onChange={() =>
                    void write(
                      lists.map((l) =>
                        l !== current
                          ? l
                          : {
                              ...l,
                              items: l.items.map((v, j) =>
                                j === i ? { ...v, done: !v.done } : v,
                              ),
                            },
                      ),
                    )
                  }
                />
                {item.done ? <s>{item.text}</s> : item.text}
              </label>
              <button
                type="button"
                aria-label={(zh ? "移除 " : "Remove ") + item.text}
                disabled={busy || !!draft.words}
                onClick={() =>
                  void write(
                    lists.map((l) =>
                      l !== current
                        ? l
                        : { ...l, items: l.items.filter((_, j) => i !== j) },
                    ),
                  )
                }
              >
                {zh ? "移除" : "Remove"}
              </button>
            </div>
          ))}
          {!current.items.length && (
            <button
              type="button"
              disabled={busy || !!draft.words}
              onClick={() => void write(lists.filter((l) => l !== current))}
            >
              {zh ? "移除空清单" : "Remove Empty List"}
            </button>
          )}
        </>
      )}
    </>
  );
}
