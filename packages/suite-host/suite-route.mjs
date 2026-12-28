export const planPath = "/v1/work/plan";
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
