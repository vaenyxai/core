import { randomBytes, randomUUID } from "node:crypto";
import { problem } from "../packages/relay-client/protocol.mjs";
import { connect, options, TEXT, SEARCH } from "./adapters.mjs";

import { openPersonal } from "./personal.mjs";
import { available } from "./codex-pipe.mjs";

const own = "vaenyx-lite:owner";
const secret = () => randomBytes(32).toString("base64url");
function allow(condition, code = "invalid_request") {
  if (!condition) throw problem(code);
}

export function sessions({
  fetcher = globalThis.fetch,
  now = Date.now,
  version = "0",
  personal = openPersonal,
  hasCodex = available,
} = {}) {
  const requests = new Map();
  // This index only holds approved credentials in process memory. A new
  // request has a fresh claim and no grant, even when its route is reused.
  const remembered = new Map();
  const scope = ({ origin, capability }) =>
    JSON.stringify([origin, capability]);
  function remember(r) {
    if (r.personal || r.origin.startsWith("phone|")) return;
    remembered.delete(scope(r));
    remembered.set(scope(r), {
      id: randomUUID(),
      origin: r.origin,
      capability: r.capability,
      route: r.route,
      test: r.test,
    });
    if (remembered.size > 32) remembered.delete(remembered.keys().next().value);
  }
  function discard(r) {
    r.personal?.close();
    r.personal = null;
    requests.delete(r.id);
  }
  function forget(r) {
    remembered.delete(scope(r));
    discard(r);
  }
  const find = (id) => {
    const req = requests.get(id);
    allow(req && req.expires > now(), "expired");
    return req;
  };
  function active() {
    for (const r of requests.values()) if (r.expires <= now()) discard(r);
    return [...requests.values()];
  }
  const pending = (id) => {
    const r = find(id);
    allow(!r.grant, "already_granted");
    return r;
  };
  async function verify(r, op) {
    allow(!r.busy, "busy");
    r.busy = true;
    try {
      const reply = await op();
      allow(find(r.id) === r, "expired");
      return reply;
    } finally {
      r.busy = false;
    }
  }

  return {
    cleanup: active,
    disconnectPhones() {
      for (const req of requests.values())
        if (req.origin.startsWith("phone|")) forget(req);
    },
    close() {
      for (const r of requests.values()) discard(r);
      remembered.clear();
    },
    list: () => ({
      codexAvailable: hasCodex(),
      saved: [...remembered.values()]
        .filter((s) => !active().some((r) => scope(r) === scope(s)))
        .map((s) => ({
          id: s.id,
          origin: s.origin,
          capability: s.capability,
          label: s.route.label,
          model: s.test.model,
        })),
      options,
      items: active().map(
        ({
          id,
          origin,
          capability,
          expires,
          route,
          test,
          grant,
          busy,
          personal,
        }) => ({
          id,
          origin,
          capability,
          expires,
          busy,
          model: grant?.model,
          connected: !!grant,
          personal: !!personal,
          login: personal && !route ? personal.login : undefined,
          label: route?.label,
          models: grant ? undefined : route?.models,
          test,
        }),
      ),
    }),
    start(origin, { capability }) {
      allow([TEXT, SEARCH].includes(capability));
      const all = active();
      allow(
        all.length < 32 &&
          !all.some((r) => r.origin === origin && r.capability === capability),
        "already_pending",
      );
      const saved = remembered.get(scope({ origin, capability }));
      const r = {
        route: saved?.route,
        test: saved?.test,
        origin,
        capability,
        id: randomUUID(),
        claim: secret(),
        expires: now() + 300000,
      };
      requests.set(r.id, r);
      return { id: r.id, claim: r.claim, expires: r.expires };
    },
    async manage(body) {
      const { id, action, model } = body;
      if (action === "own-start") {
        const pending = this.start(own, { capability: body.capability });
        return { selected: pending.id };
      }
      if (action === "own-run") {
        const r = find(id);
        allow(r.origin === own && r.grant && r.token, "unauthorized");
        return {
          answer: await this.request(own, r.token, "/v1/ai/run", {
            selection: "configured",
            capability: r.capability,
            routing_revision: r.grant.revision,
            [r.capability === SEARCH ? "query" : "prompt"]: body.input,
          }),
        };
      }
      if (action === "revoke") {
        const target =
          requests.get(id) ?? [...remembered.values()].find((s) => s.id === id);
        allow(target, "expired");
        for (const other of requests.values())
          if (scope(other) === scope(target)) forget(other);
        forget(target);
        return { ok: true };
      }
      const r = pending(id);
      allow(!r.busy, "busy");
      if (action === "personal-models") {
        allow(r.personal && !r.route, "codex_account_required");
        r.route = await verify(r, () => r.personal.connect());
        return { ok: true };
      }
      if (action === "connect" || action === "personal-login") {
        if (r.origin.startsWith("phone|"))
          allow(
            action === "connect" && ["api", "local"].includes(body.kind),
            "personal_local_only",
          );
        if (action === "personal-login") {
          // No hosted, commercial, phone or remote subscription access.
          allow(
            body.personalUse === true &&
              (r.origin === own ||
                /^http:\/\/127\.0\.0\.1:\d+$/.test(r.origin)),
            "personal_local_only",
          );
          allow(hasCodex(), "codex_missing");
        }
        r.personal?.close();
        r.personal = null;
        // Drop evidence before discovery, including a rejected replacement.
        remembered.delete(scope(r));
        r.route = null;
        r.test = null;
        if (action === "personal-login") {
          await verify(r, async () => {
            const session = await personal({
              capability: r.capability,
              version,
            });
            if (requests.get(r.id) !== r || r.expires <= now()) {
              session.close();
              throw problem("expired");
            }
            r.personal = session;
          });
          return { ok: true };
        }
        r.route = await verify(r, () =>
          connect({ ...body, capability: r.capability }, fetcher),
        );
        return { ok: true };
      }
      allow(r.route?.models.includes(model), "model_required");
      if (action === "test") {
        remembered.delete(scope(r));
        r.test = { model, ok: false, at: now() };
        await verify(r, async () => {
          const sample =
            r.capability === TEXT
              ? "Reply with exactly OK."
              : "Find the official homepage of the World Wide Web Consortium (W3C).";
          const reply = await r.route.execute(model, sample);
          if (r.capability === TEXT)
            allow(reply.text.trim() === "OK", "test_failed");
          else
            allow(
              reply.results.some((s) =>
                /^(www\.)?w3\.org$/.test(new globalThis.URL(s.url).hostname),
              ),
              "test_failed",
            );
        });
        r.test = { model, ok: true, at: now(), proof: randomUUID() };
        return { ok: true };
      }
      allow(
        action === "approve" &&
          r.test?.ok &&
          r.test.model === model &&
          r.test.at === body.testedAt &&
          r.test.proof === body.proof,
        "test_required",
      );
      r.grant = { model, revision: randomUUID(), remaining: 10 };
      r.expires = now() + 60000;
      if (r.origin === own) this.claim(own, { id, claim: r.claim });
      return { ok: true };
    },
    claim(origin, { id, claim }) {
      const r = find(id);
      allow(
        r.origin === origin && r.claim && r.claim === claim,
        "unauthorized",
      );
      if (!r.grant) return { pending: true };
      // An approved but abandoned request must not save a new credential.
      remember(r);
      r.claim = null;
      r.token = secret();
      r.expires = now() + 600000;
      return {
        token: r.token,
        expires: r.expires,
        model: r.grant.model,
        engine: r.route.engine,
        capability: r.capability,
        routing_revision: r.grant.revision,
      };
    },
    async request(origin, token, path, body) {
      const r = active().find(
        (row) => row.origin === origin && token && row.token === token,
      );
      allow(r, "unauthorized");
      const { grant, route, capability } = r;
      const { model, revision } = grant;
      if (path === "/v1/relay/routing")
        return {
          primary: { model, engine: route.engine },
          revision,
          overrides: {},
        };
      if (path === "/v1/ai/health")
        return {
          on: true,
          engines: [
            { id: route.engine, models: [model], capabilities: [capability] },
          ],
          expires: r.expires,
          remaining: grant.remaining,
        };
      allow(
        body.selection === "configured" &&
          body.capability === capability &&
          grant.remaining > 0,
        "RELAY_CAPABILITY_NOT_GRANTED",
      );
      allow(body.routing_revision === revision, "RELAY_ROUTING_CHANGED");
      const field = capability === TEXT ? "prompt" : "query";
      allow(
        Object.keys(body).every((k) =>
          [
            "task",
            "capability",
            "selection",
            "routing_revision",
            field,
          ].includes(k),
        ),
      );
      allow(
        typeof body[field] === "string" &&
          body[field].trim() &&
          body[field].length <= 20000,
      );
      return verify(r, async () => {
        grant.remaining--;
        let reply;
        try {
          reply = await route.execute(model, body[field]);
        } catch (error) {
          // A provider may revoke a key or retire a route between test and use.
          // Do not leave an active grant or reusable proof for that route.
          const invalid =
            error?.status === 401 ||
            error?.status === 403 ||
            /^(?:unauthorized|response_binding_mismatch|engine_not_connected|RELAY_(?:ROUTING_CHANGED|PROFILE_NOT_CONNECTED|MODEL_(?:NOT_AVAILABLE|TEST_REQUIRED|INVALID)|CAPABILITY_(?:OFF|NOT_GRANTED|UNSUPPORTED)|PROVIDER_HTTP_(?:401|403|404)))$/.test(
              error?.code ?? "",
            );
          if (
            (invalid ||
              (r.personal &&
                error?.code !== "RELAY_VERIFIABLE_SOURCES_REQUIRED")) &&
            requests.get(r.id) === r
          )
            forget(r);
          throw error;
        }
        return {
          ...reply,
          contract_revision: "2.3",
          selection_source: "app_profile",
          routing_revision: revision,
        };
      });
    },
  };
}
