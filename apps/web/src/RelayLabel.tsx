import { showSavedToast } from "./toast.js";
import { useState } from "react";
import type { AppProfile } from "@vaenyx/contracts";
import { renameRelayApp } from "./api";

export function RelayLabel({
  profile,
  zh,
  onChange,
  disabled,
}: {
  profile: AppProfile;
  disabled: boolean;
  zh: boolean;
  onChange: (value: string | null) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  async function save(name: string | null) {
    if (busy) return;
    setBusy(true);
    setFailed(false);
    try {
      const updated = await renameRelayApp(profile.id, name);
      onChange(updated.displayName);
      setDraft(null);
      showSavedToast(zh ? "名称已保存" : "Name saved");
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="ai-label">
      {draft === null ? (
        <button
          type="button"
          className="door-copy"
          disabled={disabled}
          onClick={() => setDraft(profile.displayName ?? profile.name)}
        >
          {zh ? "重命名" : "Rename"}
        </button>
      ) : (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            if (draft.trim())
              void save(draft.trim() === profile.name ? null : draft.trim());
          }}
        >
          <label>
            {zh
              ? "只更改这台 Vaenyx 里的显示名"
              : "Display Name In Vaenyx Only"}
            <input
              className="door-add-input"
              autoFocus
              onKeyDown={(e) => {
                if (e.key === "Escape" && !e.nativeEvent.isComposing) {
                  e.stopPropagation();
                  setDraft(null);
                  setFailed(false);
                }
              }}
              maxLength={80}
              required
              disabled={busy}
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
            />
          </label>
          <button
            className="door-copy"
            type="submit"
            disabled={!draft.trim() || busy}
          >
            {busy ? (zh ? "保存中…" : "Saving…") : zh ? "保存" : "Save"}
          </button>
          <button
            type="button"
            className="door-copy"
            disabled={busy}
            onClick={() => {
              setDraft(null);
              setFailed(false);
            }}
          >
            {zh ? "取消" : "Cancel"}
          </button>
          {profile.displayName && (
            <button
              type="button"
              className="door-copy"
              disabled={busy}
              onClick={() => void save(null)}
            >
              {zh ? "恢复原名" : "Reset Name"}
            </button>
          )}
          {failed && (
            <p role="alert">
              {zh
                ? "未保存，请核对名称和登录状态。"
                : "Not saved. Check the name and your sign-in."}
            </p>
          )}
        </form>
      )}
    </div>
  );
}
