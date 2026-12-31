// The desktop capability is confined to the active owner tab. No generic URLs,
// proxy requests, project metadata, logged response bodies or automatic retries.
export const localPage = () =>
  (location.origin === "http://localhost:3000" ||
    location.origin === "http://127.0.0.1:3000") &&
  (location.pathname === "/" || location.pathname === "/index.html") &&
  !location.search &&
  window.top === window.self &&
  !navigator.userAgent.includes("VaenyxWorkspace/");

type Pair = { protocol: 1; version: string; token: string };
type Status = { protocol: 1; version: string; busy: boolean };
type Reply = {
  pair: Pair;
  status: Status;
  draft: { accepted: true };
  disconnect: { ok: true };
};
export type Action = keyof Reply;
export type Session = { token: string; until: number };

export class DesktopFailure extends Error {
  constructor(
    readonly status: number,
    readonly uncertain = false,
  ) {
    super("forge_unavailable");
  }
}

const safe = {
  credentials: "omit",
  redirect: "error",
  cache: "no-store",
  referrerPolicy: "no-referrer",
} as const;
const codePattern = /^[0-9]{8}$/;
function valid(action: Action, result: Record<string, unknown>) {
  if (!result || typeof result !== "object") return false;
  if (action === "draft") return result.accepted === true;
  if (action === "disconnect") return result.ok === true;
  if (
    result.protocol !== 1 ||
    typeof result.version !== "string" ||
    !result.version.trim() ||
    result.version.length > 100
  )
    return false;
  if (action === "status") return typeof result.busy === "boolean";
  return (
    typeof result.token === "string" &&
    /^[A-Za-z0-9._~+/-]{1,2048}={0,2}$/.test(result.token)
  );
}

export async function desktop<T extends Action>(
  action: T,
  session: Session | null,
  value: string,
  signal: AbortSignal,
  stillCurrent: () => boolean,
): Promise<Reply[T]> {
  if (!localPage()) throw new DesktopFailure(403);
  if (action === "pair" && !codePattern.test(value))
    throw new DesktopFailure(400);
  if (action === "draft" && (!value.trim() || [...value].length > 4000))
    throw new DesktopFailure(400);
  // Recheck an existing owner session without loading the user's workspace.
  const owner = await fetch("/v1/forge/local-owner", {
    ...safe,
    credentials: "same-origin",
    headers: { "X-Vaenyx-Action": "1" },
    signal,
  });
  if (owner.status !== 204) throw new DesktopFailure(403);
  if (signal.aborted || !stillCurrent()) throw new DesktopFailure(0);
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };
  if (action !== "pair") {
    if (!session || Date.now() >= session.until) throw new DesktopFailure(401);
    headers.Authorization = "Bearer " + session.token;
  }
  const body =
    action === "pair"
      ? { code: value }
      : action === "draft"
        ? { text: value }
        : {};
  try {
    const res = await fetch("http://127.0.0.1:18889/v1/" + action, {
      ...safe,
      mode: "cors",
      signal,
      method: "POST",
      headers,
      body: JSON.stringify(body),
    });
    if (!res.ok)
      throw new DesktopFailure(
        res.status,
        action === "draft" && res.status >= 500,
      );
    if (
      res.status !== 200 ||
      !/^application\/json\b/i.test(res.headers.get("content-type") ?? "")
    )
      throw new DesktopFailure(502, action === "draft");
    const data = await res.json();
    if (!valid(action, data)) throw new DesktopFailure(502, action === "draft");
    return data;
  } catch (error) {
    if (error instanceof DesktopFailure) throw error;
    throw new DesktopFailure(0, action === "draft");
  }
}
