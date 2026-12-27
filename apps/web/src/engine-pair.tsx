import { useState, useEffect, useRef } from "react";
import { MODEL_DEFAULT_CHANGED, useAssignments } from "./ai-assignments";
export {
  MODEL_DEFAULT_CHANGED,
  ADOPTED_MODELS_CHANGED,
} from "./ai-assignments";

import {
  setEngineChoice,
  type EngineChoiceValue,
  type EnginePairValue,
} from "./api";
import { useI18n } from "./i18n";
import { Picker, type PickerOption } from "./picker";
import { effortChoices, effortOptions, type Effort } from "./thinking-level";
import { newestModels } from "@vaenyx/contracts";
import { useModelDiscovery } from "./model-discovery";
import { showErrorToast } from "./toast";

const NONE = "__none__";
const DEFAULT_MODEL = "__default__";
/** The server's name for "follow the main model" (engine-slots.ts). */
export const FOLLOW_MAIN = "main";

/** A test belongs to the exact selection, never just the row it sits under. */
export function engineTestKey(
  slot: string,
  which: string,
  choice: EngineChoiceValue,
): string {
  return JSON.stringify([slot, which, choice.provider, choice.model ?? null, choice.effort ?? null]);
}

type Side = "primary" | "backup";
type Choice = EngineChoiceValue;
const localOnly = ["qwen-local", "windows-ocr", "sd-local"];
function kind(id: string) {
  if ([FOLLOW_MAIN, NONE].includes(id)) return id;
  if (["codex", "claude-sub"].includes(id)) return "subscription";
  return [...localOnly, "local", "local-media", "browser"].includes(id)
    ? "device"
    : "api";
}
function matches(a?: Choice | null, b?: Choice | null) {
  return !!a && !!b && a.provider === b.provider && a.model === b.model;
}

