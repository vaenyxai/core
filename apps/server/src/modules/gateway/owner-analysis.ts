// This is an Owner action on this machine, never a new bearer-key transport.
// The external page can ask the Owner to review ONE text request. It never
// receives a cookie, a profile identifier, a grant, or a reusable credential.
import { createHash, randomUUID } from "node:crypto";
import type { FastifyInstance, FastifyRequest } from "fastify";
import type { AppConfig } from "../../config.js";
import type { DatabaseHandle } from "../../db/database.js";
import { authenticateOwner, isLocalDirectRequest } from "../guard/auth.js";
import { listAppProfiles } from "../core/app-profiles.js";
import { resolveAppRoute } from "../core/relay-routing.js";
import {
  publicRelayError,
  readRelayConfig,
  recordRelayCall,
  relayProfileEngineStatus,
  runRelay,
} from "../core/relay.js";

function localSession(request: FastifyRequest, port: number) {
  const h = request.headers;
  if (
    !isLocalDirectRequest(request) ||
    (h.host !== "localhost:" + port && h.host !== "127.0.0.1:" + port) ||
    h.origin !== "http://" + h.host ||
    h["sec-fetch-site"] !== "same-origin" ||
    h["x-owner-window"] !== "1" ||
    Object.keys(h).some((k) =>
      /^(forwarded$|via$|x-real-ip$|cf-|x-forwarded-|tailscale-)/.test(k),
    )
  )
    return null;
  return createHash("sha256")
    .update(h.cookie ?? "")
    .digest("hex");
}
function trustedOrigin(value: unknown): value is string {
  if (typeof value !== "string" || value.length > 512) return false;
  try {
    const u = new URL(value);
    return u.protocol === "https:" && value === u.origin;
  } catch {
    return false;
  }
}
const task = "Owner-approved local analysis";
const capability = "structured_output" as const;
type Offer = {
  id: string;
  name: string;
  revision: string;
  model: string;
  effort: string | null;
};
type Pending = {
  session: string;
  owner: string;
  origin: string;
  expires: number;
  choices: Offer[];
};
export function registerOwnerAnalysis(
  app: FastifyInstance,
  context: { database: DatabaseHandle; config: AppConfig },
) {
  const { database: db, config } = context;
  const pending = new Map<string, Pending>();
  const options = { config: { cors: false as const }, bodyLimit: 40000 };
  function choice(id: string, name: string): Offer | null {
    try {
      const { request, binding } = resolveAppRoute(
        db,
        id,
        { task, capability, selection: "configured" },
        config.secretsDirectory,
      );
      if (
        request.engine !== "openai-cli" ||
        !binding?.revision ||
        !relayProfileEngineStatus(db, id).engines.some(
          (e) => e.id === "openai-cli" && e.connected,
        )
      )
        return null;
      return {
        id,
        name,
        revision: binding.revision,
        model: request.model,
        effort: request.effort ?? null,
      };
    } catch {
      return null;
    }
  }
  const eligible = () =>
    listAppProfiles(db).filter((p) => p.kind === "relay" && p.enabled);
  function current(offer: Offer) {
    const profile = eligible().find(
      (p) => p.id === offer.id && p.name === offer.name,
    );
    const now = profile && choice(profile.id, profile.name);
    return (
      now &&
      readRelayConfig(db).enabled &&
      now.revision === offer.revision &&
      now.model === offer.model &&
      now.effort === offer.effort
    );
  }
  app.post<{ Body: { origin: string } }>(
    "/v1/owner-analysis/prepare",
    options,
    async (request, reply) => {
      reply.header("Cache-Control", "no-store");
      const session = localSession(request, config.port);
      if (!session)
        return reply.code(403).send({ error: "LOCAL_WINDOW_REQUIRED" });
      const owner = authenticateOwner(db, request);
      if (!owner || owner.modeId !== null)
        return reply.code(401).send({ error: "OWNER_SIGN_IN_REQUIRED" });
      const origin = request.body?.origin;
      if (!trustedOrigin(origin) || Object.keys(request.body).length !== 1)
        return reply.code(400).send({ error: "INVALID_ORIGIN" });
      for (const [id, p] of pending)
        if (p.expires <= Date.now()) pending.delete(id);
      if (pending.size >= 32)
        return reply.code(429).send({ error: "TOO_MANY_WINDOWS" });
      if (!readRelayConfig(db).enabled)
        return reply.code(409).send({ error: "RELAY_OFF" });
      const choices = eligible()
        .map((p) => choice(p.id, p.name))
        .filter((p): p is Offer => p !== null);
      if (!choices.length)
        return reply.code(409).send({ error: "NO_VERIFIED_CODEX_PROFILE" });
      const id = randomUUID();
      pending.set(id, {
        session,
        owner: owner.id,
        origin,
        expires: Date.now() + 180000,
        choices,
      });
      return { id, choices };
    },
  );
  app.post<{
    Body: { id: string; profile: string; origin: string; prompt: string };
  }>("/v1/owner-analysis/run", options, async (request, reply) => {
    reply.header("Cache-Control", "no-store");
    const session = localSession(request, config.port);
    if (!session)
      return reply.code(403).send({ error: "LOCAL_WINDOW_REQUIRED" });
    const owner = authenticateOwner(db, request);
    if (!owner || owner.modeId !== null)
      return reply.code(401).send({ error: "OWNER_SIGN_IN_REQUIRED" });
    const body = request.body;
    if (
      !body ||
      Object.keys(body).sort().join() !== "id,origin,profile,prompt" ||
      typeof body.prompt !== "string" ||
      !body.prompt.trim() ||
      body.prompt.length > 12000
    )
      return reply.code(400).send({ error: "INVALID_REQUEST" });
    const p = pending.get(body.id);
    if (
      !p ||
      p.session !== session ||
      p.owner !== owner.id ||
      p.origin !== body.origin ||
      p.expires <= Date.now()
    )
      return reply.code(403).send({ error: "WINDOW_EXPIRED" });
    pending.delete(body.id); // Burn before any async work, including failures.
    const offer = p.choices.find((c) => c.id === body.profile);
    if (!offer || !current(offer))
      return reply.code(409).send({ error: "PROFILE_CHANGED" });
    const engine = "openai-cli" as const,
      started = Date.now();
    let failure: string | null = null;
    try {
      const result = await runRelay(db, config.secretsDirectory, {
        engine,
        task,
        capability,
        prompt: body.prompt,
        files: [],
        appProfileId: offer.id,
        model: offer.model,
        effort: offer.effort ?? undefined,
      });
      const after = authenticateOwner(db, request);
      if (
        after?.id !== p.owner ||
        after.modeId !== null ||
        !current(offer) ||
        result.engine !== engine ||
        result.requested_model !== offer.model ||
        result.fallback_occurred ||
        (offer.effort && result.effort !== offer.effort) ||
        !result.structured
      ) {
        failure = "RESULT_BINDING_CHANGED";
        return reply.code(409).send({ error: failure });
      }
      return {
        engine,
        model: result.model,
        requested: offer.model,
        effort: result.effort,
        ms: result.ms,
        evidence: result.model_evidence,
        effortReported: result.effort_reported_by_engine,
        answer: result.structured,
      };
    } catch (err) {
      failure = publicRelayError(err, engine);
      return reply.code(502).send({ error: failure });
    } finally {
      recordRelayCall(db, {
        appId: offer.id,
        task,
        capability,
        engine,
        ms: Date.now() - started,
        ok: !failure,
        failure,
      });
    }
  });
}
