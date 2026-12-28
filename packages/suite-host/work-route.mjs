// A host-side connection for trusted, local callers. Neither the personal
// App token nor an Owner session can identify a company member. The host
// consumes a separate short-lived work ticket for each operation.
export const workPath = "/v1/work/openai/app-server";

export async function workRequest(host, req, body) {
  const deny = { error: "denied" };
  const headers = req.headers;
  if (
    !host ||
    req.socket.remoteAddress !== "127.0.0.1" ||
    req.url !== workPath ||
    req.method !== "POST" ||
    headers.host !== "127.0.0.1:" + req.socket.localPort ||
    headers.origin !== "http://" + headers.host ||
    Object.keys(headers).some(
      (name) =>
        name === "forwarded" ||
        name.startsWith("x-forwarded-") ||
        name.startsWith("tailscale-"),
    ) ||
    headers["content-type"]?.split(";")[0] !== "application/json" ||
    !/^Bearer vxw1\.[A-Za-z0-9_-]{43}$/.test(headers.authorization ?? "") ||
    !body ||
    typeof body !== "object" ||
    Array.isArray(body) ||
    ![
      "begin",
      "confirm",
      "status",
      "models",
      "submit",
      "read",
      "disconnect",
    ].includes(body.op) ||
    Object.keys(body).some(
      (k) =>
        !["op", "generation", "job"].includes(k) ||
        typeof body[k] !== "string" ||
        !/^[\w-]{1,96}$/.test(body[k]),
    )
  )
    return deny;
  try {
    return await host.dispatch(headers.authorization, body);
  } catch {
    return { error: "work_unavailable" };
  }
}
