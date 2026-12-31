import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import type { VoiceScope, VoiceTerm } from "@vaenyx/contracts";
import { dictionary, fetchVoiceStatus, transcribeAudio } from "./api";
import { capture, type Piece } from "./dictation-audio";
import { Dictation, limit, type Selection } from "./dictation";
import "./dictation.css";

export type VoiceDraft = {
  doc: Dictation;
  target?: VoiceScope;
  active?: boolean;
};
type Controls = {
  abort: AbortController;
  pause: (paused: boolean) => void;
  stop: () => void;
  retry: () => void;
  keep: () => void;
};
type Props = {
  draft: VoiceDraft;
  scope: VoiceScope;
  value: string;
  onValueChange: (s: string) => void;
  lang: string;
  busy: boolean;
  resumeListening?: number;
  handsFree?: boolean;
};
export function useDictation(
  {
    draft,
    scope,
    value,
    onValueChange,
    lang,
    busy,
    resumeListening,
    handsFree,
  }: Props,
  icon: ReactNode,
  quiet: () => void,
  prepare: () => void,
) {
  const zh = lang === "zh",
    doc = draft.doc;
  const cursor = useRef<{ start: number; end: number } | null>(null);
  const [phase, setPhase] = useState<
    "idle" | "opening" | "listening" | "paused" | "finishing" | "failed"
  >("idle");
  const [notice, warn] = useState("");
  const [panel, show] = useState(false),
    [personal, choose] = useState(false);
  const [words, list] = useState<VoiceTerm[]>([]);
  const [cloud, allow] = useState(false);
  const [, paint] = useState(0);
  const input = useRef<HTMLTextAreaElement>(null);
  const selection = useRef<Selection | null>(null);
  const composing = useRef(false);
  const pending = useRef<(() => void)[]>([]);
  const run = useRef<Controls | null>(null);
  const rev = useRef(0);
  const identity = JSON.stringify(scope);
  const target = personal ? { ...scope, projectId: null } : scope;
  const active = phase !== "idle";
  const loading = zh
    ? "无法读取词典，请重试"
    : "Dictionary unavailable. Try again.";
  const read = (s: VoiceScope) =>
    dictionary({ ...s, action: "list", pairs: [] });
  useLayoutEffect(() => {
    const pos = cursor.current;
    if (pos && input.current === document.activeElement)
      input.current?.setSelectionRange(pos.start, pos.end);
    cursor.current = null;
  });
  function preserve(start: number, end: number, fn: () => void) {
    const box = input.current;
    const before = doc.text.length;
    const pos =
      cursor.current ??
      (box && document.activeElement === box
        ? { start: box.selectionStart, end: box.selectionEnd }
        : null);
    fn();
    if (!pos || before === doc.text.length) return;
    const move = (n: number) =>
      n <= start
        ? n
        : n >= end
          ? n + doc.text.length - before
          : Math.min(n, end + doc.text.length - before);
    cursor.current = { start: move(pos.start), end: move(pos.end) };
  }
  function render() {
    onValueChange(doc.text);
    paint((n) => n + 1);
  }
  function apply(fn: () => void) {
    if (composing.current) pending.current.push(fn);
    else fn();
  }
  useLayoutEffect(() => {
    draft.target = target;
    draft.active = active;
    if (!busy && doc.text !== value) {
      doc.reset(value);
      paint((n) => n + 1);
    }
  }, [value, identity, personal, busy, active, doc]);
  useLayoutEffect(() => {
    const box = input.current;
    setPhase("idle");
    allow(false);
    choose(false);
    show(false);
    warn("");
    function before(e: Event) {
      if (box)
        selection.current = {
          start: box.selectionStart,
          end: box.selectionEnd,
          kind: (e as InputEvent).inputType ?? "",
        };
    }
    box?.addEventListener("beforeinput", before);
    const hide = () => {
      if (document.hidden) run.current?.stop();
    };
    document.addEventListener("visibilitychange", hide);
    return () => {
      box?.removeEventListener("beforeinput", before);
      document.removeEventListener("visibilitychange", hide);
      run.current?.abort.abort();
      run.current = null;
      pending.current = [];
      draft.active = false;
      rev.current++;
    };
  }, [draft]);
  useEffect(() => {
    list([]);
    if (!panel) return;
    const n = ++rev.current;
    void read(target).then(
      (p) => {
        if (n === rev.current) list(p);
      },
      () => {
        if (n === rev.current) warn(loading);
      },
    );
  }, [identity, panel, personal]);
  function cancel() {
    run.current?.abort.abort();
    run.current = null;
    pending.current = [];
    doc.cancel();
    render();
    setPhase("idle");
    warn("");
  }
  async function start() {
    if (run.current || busy || doc.text.length >= limit || document.hidden)
      return;
    if (!doc.text) doc.reset("");
    quiet();
    warn("");
    setPhase("opening");
    show(false);
    doc.session++;
    const abort = new AbortController(),
      signal = abort.signal;
    const queue: Piece[] = [];
    let working = false,
      stopping = false,
      drained = false,
      failed = false,
      reviewing = 0,
      heard = false,
      kept = false,
      gap = 0,
      skipped = false;
    let mic: Awaited<ReturnType<typeof capture>> | undefined;
    const terms = Promise.all([
      read({ ...scope, projectId: null }),
      scope.projectId ? read(scope) : Promise.resolve([]),
    ])
      .then(([a, b]) => [...a, ...b])
      .catch(() => {
        if (!signal.aborted) warn(loading);
        return [];
      });
    const local = fetchVoiceStatus()
      .then((s) => s.provider === "local-media")
      .catch(() => false);
    function finish() {
      if (
        !stopping ||
        !drained ||
        working ||
        reviewing ||
        queue.length ||
        signal.aborted
      )
        return;
      apply(() => {
        if (signal.aborted) return;
        run.current = null;
        setPhase("idle");
        if (kept)
          warn(
            zh
              ? "已保留文字。未识别的部分没有加入，请检查后再发送。"
              : "Text kept. The unrecognized part was not added. Check before sending.",
          );
        else if (!heard)
          warn(
            zh ? "没听到语音，请再说一次" : "No speech detected. Try again.",
          );
      });
    }
    async function process() {
      if (working || failed || signal.aborted) return;
      working = true;
      while (queue.length && !signal.aborted) {
        const part = queue[0]!;
        try {
          const reply = await transcribeAudio(
            part.audio,
            lang,
            undefined,
            signal,
          );
          signal.throwIfAborted();
          // Kept while this request was running: leave the text as it stands.
          if (kept) break;
          queue.shift();
          // Room noise can open a segment. It holds no words, so move on.
          if (!reply.text.trim()) {
            gap += part.pause;
            skipped = true;
            continue;
          }
          const pause = part.pause + gap,
            overlap = part.overlap && !skipped;
          gap = 0;
          skipped = false;
          heard = true;
          reviewing++;
          apply(() => {
            if (signal.aborted) return;
            preserve(doc.text.length, doc.text.length, () =>
              doc.append(reply.text, pause, overlap),
            );
            const fragment = doc.fragments.at(-1)!;
            render();
            if (doc.text.length >= limit) run.current?.stop();
            void (async () => {
              let second: string | undefined;
              const mode = (await local) ? "local" : cloud ? "cloud" : null;
              if (mode && !fragment.dirty && !signal.aborted) {
                try {
                  second = (
                    await transcribeAudio(
                      part.audio,
                      lang,
                      undefined,
                      signal,
                      mode,
                    )
                  ).text;
                } catch {
                  if (!signal.aborted)
                    warn(
                      zh
                        ? "复听失败，已保留初稿"
                        : "Review failed. First draft kept.",
                    );
                }
              }
              const pairs = await terms;
              if (signal.aborted) return;
              apply(() => {
                if (signal.aborted) return;
                preserve(fragment.start, fragment.end, () => {
                  if (doc.review(fragment, pairs, second) === "check") {
                    warn(
                      zh
                        ? "复听有差异，已保留初稿。请核对数字、否定词和指令。"
                        : "Review differs. First draft kept. Check numbers, negatives and instructions.",
                    );
                  }
                });
                render();
                reviewing--;
                finish();
              });
            })();
          });
        } catch {
          if (signal.aborted) return;
          if (kept) break;
          failed = true;
          run.current?.stop();
          setPhase("failed");
          warn(
            zh
              ? "有一段未识别，重试可能消耗额度。"
              : "A segment failed. Retry may use more allowance.",
          );
          break;
        }
      }
      working = false;
      finish();
    }
    run.current = {
      abort,
      pause(paused) {
        mic?.pause(paused);
        setPhase(paused ? "paused" : "listening");
      },
      stop() {
        if (stopping || signal.aborted) return;
        if (!mic) {
          cancel();
          return;
        }
        stopping = true;
        prepare();
        setPhase("finishing");
        void mic.stop().then(() => {
          drained = true;
          finish();
        });
      },
      retry() {
        failed = false;
        warn("");
        setPhase("finishing");
        void process();
      },
      keep() {
        kept = true;
        failed = false;
        queue.length = 0;
        warn("");
        setPhase("finishing");
        finish();
      },
    };
    try {
      mic = await capture(
        (part) => {
          if (kept) return;
          queue.push(part);
          if (!stopping && queue.length + reviewing >= 12) {
            run.current?.pause(true);
            warn(
              zh
                ? "转写较慢，已暂停，请稍后继续"
                : "Paused while transcription catches up.",
            );
          }
          void process();
        },
        () => run.current?.stop(),
        signal,
      );
      if (!signal.aborted) setPhase("listening");
    } catch {
      if (!signal.aborted) {
        cancel();
        warn(zh ? "麦克风不可用，请检查权限" : "Check microphone access.");
      }
    }
  }
  useEffect(() => {
    if (handsFree === false && run.current && !document.hidden) cancel();
  }, [handsFree]);
  const lastTurn = useRef(resumeListening);
  useEffect(() => {
    if (lastTurn.current === resumeListening) return;
    lastTurn.current = resumeListening;
    if (
      handsFree &&
      resumeListening &&
      !busy &&
      !document.hidden &&
      !document.querySelector("dialog[open], [role=dialog]")
    )
      void start();
  }, [resumeListening, handsFree, busy]);
  const mic = active ? (
    <span className="dictation-buttons">
      <span role="status">
        {phase === "opening"
          ? zh
            ? "打开中…"
            : "Opening…"
          : phase === "finishing"
            ? zh
              ? "正在整理…"
              : "Finishing…"
            : phase === "listening"
              ? zh
                ? "● 听写中"
                : "● Listening"
              : phase === "paused"
                ? zh
                  ? "已暂停"
                  : "Paused"
                : ""}
      </span>
      {phase === "failed" && (
        <>
          <button type="button" onClick={() => run.current?.retry()}>
            {zh ? "重试" : "Retry"}
          </button>
          {doc.text.trim() && (
            <button type="button" onClick={() => run.current?.keep()}>
              {zh ? "保留已有文字" : "Keep Text"}
            </button>
          )}
        </>
      )}
      {(phase === "listening" || phase === "paused") && (
        <>
          <button
            type="button"
            onClick={() => run.current?.pause(phase === "listening")}
          >
            {phase === "paused"
              ? zh
                ? "继续"
                : "Resume"
              : zh
                ? "暂停"
                : "Pause"}
          </button>
          <button type="button" onClick={() => run.current?.stop()}>
            {zh ? "停止听写" : "Stop Dictation"}
          </button>
        </>
      )}
      <button
        type="button"
        aria-label={zh ? "取消录音" : "Cancel recording"}
        onClick={cancel}
      >
        {zh ? "取消" : "Cancel"}
      </button>
    </span>
  ) : (
    <button
      aria-label={zh ? "点这里说话" : "Voice input"}
      className="mic-button mic-button--idle"
      disabled={busy || value.length >= limit}
      type="button"
      onClick={() => void start()}
    >
      {icon}
      <span className="family-caption">{zh ? "说话" : "Talk"}</span>
    </button>
  );
  const extra = (
    <div className="dictation-extras">
      {doc.tags().map(({ pair, mark }) => (
        <button
          type="button"
          className="term-chip"
          key={mark.start}
          disabled={busy}
          title={
            zh
              ? "仅排除本次学习，保留正文"
              : "Skip learning this time. Keep text."
          }
          onClick={() => {
            mark.exclude = true;
            paint((n) => n + 1);
          }}
        >
          {pair.from} → {pair.to} ×
        </button>
      ))}
      {notice && <span role="alert">{notice}</span>}
      {(active || doc.dictated || value.length >= limit) && (
        <span role="status">
          {value.length.toLocaleString()} / 20,000{" "}
          {value.length > limit && (zh ? "请分开发送" : "Split before sending")}
        </span>
      )}
      <button
        type="button"
        disabled={busy || active}
        aria-expanded={panel}
        onClick={() => show(!panel)}
      >
        {target.projectId
          ? zh
            ? "项目词典"
            : "Project Dictionary"
          : zh
            ? "个人词典"
            : "Personal Dictionary"}
      </button>
      {panel && (
        <div className="dictation-panel">
          {scope.projectId && (
            <label>
              <input
                type="checkbox"
                checked={personal}
                onChange={(e) => choose(e.target.checked)}
              />
              {zh ? "本次使用个人词典学习" : "Learn in Personal Dictionary"}
            </label>
          )}
          <label>
            <input
              type="checkbox"
              checked={cloud}
              onChange={(e) => allow(e.target.checked)}
            />
            {zh
              ? "同时允许云端复听（额外用量，可能收费）"
              : "Allow cloud review too (extra usage, may cost more)"}
          </label>
          <small>
            {zh
              ? "本地自动复听。发送才记词，× 只跳过本次学习。"
              : "Local review is automatic. Send to learn. × skips learning only."}
          </small>
          {!words.length && <small>{zh ? "暂无词条" : "No entries"}</small>}
          {words.map((pair) => (
            <div key={pair.from}>
              {pair.from} → {pair.to}
              <button
                type="button"
                disabled={busy}
                onClick={async () => {
                  const n = ++rev.current;
                  try {
                    const result = await dictionary({
                      ...target,
                      action: "remove",
                      pairs: [pair],
                    });
                    if (rev.current === n) list(result);
                  } catch {
                    warn(loading);
                  }
                }}
              >
                {zh ? "删除" : "Delete"}
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
  const handlers = {
    ref: input,
    "data-dictating": active,
    onCompositionStart() {
      composing.current = true;
    },
    onCompositionEnd() {
      queueMicrotask(() => {
        composing.current = false;
        pending.current.splice(0).forEach((f) => f());
      });
    },
    onChange(e: React.ChangeEvent<HTMLTextAreaElement>) {
      doc.edit(e.target.value, selection.current ?? undefined);
      selection.current = null;
      render();
    },
  };
  return { mic, extra, active, handlers };
}
