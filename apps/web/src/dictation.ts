import {
  protectedSpeech,
  safeVoiceTerm,
  type VoiceTerm,
} from "@vaenyx/contracts";

type Range = { start: number; end: number };
export type Fragment = Range & {
  dirty: boolean;
  pending: boolean;
  session: number;
};
type Mark = Range & {
  from: string;
  exclude: boolean;
  automatic: boolean;
  fragment: Fragment;
};
export type Selection = { start: number; end: number; kind: string };
export const limit = 20_000;

function changes(before: string, after: string, selection?: Selection) {
  if (selection) {
    let { start, end } = selection;
    if (start === end && after.length < before.length) {
      if (selection.kind.endsWith("Backward"))
        start -= before.length - after.length;
      else end += before.length - after.length;
    }
    if (
      start >= 0 &&
      end <= before.length &&
      after.length >= before.length - end + start &&
      after.startsWith(before.slice(0, start)) &&
      after.endsWith(before.slice(end))
    )
      return { start, end, selected: selection.end > selection.start };
  }
  let start = 0,
    end = before.length;
  while (start < Math.min(end, after.length) && before[start] === after[start])
    start++;
  while (
    end > start &&
    end + after.length - before.length > start &&
    before[end - 1] === after[end + after.length - before.length - 1]
  )
    end--;
  return { start, end, selected: false };
}

