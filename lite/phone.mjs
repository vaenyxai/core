import http from "node:http";
import { once } from "node:events";
import { randomUUID } from "node:crypto";
import { problem } from "../packages/relay-client/protocol.mjs";
import { preflight, openRoute } from "./phone-network.mjs";

export function phoneAccess({ registry, read, info, agent, port = 3195 }) {
  let active,
    draft,
    starting = false,
    stopped = 0;
  const state = () =>
    active?.ready
      ? { url: "https://" + active.owner.host, login: active.owner.login }
      : {};
  function stop() {
    stopped++;
    draft = null;
    const current = active;
    if (!current) return;
    active = null;
    current.route?.close();
    current.server.close();
    current.server.closeAllConnections();
    registry.disconnectPhones();
  }
  async function manage(body, valid) {
    const action = body.action;
    if (action === "phone-status") return state();
    if (action === "phone-stop") {
      stop();
      return state();
    }
    if (starting || active) throw problem("busy");
    starting = true;
    try {
      const generation = stopped;
      const owner = await preflight(agent);
      if (stopped !== generation) throw problem("phone_confirm_required");
      if (!valid()) throw problem("unauthorized");
      if (action === "phone-check") {
        draft = { owner, id: randomUUID(), expires: Date.now() + 60000 };
        return { id: draft.id, login: owner.login, host: owner.host };
      }
      if (
        action !== "phone-enable" ||
        !draft ||
        body.id !== draft.id ||
        body.confirmed !== true ||
        Date.now() > draft.expires ||
        draft.owner.id !== owner.id ||
        draft.owner.login !== owner.login ||
        draft.owner.host !== owner.host
      )
        throw problem("phone_confirm_required");
      draft = null;
      const session = { owner, ready: false, pending: 0 };
      session.server = http.createServer(
        { requestTimeout: 10000, headersTimeout: 8000 },
        (req, res) => void serve(session, req, res),
      );
      active = session;
      try {
        session.server.listen(port, "127.0.0.1");
        await once(session.server, "listening");
        if (!valid() || active !== session) throw problem("unauthorized");
        session.route = openRoute({
          owner,
          agent,
          onStop() {
            if (active === session) stop();
          },
        });
        await session.route.ready();
        if (!valid() || active !== session) throw problem("unauthorized");
        session.ready = true;
        return state();
      } catch (error) {
        if (active === session) stop();
        if (error.code === "EADDRINUSE") throw problem("phone_port_busy");
        throw error;
      }
    } finally {
      starting = false;
    }
  }
  async function serve(session, req, res) {
    const send = (status, value) => {
      res.writeHead(status, {
        "content-type": "application/json",
        "cache-control": "no-store",
        "x-content-type-options": "nosniff",
      });
      res.end(JSON.stringify(value));
    };
    try {
      const path = req.url;
      const isProbe = req.method === "GET" && path === "/v1/companion";
      if (
        !isProbe &&
        !(
          req.method === "POST" &&
          ["/v1/phone/start", "/v1/phone/claim", "/v1/phone/run"].includes(path)
        )
      )
        return send(404, { error: "not_found" });
      if (
        req.headers.origin !== undefined ||
        req.headers.forwarded !== undefined ||
        req.headers.cookie !== undefined ||
        (!isProbe && req.headers["x-vaenyx-companion"] !== "1")
      )
        return send(403, { error: "phone_native_required" });
      if (active !== session || !session.ready)
        throw problem("phone_identity_required");
      if (session.pending >= 4) throw problem("busy");
      session.pending++;
      let who;
      try {
        who = await session.route.authorize(req.headers);
      } finally {
        session.pending--;
      }
      if (active !== session) throw problem("phone_identity_required");
      if (isProbe) return send(200, info);
      const body = await read(req);
      if (active !== session) throw problem("phone_identity_required");
      const origin = "phone|" + who.device + "|" + who.node;
      if (path === "/v1/phone/start")
        return send(200, registry.start(origin, body));
      if (path === "/v1/phone/claim")
        return send(200, registry.claim(origin, body));
      const token = req.headers.authorization?.match(
        /^Bearer ([a-zA-Z0-9_-]{43})$/,
      )?.[1];
      const { text, results, model, engine } = await registry.request(
        origin,
        token,
        "/v1/ai/run",
        body,
      );
      if (active !== session) throw problem("phone_identity_required");
      return send(200, { text, results, model, engine });
    } catch (e) {
      const code =
        typeof e.code === "string" &&
        /^(RELAY_[A-Z_0-9]+|[a-z_]+)$/.test(e.code)
          ? e.code
          : "invalid_request";
      const status =
        code === "unauthorized"
          ? 401
          : code === "phone_identity_required"
            ? 403
            : code === "expired"
              ? 410
              : ["busy", "already_pending"].includes(code)
                ? 409
                : 400;
      return send(status, {
        error: code,
        execution_started: e.unknown ?? null,
      });
    }
  }
  return { manage, stop, address: () => active?.server.address() };
}