export function EnginePairPicker({
  slot,
  providerOptions,
  connected,
  accountModels,
  onChanged,
  renderUnder,
  renderTest,
  renderTestResult,
  probe,
  locked,
}: {
  slot: string;
  providerOptions: PickerOption[];
  connected: string[];
  accountModels: Record<string, string | undefined>;
  onChanged?: (pair: EnginePairValue) => void;
  renderUnder?: (side: Side, providerId: string | null) => React.ReactNode;
  renderTest?: (side: Side, choice: Choice | null) => React.ReactNode;
  renderTestResult?: (side: Side, choice: Choice | null) => React.ReactNode;
  probe: (side: Side, choice: Choice) => Promise<boolean>;
  locked: boolean;
}) {
  const zh = useI18n().lang === "zh";
  const { pairs, saved, catalogue, refresh, revision, directories, loadLevels } = useAssignments();
  const discovery = useModelDiscovery();
  const pair = pairs[slot];
  const [edit, setEdit] = useState<Side | null>(null);
  const [source, setSource] = useState("");
  const [provider, setProvider] = useState("");
  const [model, setModel] = useState(DEFAULT_MODEL);
  const [effort, setEffort] = useState<Effort>();
  const [busy, setBusy] = useState(false);
  const [consent, setConsent] = useState(false);
  const [notice, setNotice] = useState("");
  const current = useRef("");
  const snapshot = JSON.stringify([pair, pairs.chat]);
  useEffect(() => {
    current.current = snapshot;
    return () => {
      current.current = "";
    };
  }, [snapshot]);

  if (pair === undefined)
    return <p role="status">{zh ? "读取中…" : "Loading…"}</p>;
  if (!pair)
    return (
      <button type="button" className="door-copy" onClick={refresh}>
        {zh ? "重新读取" : "Retry"}
      </button>
    );
  const levelLabel = (level: Effort) => effortOptions([level], zh ? "zh" : "en")[0]!.label;
  const name = (id: string) =>
    providerOptions.find((p) => p.value === id)?.label.split(" · ")[0] ??
    ({ "qwen-local": "Qwen3-VL", "windows-ocr": "Windows OCR", "sd-local": "Stable Diffusion" } as Record<string, string>)[id] ?? id;
  const describe = (choice: Choice) =>
    choice.model
      ? <>{choice.model}{choice.effort && " · " + levelLabel(choice.effort)} <small>· {name(choice.provider)}</small></>
      : name(choice.provider);
  const offAllowed = !["text", "chat"].includes(slot);
  const primary = pair.primary?.provider ?? "";
  const options = providerOptions.filter(
    (p) => edit !== "backup" || p.value !== "browser",
  );
  const main = edit ? pairs.chat?.[edit] : null;
  const followAllowed =
    slot !== "chat" &&
    (slot === "text" ||
      (main && options.some((p) => p.value === main.provider && !p.disabled)));
  const restrict =
    edit === "backup" &&
    (localOnly.includes(primary) ||
      (slot === "voiceOutput" && ["browser", "local"].includes(primary)));
  const types: PickerOption[] = [
    { label: zh ? "订阅" : "Subscription", value: "subscription" },
    { label: "API", value: "api" },
    { label: zh ? "本机模型" : "Local Models", value: "device" },
  ].map((t) =>
    options.some((p) => kind(p.value) === t.value && !p.disabled)
      ? t
      : {
          ...t,
          disabled: true,
          label: t.label + (zh ? " · 不可用" : " · Unavailable"),
        },
  );
  if (followAllowed && !restrict)
    types.unshift({
      value: FOLLOW_MAIN,
      label:
        edit === "backup"
          ? zh
            ? "跟随主模型的备用"
            : "Follow Main Secondary"
          : zh
            ? "跟随主模型"
            : "Follow Main",
    });
  if (edit === "primary" && offAllowed)
    types.push({ value: NONE, label: zh ? "关闭" : "Off" });
  const accounts = options.filter((p) => kind(p.value) === source);
  const selected = accounts.find((p) => p.value === provider);
  const other = edit === "backup" ? pair.primary : pair.backup;
  const listed =
    provider === "workersai" && slot === "imageOutput"
      ? [
          "@cf/black-forest-labs/flux-1-schnell",
          "@cf/black-forest-labs/flux-2-klein-4b",
        ]
      : ["chat", "text", "vision"].includes(slot) &&
          !localOnly.includes(provider)
        ? (catalogue?.adopted[provider]?.map(entry => entry.id) ?? [])
        : [];
  const old =
    edit && pair[edit]?.provider === provider ? pair[edit]?.model : undefined;
  const account =
    slot === "chat" || slot === "text" ? accountModels[provider] : undefined;
  const ids = [
    ...new Set([
      ...listed,
      ...(old ? [old] : []),
      ...(account ? [account] : []),
    ]),
  ];
  const pinnedMain =
    slot === "chat" && edit === "primary" && !!(old || account);
  function repeats(id: string) {
    return (
      other?.provider === provider &&
      (other.model || account) === (id === DEFAULT_MODEL ? account : id)
    );
  }
  const finder = edit && selected && !selected.disabled && connected.includes(provider) &&
    !localOnly.includes(provider) && ["chat", "text", "vision"].includes(slot)
    ? discovery(provider, model, ids, (id, level) => pick(provider, id || old || account || DEFAULT_MODEL, level), busy || locked, effort)
    : null;
  const choices = [...(pinnedMain ? [] : [DEFAULT_MODEL]), ...ids].map(
    (id) => ({
      value: id,
      label:
        id === DEFAULT_MODEL
          ? [zh ? "默认型号" : "Default Model", account]
              .filter(Boolean)
              .join(" · ")
          : id,
      disabled: repeats(id),
    }),
  );
  for (const option of finder?.options ?? []) {
    choices.push({ ...option, disabled: repeats(option.value) });
  }
  // Never parse display labels or send a composite ID to a provider.
  const optionKey = (id: string, level?: Effort) => JSON.stringify([id, level]);
  const directory = directories[revision + ":" + provider]?.result;
  const levels = directory ? { [provider]: directory.efforts ?? [] } : {};
  const levelMissing = !!effort && !!levels[provider] &&
    !effortChoices(provider, model, levels).includes(effort);
  const archived = new Set(catalogue?.archived?.[provider] ?? []);
  const ordered = [
    ...newestModels(choices.filter(c => !archived.has(c.value)), c => c.value),
    ...newestModels(choices.filter(c => archived.has(c.value)), c => c.value),
  ];
  const menu = ordered.flatMap(({value: id, label, disabled}) => {
    const tiers = id === DEFAULT_MODEL ? [] : effortChoices(provider, id, levels);
    const variants: (Effort | undefined)[] = [undefined, ...tiers];
    if (id === model && effort && !tiers.includes(effort)) variants.push(effort);
    return variants.map(level => ({
      id, level, value: optionKey(id, level), disabled: disabled || (!!level && !tiers.includes(level)),
      label: level || tiers.length
        ? id + " · " + (level ? levelLabel(level) : zh ? "自动" : "Auto") + label.slice(id.length)
        : label,
    }));
  });
  const following = source === FOLLOW_MAIN;
  const off = source === NONE;
  const draft = off
    ? null
    : following
      ? followAllowed && !restrict
        ? main
        : null
      : selected && !selected.disabled && choices.some((c) => c.value === model)
        ? { provider, ...(model === DEFAULT_MODEL ? {} : { model, effort }) }
        : null;
  const duplicate =
    matches(other, draft) || (!!draft && !following && repeats(model));
  const needsConsent = restrict && !!draft && kind(draft.provider) !== "device";
  const resetsBackup =
    edit === "primary" &&
    !!pair.backup &&
    (off ||
      ((localOnly.includes(provider) ||
        (slot === "voiceOutput" && ["local", "browser"].includes(provider))) &&
        provider !== primary));
  const disabled = busy || locked || !!finder?.busy;
  function pick(id: string, pinned?: string, level?: Effort) {
    setEffort(level);
    if (kind(id) === "subscription" && connected.includes(id) && !directories[revision + ":" + id]?.result) {
      void loadLevels(id).catch(() => undefined);
    }
    setProvider(id);
    setModel(
      pinned ??
        (slot === "chat" && edit === "primary"
          ? accountModels[id] ||
            (pair?.primary?.provider === id ? pair.primary.model : undefined)
          : undefined) ??
        DEFAULT_MODEL,
    );
    setConsent(false);
    setNotice("");
  }
  function start(side: Side) {
    const choice = pair?.[side];
    setEdit(side);
    setSource(
      pair?.follows?.[side] ? FOLLOW_MAIN : choice ? kind(choice.provider) : "",
    );
    pick(choice?.provider ?? "", choice?.model, choice?.effort);
  }
  async function apply(which: Side, value: Choice | null) {
    if (finder?.busy || (value && finder?.candidate)) return;
    setBusy(true);
    setNotice("");
    try {
      if (value && (!draft || !(await probe(which, draft)))) return;
      if (current.current !== snapshot) {
        setNotice(
          zh ? "设置已变化，请重新选择。" : "Settings changed. Choose again.",
        );
        return;
      }
      const next = await setEngineChoice(
        slot,
        which,
        value,
        needsConsent && consent,
      );
      if (value && draft && (!matches(next[which], draft) || next[which]?.effort !== draft.effort)) {
        setNotice(zh ? "保存结果与选择不符，请重新读取。" : "Saved choice differs. Refresh and check again.");
        refresh();
        return;
      }
      saved(next);
      onChanged?.(next);
      setEdit(null);
      setNotice(zh ? "已保存" : "Saved");
      if (slot === "chat" || slot === "text")
        window.dispatchEvent(new Event(MODEL_DEFAULT_CHANGED));
    } catch (error) {
      showErrorToast(
        error instanceof Error
          ? error.message
          : zh
            ? "保存失败"
            : "Could not save.",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="engine-pair">
      {(["primary", "backup"] as const).map((side) => {
        const choice = pair[side];
        const editing = edit === side;
        const under = renderUnder?.(side, choice?.provider ?? null);
        const result = renderTestResult?.(
          side,
          editing ? (draft ?? null) : choice,
        );
        const prefix = slot + " " + side + " ";
        return (
          <div className="engine-pair-side" key={side} data-side={side}>
            <div className="assign-line">
              <strong>
                {side === "primary"
                  ? zh
                    ? "主用"
                    : "Primary"
                  : zh
                    ? "备用"
                    : "Secondary"}
              </strong>
              <span>
                {choice ? (choice.model || name(choice.provider)) : zh ? "未设置" : side === "primary" ? "Not Set" : "None"}
                {choice?.effort && " · " + levelLabel(choice.effort)}
                {(choice?.model || pair.follows?.[side]) && (
                  <small className="assign-source">
                    {[choice?.model && name(choice.provider), pair.follows?.[side] &&
                      (zh ? "跟随主模型" : "Follows Main")].filter(Boolean).join(" · ")}
                  </small>
                )}
              </span>
              {!editing && (
                <div className="assign-actions">
                  {renderTest?.(side, choice)}
                  <button
                    type="button"
                    disabled={busy || !!edit || (side === "backup" && !primary)}
                    onClick={() => start(side)}
                  >
                    {choice ? (zh ? "更改" : "Change") : (zh ? "选择" : "Choose")}
                  </button>
                </div>
              )}
            </div>
            {editing && (
              <div className="assign-editor">
                <div className="assign-path">
                  <Picker
                    ariaLabel={prefix + "type"}
                    value={source}
                    disabled={disabled}
                    options={[
                      {
                        value: "",
                        label: zh ? "选择连接类型" : "Choose Type",
                        disabled: true,
                      },
                      ...types,
                    ]}
                    onChange={(next) => {
                      setSource(next);
                      const valid = options.filter(
                        (p) => kind(p.value) === next && !p.disabled,
                      );
                      pick(valid.length === 1 ? valid[0]!.value : "");
                    }}
                  />
                  {source && !following && !off && (
                    <Picker
                      ariaLabel={prefix + "provider"}
                      value={provider}
                      disabled={disabled}
                      onChange={(id) => pick(id)}
                      options={[
                        {
                          value: "",
                          label: zh ? "选择供应商" : "Choose Provider",
                          disabled: true,
                        },
                        ...accounts.map((p) =>
                          p.disabled
                            ? p
                            : { value: p.value, label: name(p.value) },
                        ),
                      ]}
                    />
                  )}
                  {selected && !following && (
                    <Picker
                      ariaLabel={prefix + "model"}
                      value={optionKey(model, effort)}
                      disabled={disabled}
                      options={[...menu, ...(finder?.manualOption ?? [])]}
                      onChange={(value) => {
                        const option = menu.find(item => item.value === value);
                        if (!option) return finder?.choose(value);
                        if (finder) finder.choose(option.id, option.level);
                        else pick(provider, option.id, option.level);
                      }}
                    />
                  )}
                  {finder?.find}
                </div>
                {finder?.manual}
                {levelMissing && <small role="alert">
                  {zh ? "所选强度已不在目录中，请刷新或重新选择。" : "Level no longer listed. Refresh or choose another."}
                </small>}
                {following && (
                  <small>
                    {main
                      ? describe(main)
                      : zh
                        ? "主模型未设置此项"
                        : "Not set on Main"}
                  </small>
                )}
                {(draft || finder?.status) && (
                  <small>
                    {options
                      .find((p) => p.value === draft?.provider)
                      ?.label.split(" · ")
                      .slice(1)
                      .join(" · ")}
                    {finder?.status}
                  </small>
                )}
                {duplicate && (
                  <small role="alert">
                    {zh
                      ? "主用和备用请选择不同的型号。"
                      : "Choose a different model for Secondary."}
                  </small>
                )}
                {resetsBackup && (
                  <small>
                    {zh
                      ? "保存后会清除当前备用。"
                      : "Saving clears the current Secondary."}
                  </small>
                )}
                {needsConsent && (
                  <label>
                    <input
                      type="checkbox"
                      checked={consent}
                      disabled={disabled}
                      onChange={(e) => setConsent(e.target.checked)}
                    />
                    {zh
                      ? "允许本机处理失败时将内容交给所选云端备用，可能收费。"
                      : "Allow this remote Secondary to receive content if local processing fails. Charges may apply."}
                  </label>
                )}
                {locked && !busy && (
                  <small>
                    {zh
                      ? "请先开启此项并等待测试结束。"
                      : "Enable this task and wait for any running test."}
                  </small>
                )}
                <div className="assign-actions">
                  {finder?.archive}
                  {side === "backup" && (choice || pair.follows?.backup) && (
                    <button
                      type="button"
                      disabled={disabled}
                      className="assign-clear"
                      onClick={() => void apply(side, null)}
                    >
                      {zh ? "清除" : "Clear"}
                    </button>
                  )}
                  {finder?.candidate ? finder.admit(disabled || levelMissing || !draft || duplicate || (needsConsent && !consent)) : <button
                    className="assign-save"
                    type="button"
                    disabled={
                      busy || levelMissing || !!finder?.busy ||
                      (!off &&
                        (locked ||
                          !draft ||
                          duplicate ||
                          (needsConsent && !consent)))
                    }
                    onClick={() =>
                      void apply(
                        side,
                        following ? { provider: FOLLOW_MAIN } : (draft ?? null),
                      )
                    }
                  >
                    {busy
                      ? zh
                        ? "处理中…"
                        : "Working…"
                      : off
                        ? zh
                          ? "保存"
                          : "Save"
                        : zh
                          ? "测试并保存"
                          : "Test & Save"}
                  </button>}
                  <button
                    type="button"
                    disabled={busy || !!finder?.busy}
                    onClick={() => {
                      setEdit(null);
                      setNotice("");
                    }}
                  >
                    {zh ? "取消" : "Cancel"}
                  </button>
                </div>
              </div>
            )}
            {result && <div className="engine-pair-result">{result}</div>}
            {!editing && under && (
              <details className="engine-pair-under">
                <summary>{zh ? "音色" : "Voice Options"}</summary>
                {under}
              </details>
            )}
          </div>
        );
      })}
      {notice && <small role="status">{notice}</small>}
    </div>
  );
}
