// Browser-only helper. The browser supplies the calling site's own Origin.
// Grant, claim and token live only in closures, never in URLs or storage.
import { requestJSON, problem } from "../packages/relay-client/protocol.mjs";
export async function requestLite(
  capability,
  { fetcher = globalThis.fetch } = {},
) {
  const json = (path, body, token) =>
    requestJSON(
      "http://127.0.0.1:3196" + path,
      {
        method: body ? "POST" : "GET",
        credentials: "omit",
        headers: {
          ...(token ? { authorization: "Bearer " + token } : {}),
          ...(body ? { "content-type": "application/json" } : {}),
        },
        ...(body ? { body: JSON.stringify(body) } : {}),
      },
      {
        fetcher,
        timeoutMs: token ? 125000 : 10000,
        limit: 2000000,
        run: !!token,
        secret: token,
      },
    );
  const pending = await json("/v1/lite/start", { capability });
  return {
    id: pending.id,
    expires: pending.expires,
    async waitForApproval({ signal } = {}) {
      for (;;) {
        signal?.throwIfAborted();
        if (Date.now() >= pending.expires) throw problem("expired");
        const grant = await this.claim();
        if (grant) return grant;
        await new Promise((resolve) => globalThis.setTimeout(resolve, 1500));
      }
    },
    async claim() {
      const grant = await json("/v1/lite/claim", {
        id: pending.id,
        claim: pending.claim,
      });
      if (grant.pending) return null;
      if (
        !grant.token ||
        grant.capability !== capability ||
        !grant.routing_revision
      )
        throw problem("invalid_response");
      return {
        model: grant.model,
        engine: grant.engine,
        expires: grant.expires,
        health: () => json("/v1/ai/health", null, grant.token),
        async run(input) {
          const reply = await json(
            "/v1/ai/run",
            {
              selection: "configured",
              capability,
              routing_revision: grant.routing_revision,
              [capability === "web_search" ? "query" : "prompt"]: input,
            },
            grant.token,
          );
          if (
            reply.fallback_occurred !== false ||
            reply.requested_model !== grant.model ||
            reply.engine !== grant.engine ||
            reply.routing_revision !== grant.routing_revision ||
            !reply.text
          )
            throw problem("response_binding_mismatch", { unknown: true });
          return reply;
        },
      };
    },
  };
}