// Only offsets into the live composer. No replay log or second transcript.
export class Dictation {
  text = "";
  session = 0;
  fragments: Fragment[] = [];
  marks: Mark[] = [];
  // Unlearnable hand-typed spans, not the characters or sequence of keystrokes.
  private typed: Range[] = [];
  private continuation: Mark | undefined;
  reset(value: string) {
    this.text = value;
    this.fragments = [];
    this.marks = [];
    this.typed = [];
    this.continuation = undefined;
  }
  get dictated() {
    return this.fragments.length > 0;
  }
  append(raw: string, pause: number, overlap: boolean) {
    let next = raw.trim().replace(/([。！？!?])\s*(?=[^。！？!?])/gu, "$1\n");
    if (overlap && !this.fragments.at(-1)?.dirty && !protectedSpeech(next)) {
      for (
        let n = Math.min(32, next.length - 1, this.text.length);
        n >= 2;
        n--
      ) {
        if (this.text.endsWith(next.slice(0, n))) {
          next = next.slice(n);
          break;
        }
      }
    }
    const paragraph =
      pause >= 1100 ||
      /[。！？.!?][”"’]?$/u.test(this.text) ||
      this.text.split("\n").at(-1)!.length > 240;
    const join =
      !this.text || /\s$/u.test(this.text)
        ? ""
        : paragraph
          ? "\n"
          : /[\p{Script=Han}]$/u.test(this.text) &&
              /^\p{Script=Han}/u.test(next)
            ? ""
            : " ";
    const start = this.text.length;
    this.text += join + next;
    const f = {
      start,
      end: this.text.length,
      dirty: false,
      pending: true,
      session: this.session,
    };
    this.fragments.push(f);
    return f;
  }
  private shift(range: Range, delta: number) {
    range.start += delta;
    range.end += delta;
  }
  private rewrite(f: Fragment, value: string) {
    const delta = value.length - (f.end - f.start);
    for (const other of this.fragments)
      if (other !== f && other.start >= f.end) this.shift(other, delta);
    for (const r of this.typed) if (r.start >= f.end) this.shift(r, delta);
    for (const m of this.marks)
      if (m.fragment !== f && m.start >= f.end) this.shift(m, delta);
    this.text = this.text.slice(0, f.start) + value + this.text.slice(f.end);
    f.end += delta;
  }
  cancel() {
    for (const f of [...this.fragments].reverse()) {
      if (f.session === this.session && !f.dirty) this.rewrite(f, "");
    }
    this.marks = this.marks.filter((m) => m.fragment.session !== this.session);
    this.fragments = this.fragments.filter((f) => f.session !== this.session);
  }
  review(f: Fragment, terms: VoiceTerm[], heard?: string) {
    if (!this.fragments.includes(f) || !f.pending) return;
    f.pending = false;
    if (f.dirty) return;
    const input = this.text.slice(f.start, f.end);
    if (input.includes("\n") && heard)
      heard = heard.trim().replace(/([。！？!?])\s*(?=[^。！？!?])/gu, "$1\n");
    if (heard && (protectedSpeech(heard) || protectedSpeech(input))) {
      return input.trim().replace(/[，。！？,.!?\s]/gu, "") !==
        heard.replace(/[，。！？,.!?\s]/gu, "")
        ? "check"
        : undefined;
    }
    if (protectedSpeech(input)) return;
    // A second listen may confirm punctuation but never rewrite unfamiliar words.
    const plain = (s: string) => s.replace(/[，。！？,.!?\s]/gu, "");
    const source =
      heard &&
      plain(heard) === plain(input) &&
      !protectedSpeech(heard) &&
      !/[a-z]\s+[a-z]/i.test(input) &&
      !input.trim().includes("\n")
        ? input.slice(0, input.length - input.trimStart().length) + heard.trim()
        : input;
    const words = new Map(
      terms.filter(safeVoiceTerm).map((p) => [p.from, p.to]),
    );
    if (!words.size) {
      this.rewrite(f, source);
      return;
    }
    const keys = [...words.keys()].sort((a, b) => b.length - a.length);
    let delta = 0;
    const result = source.replace(
      new RegExp(keys.join("|"), "gu"),
      (from: string, index: number) => {
        const to = words.get(from)!;
        if (
          /[a-z]/i.test(from) &&
          (/[a-z]/i.test(source[index - 1] ?? "") ||
            /[a-z]/i.test(source[index + from.length] ?? ""))
        )
          return from;
        const start = f.start + index + delta;
        this.marks.push({
          start,
          end: start + to.length,
          from,
          fragment: f,
          exclude: false,
          automatic: true,
        });
        delta += to.length - from.length;
        return to;
      },
    );
    this.rewrite(f, result);
  }
  edit(next: string, selection?: Selection) {
    if (next === this.text) return;
    const { start, end, selected } = changes(this.text, next, selection);
    const delta = next.length - this.text.length,
      added = end - start + delta;
    const deleted = end - start <= 24 ? this.text.slice(start, end) : "";
    const undo = selection?.kind.startsWith("history");
    const f = this.fragments.find(
      (r) =>
        start >= r.start &&
        end <= r.end &&
        (end > start ||
          start < r.end ||
          this.marks.some((m) => m.fragment === r && m.end === start)),
    );
    const hit = this.marks.find(
      (m) =>
        m.fragment === f &&
        start >= m.start &&
        end <= m.end &&
        (start !== end ||
          (!m.automatic &&
            m === this.continuation &&
            !/\s/u.test(next.slice(start, start + added)))),
    );
    const back = this.marks.find(
      (m) =>
        m.fragment === f && m.start === end && m.end === end && added === 0,
    );
    const mark = hit ?? back;
    const unsafe =
      !f ||
      protectedSpeech(this.text.slice(f.start, f.end)) ||
      this.typed.some((r) => r.start < end && r.end > start);
    const candidate =
      !unsafe &&
      !undo &&
      !mark &&
      deleted &&
      deleted.length <= 24 &&
      (selected || !added);
    this.typed = this.typed.flatMap((r) => {
      if (r.start >= end) {
        this.shift(r, delta);
        return [r];
      }
      if (r.end <= start) return [r];
      return [
        {
          start: Math.min(start, r.start),
          end: Math.max(start + added, r.end + delta),
        },
      ];
    });
    if (added && !candidate && !mark) {
      const last = this.typed.at(-1);
      if (last && last.end === start) last.end += added;
      else this.typed.push({ start, end: start + added });
    }
    this.continuation = undefined;
    for (const r of this.fragments) {
      if (r === f) {
        r.dirty = true;
        r.end += delta;
      } else if (r.start >= end) this.shift(r, delta);
      else if (r.end > start) {
        r.dirty = true;
        r.start = Math.min(r.start, start);
        r.end = Math.max(start, r.end + delta);
      }
    }
    this.marks = this.marks.filter((m) => {
      if (undo) return false;
      if (m === mark && !unsafe) {
        this.continuation = m;
        if (back && !hit) {
          m.from = deleted + m.from;
          m.start = start;
        }
        m.end += delta;
        m.automatic = false;
        return m.from.length <= 24;
      }
      if (m.start === m.end) return false;
      if (m.start >= end) this.shift(m, delta);
      else if (m.end > start) return false;
      return true;
    });
    if (f && candidate) {
      this.marks.push({
        start,
        end: start + added,
        from: deleted,
        exclude: false,
        fragment: f,
        automatic: false,
      });
      this.continuation = this.marks.at(-1);
    }
    this.text = next;
    if (!next && !this.continuation) this.reset("");
  }
  tags() {
    if (protectedSpeech(this.text)) return [];
    return this.marks.flatMap((mark) => {
      const { fragment, from, start, end, exclude } = mark;
      const pair = { from, to: this.text.slice(start, end) };
      if (
        exclude ||
        !safeVoiceTerm(pair) ||
        protectedSpeech(this.text.slice(fragment.start, fragment.end))
      )
        return [];
      return [{ pair, mark }];
    });
  }
  pairs() {
    if (protectedSpeech(this.text)) return [];
    const map = new Map<string, VoiceTerm>();
    for (const { mark, pair } of this.tags())
      if (!mark.automatic) map.set(pair.from, pair);
    return [...map.values()];
  }
}
