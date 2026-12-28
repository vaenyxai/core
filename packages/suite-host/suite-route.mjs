export const planPath = "/v1/work/plan";
// Only called after the local settings owner has authenticated. Never use a
// browser-provided destination, expose member sessions or issue a work ticket.
export function workSettings(host, req) {
  const h = req.headers;
  if (
    req.socket.remoteAddress !== "127.0.0.1" ||
    !["127.0.0.1", "localhost"].some(
      (name) => h.host === name + ":" + req.socket.localPort,
    ) ||
    (h.origin && h.origin !== "http://" + h.host) ||
    (h["sec-fetch-site"] && h["sec-fetch-site"] !== "same-origin") ||
    Object.keys(h).some((k) =>
      /^(?:forwarded$|via$|x-real-ip$|x-forwarded-|tailscale-|cf-)/.test(k),
    )
  )
    return null;
  const origin = host?.suiteOrigin;
  if (!origin) return { site: null };
  const url = new globalThis.URL(origin);
  if (url.origin !== origin || url.protocol !== "https:") return null;
  return { site: origin + "/#ai" };
}
export async function planRequest(host, req, read) {
  const h = req.headers;
  const headers = { "Cache-Control": "no-store", Vary: "Origin" };
  const deny = () => ({ status: 403, headers, body: { error: "work_denied" } });
  if (
    !host ||
    req.url !== planPath ||
    req.socket.remoteAddress !== "127.0.0.1" ||
    h.host !== "127.0.0.1:" + req.socket.localPort ||
    h.origin !== host.suiteOrigin ||
    Object.keys(h).some(
      (k) =>
        [
          "cookie",
          "authorization",
          "forwarded",
          "via",
          "proxy-authorization",
          "x-real-ip",
        ].includes(k) || /^(x-forwarded-|tailscale-|cf-)/.test(k),
    )
  )
    return deny();
  headers["Access-Control-Allow-Origin"] = host.suiteOrigin;
  if (req.method === "OPTIONS") {
    if (
      h["access-control-request-method"] !== "POST" ||
      h["access-control-request-headers"]
        ?.toLowerCase()
        .split(",")
        .some((k) => k.trim() !== "content-type")
    )
      return deny();
    return {
      status: 204,
      headers: {
        ...headers,
        "Access-Control-Allow-Methods": "POST",
        "Access-Control-Allow-Headers": "Content-Type",
        "Access-Control-Allow-Private-Network": "true",
      },
    };
  }
  if (
    req.method !== "POST" ||
    h["content-type"]?.split(";")[0] !== "application/json"
  )
    return deny();
  try {
    return { status: 200, headers, body: await host.invoke(await read()) };
  } catch {
    return deny();
  }
}
