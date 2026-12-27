import { useEffect, useState } from "react";
import type { AppProfile, RelayConnectRequestView } from "@vaenyx/contracts";
import { useI18n } from "./i18n.js";
import { postApproval } from "./RelayPhoneApproval.js";

async function request<T>(path: string, body?: unknown): Promise<T> {
  const response = await fetch(path, {
    method: body === undefined ? "GET" : "POST",
    credentials: "same-origin",
    cache: "no-store",
    headers: body === undefined ? {} : { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const result = await response.json();
  if (!response.ok)
    throw new Error(
      typeof result.error === "string"
        ? result.error
        : "Connection request failed.",
    );
  return result as T;
}

export function RelayConnectPanel({ requestId }: { requestId: string }) {
  const { lang } = useI18n(),
    zh = lang === "zh";
  const [entry, setEntry] = useState<RelayConnectRequestView | null>(null);
  const [profiles, setProfiles] = useState<AppProfile[]>([]);
  const [selected, setSelected] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [finished, setFinished] = useState(false);
  const [phoneApproved, setPhoneApproved] = useState(false);
  useEffect(() => {
    let active = true;
    if (!/^[A-Za-z0-9_-]{43}$/.test(requestId)) {
      setError("RELAY_CONNECT_INVALID_REQUEST");
      return;
    }
    request<RelayConnectRequestView>("/v1/app-profiles/connect/" + requestId)
      .then(async (value) => {
        const apps = value.account_scope
          ? []
          : await request<AppProfile[]>("/v1/app-profiles");
        if (active) {
          setEntry(value);
          setProfiles(
            apps.filter(
              (p) => p.kind === "relay" && p.enabled && !p.personalEngine,
            ),
          );
        }
      })
      .catch((e: unknown) => {
        if (active)
          setError(
            e instanceof Error ? e.message : "Connection request failed.",
          );
      });
    return () => {
      active = false;
    };
  }, [requestId]);
  async function act(approve: boolean) {
    if (!entry || busy || finished || entry.status !== "pending") return;
    setBusy(true);
    setError("");
    try {
      if (!approve) {
        await request("/v1/app-profiles/connect/" + requestId + "/deny", {});
        setFinished(true);
        return;
      }
      const result = await request<{
        approved?: boolean;
        code: string;
        state: string;
        return_uri: string;
      }>("/v1/app-profiles/connect/" + requestId + "/approve", {
        profile_id: entry.personal ? "new" : selected,
        confirmation: entry.personal?.confirmation,
        confirmed_origin: entry.client_origin,
      });
      setFinished(true);
      if (entry.phone_approval) {
        if (result.approved !== true)
          throw Error("RELAY_CONNECT_INVALID_REQUEST");
        setPhoneApproved(true);
        return;
      }
      // No credential or handover code in a URL, clipboard, browser store or log.
      // The server-approved exact destination receives only a short-lived PKCE-bound code.
      if (
        result.return_uri !== entry.return_uri ||
        new URL(result.return_uri).origin !== entry.client_origin
      )
        throw new Error("RELAY_CONNECT_ORIGIN_MISMATCH");
      postApproval(
        entry.client_origin,
        entry.return_uri,
        result.code,
        result.state,
      );
    } catch (e) {
      // Approval responses are single-use; an uncertain response is never retried here.
      setFinished(true);
      setError(e instanceof Error ? e.message : "Connection request failed.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <main className="loading-screen">
      <section style={{ maxWidth: 600, width: "100%", padding: 24 }}>
        <h1>{zh ? "连接你的 App" : "Connect Your App"}</h1>
        <p>
          {zh
            ? "仅批准你刚刚发起的连接。请先核对接收网站。"
            : "Check the receiving website. Only approve a connection you started."}
        </p>
        {error && <p role="alert">{error}</p>}
        {entry ? (
          <>
            {entry.phone_approval && (
              <p>
                {zh
                  ? "批准后，发起连接的电脑会获得权限。只批准你自己电脑上显示的二维码。"
                  : "This grants access to the requesting computer. Only approve a code on your own computer."}
              </p>
            )}
            <p>
              {zh ? "请求方自报名称" : "Name Supplied By Requester"}:{" "}
              <strong>{entry.client_name}</strong>
            </p>
            <p>
              {zh ? "接收网站" : "Receiving Website"}:{" "}
              <strong style={{ overflowWrap: "anywhere" }}>
                {entry.client_origin}
              </strong>
            </p>
            <p style={{ overflowWrap: "anywhere" }}>
              {zh ? "返回地址" : "Return Address"}: {entry.return_uri}
            </p>
            {entry.account_scope ? (
              <section>
                <h2>
                  {zh ? "账号标识" : "Account Reference"} ·{" "}
                  {entry.account_scope.slice(-8)}
                </h2>
                {entry.personal?.blocked || !entry.personal ? (
                  <p role="alert">
                    {entry.personal?.blocked === "relay_off"
                      ? zh
                        ? "请在「AI 设置 → 连接 App」打开开关，然后重新连接。"
                        : "Turn on App Relay in AI Settings, then reconnect."
                      : entry.personal?.blocked === "sign_in"
                        ? zh
                          ? "请在 Vaenyx 登录App Relay 的订阅，再连接。"
                          : "Sign in to the App Relay subscription in Vaenyx, then reconnect."
                        : zh
                          ? "此连接需要将App Relay 订阅设为已登录的 Codex 或 Claude 订阅。不会使用付费 API。"
                          : "Select a signed-in Codex or Claude subscription as your App Relay subscription. This connection cannot use paid APIs."}
                  </p>
                ) : (
                  <>
                    <strong>
                      {zh ? "跟随 Vaenyx" : "Follow Vaenyx"} ·{" "}
                      {entry.personal.engine === "openai-cli"
                        ? "Codex"
                        : "Claude"}{" "}
                      ·{" "}
                      {entry.personal.model ||
                        (zh ? "订阅默认型号" : "Subscription Default")}
                    </strong>
                    <p>
                      {zh
                        ? "只给本人使用。此网站可使用这份订阅的可用功能，也能选择同一订阅的其他型号。调用会消耗订阅额度。"
                        : "For your own use only. This website can use available features and choose other models on this subscription. Requests consume your allowance."}
                    </p>
                    <p>
                      {zh
                        ? "单独授权，可随时在「连接 App」吊销。网站不会收到你的登录密码、记忆或其他对话。"
                        : "Revoke this connection separately in App Relay. Your sign-in password, memory and other chats stay private."}
                    </p>
                  </>
                )}
              </section>
            ) : (
              <>
                <ul>
                  <li>
                    {zh
                      ? "交接现有 App Key；不改变它的权限、型号或订阅登录。"
                      : "Hands over the existing App Key without changing its permissions, model or subscription login."}
                  </li>
                  <li>
                    {zh
                      ? "这不是当前设备专用钥匙。轮换或撤销会影响同一 App 的其他设备。"
                      : "This is not a device-only key. Rotating or revoking it affects other devices using this app key."}
                  </li>
                  <li>
                    {zh
                      ? "不运行研究，不传递 Owner 记忆、其他会话或业务资料。"
                      : "Does not run research or transfer Owner memory, other conversations or business data."}
                  </li>
                </ul>
                <label>
                  {zh ? "已有 App" : "Existing App"}
                  <select
                    value={selected}
                    disabled={busy || finished || entry.status !== "pending"}
                    onChange={(e) => setSelected(e.target.value)}
                  >
                    <option value="">{zh ? "请选择" : "Choose An App"}</option>
                    {profiles.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.displayName ? p.displayName + " · " + p.name : p.name}
                      </option>
                    ))}
                  </select>
                </label>
                {!profiles.length && (
                  <p>
                    {zh
                      ? "没有可用 App。请先到设置创建或启用 Relay App。"
                      : "No eligible app. Create or enable a Relay App in Settings first."}
                  </p>
                )}
              </>
            )}
            <p>
              <button
                disabled={
                  (entry.account_scope
                    ? !entry.personal || !!entry.personal.blocked
                    : !selected) ||
                  busy ||
                  finished ||
                  entry.status !== "pending"
                }
                onClick={() => void act(true)}
              >
                {busy
                  ? zh
                    ? "处理中…"
                    : "Working…"
                  : entry.phone_approval
                    ? zh
                      ? "批准电脑连接"
                      : "Approve Computer"
                    : zh
                      ? "批准并返回 App"
                      : "Approve And Return To App"}
              </button>{" "}
              <button
                disabled={busy || finished || entry.status !== "pending"}
                onClick={() => void act(false)}
              >
                {zh ? "拒绝" : "Deny"}
              </button>
            </p>
            {phoneApproved ? (
              <p role="status">
                {zh
                  ? "已批准，请回到电脑查看连接结果。"
                  : "Approved. Check the connection on your computer."}
              </p>
            ) : (
              (finished || entry.status !== "pending") && (
                <p>
                  {zh
                    ? "此请求已结束。如未完成，请回到 App 重新发起连接。"
                    : "This request has ended. If needed, start a new connection from your app."}
                </p>
              )
            )}
          </>
        ) : (
          !error && (
            <p>{zh ? "正在读取连接请求…" : "Loading Connection Request…"}</p>
          )
        )}
        <a href="/?view=settings&ai=apps">{zh ? "返回设置" : "Back To Settings"}</a>
      </section>
    </main>
  );
}
