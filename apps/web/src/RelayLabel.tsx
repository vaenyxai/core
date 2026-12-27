import { useRef, useState, type ReactNode } from "react";
import type { AppProfile } from "@vaenyx/contracts";
import { renameRelayApp } from "./api";
import { showSavedToast } from "./toast.js";

export function RelayLabel({
  profile,
  zh,
  onChange,
  disabled,
  confirming,
  disconnect,
  usage,
}: {
  profile: AppProfile;
  disabled: boolean;
  confirming: boolean;
  disconnect: ReactNode;
  usage: ReactNode;
  zh: boolean;
  onChange: (value: string | null) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const rename = useRef<HTMLButtonElement>(null);
  const label = profile.displayName || profile.name;
  const original =
    profile.displayName && profile.displayName !== profile.name
      ? label + " · " + profile.name
      : label;

  function finish() {
    setDraft(null);
    setFailed(false);
    requestAnimationFrame(() => rename.current?.focus({ preventScroll: true }));
  }

  async function save(name: string) {
    if (busy || disabled || (!name && !profile.displayName)) return;
    if (name === label) {
      finish();
      return;
    }
    setBusy(true);
    setFailed(false);
    try {
      const updated = await renameRelayApp(
        profile.id,
        !name || name === profile.name ? null : name,
      );
      onChange(updated.displayName);
      finish();
      showSavedToast(zh ? "名称已保存" : "Name saved");
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  if (draft === null)
    return (
      <div className="pair-line" role="group" aria-label={original}>
        <span className="pair-name" title={original}>
          {label}
        </span>
        <div className="pair-tools">
          {!confirming && usage}
          {!confirming && (
            <button
              ref={rename}
              type="button"
              className="door-copy"
              disabled={disabled}
              onClick={() => setDraft(label)}
            >
              {zh ? "重命名" : "Rename"}
            </button>
          )}
          {disconnect}
        </div>
      </div>
    );

  return (
    <form
      className="pair-line"
      aria-label={original}
      onSubmit={(event) => {
        event.preventDefault();
        void save(draft.trim());
      }}
    >
      <input
        className="pair-input"
        autoFocus
        aria-label={zh ? "Vaenyx 显示名" : "Vaenyx Display Name"}
        title={original}
        placeholder={profile.name}
        onFocus={(e) => e.currentTarget.select()}
        onKeyDown={(e) => {
          if (e.key === "Escape" && !e.nativeEvent.isComposing) {
            e.stopPropagation();
            finish();
          }
        }}
        maxLength={80}
        disabled={busy}
        value={draft}
        onChange={(event) => {
          setDraft(event.target.value);
          setFailed(false);
        }}
      />
      <div className="pair-tools">
        <button
          className="door-copy pair-save"
          type="submit"
          disabled={(!draft.trim() && !profile.displayName) || busy || disabled}
        >
          {busy ? (zh ? "保存中…" : "Saving…") : zh ? "保存" : "Save"}
        </button>
        <button
          type="button"
          className="door-copy"
          disabled={busy}
          onClick={finish}
        >
          {zh ? "取消" : "Cancel"}
        </button>
      </div>
      {failed && (
        <p role="alert">
          {zh
            ? "未保存，请核对名称和登录状态。"
            : "Not saved. Check the name and your sign-in."}
        </p>
      )}
    </form>
  );
}
