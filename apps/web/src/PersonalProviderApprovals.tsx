import { useState } from "react";

type Provider = {
  id: string;
  name: string;
  connected: boolean;
  approved: boolean;
  approval_stale: boolean;
  connection_revision: string | null;
  billing: "local" | "provider_account";
};

export function PersonalProviderApprovals({ profileId, zh }: { profileId: string; zh: boolean }) {
  const path = "/v1/app-profiles/" + encodeURIComponent(profileId) + "/personal-providers";
  const [items, setItems] = useState<Provider[] | null>(null);
  const [choice, setChoice] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const selected = items?.find(p => p.id === choice);
  async function request(change?: { provider: string; enabled: boolean; revision: string | null }) {
    setBusy(true);
    setError("");
    try {
      const response = await fetch(path, {
        method: change ? "PUT" : "GET",
        credentials: "same-origin",
        cache: "no-store",
        headers: change ? { "content-type": "application/json", "x-vaenyx-action": "1" } : {},
        body: change ? JSON.stringify(change) : undefined,
      });
      const result = await response.json();
      if (!response.ok) throw Error(result.error || "RELAY_PROVIDER_APPROVAL_FAILED");
      setItems(result.providers);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "RELAY_PROVIDER_APPROVAL_FAILED");
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="door-app-engines">
      <div className="door-engine-line">
        <strong>{zh ? "供应商权限" : "Provider Access"}</strong>
        <button className="door-copy" disabled={busy} type="button" onClick={() => void request()}>
          {busy ? (zh ? "处理中…" : "Working…") : items ? (zh ? "刷新" : "Refresh") : (zh ? "管理供应商" : "Manage Providers")}
        </button>
      </div>
      {items && (
        <>
          <label>
            {zh ? "供应商" : "Provider"}{" "}
            <select value={choice} disabled={busy} onChange={e => setChoice(e.target.value)}>
              <option value="">{zh ? "选择供应商" : "Choose Provider"}</option>
              {items.filter(p => p.connected || p.approval_stale).map(p => (
                <option value={p.id} key={p.id}>
                  {p.name} · {p.approved ? (zh ? "已批准" : "Approved") :
                    p.approval_stale ? (zh ? "需重新批准" : "Approval Required") :
                    (zh ? "未批准" : "Not Approved")}
                </option>
              ))}
            </select>
          </label>
          {selected && (
            <div className="door-engine-line">
              <span>{selected.billing === "provider_account"
                ? (zh ? "此 App 的调用可计入这把 API Key 的账单。"
                  : "Calls from this App may be billed to this API Key.")
                : (zh ? "此 App 可以调用本机配置的模型。" : "This App can use the configured local models.")}</span>
              <button
                className="door-copy"
                type="button"
                disabled={busy || (!selected.connected && !selected.approval_stale)}
                onClick={() => void request({ provider: selected.id,
                  enabled: selected.connected && !selected.approved,
                  revision: selected.connection_revision })}
              >
                {selected.approved || !selected.connected ? (zh ? "撤销" : "Revoke") : (zh ? "批准供应商" : "Approve Provider")}
              </button>
            </div>
          )}
          {!items.some(p => p.connected || p.approval_stale) &&
            <p>{zh ? "请先在 AI 设置连接 API Key 或本地模型。" : "Connect an API Key or local model in AI Settings first."}</p>}
        </>
      )}
      {error && <p role="alert">{error}</p>}
    </section>
  );
}
