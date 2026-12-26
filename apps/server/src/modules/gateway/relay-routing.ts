import type { FastifyInstance, FastifyRequest, FastifyReply } from "fastify";
import { setRelayDisplayName } from "../core/app-profiles.js";
import { relayBinding } from "../core/relay-binding.js";
import {
  personalRouting,
  preparePersonalDefault,
} from "../core/personal-relay.js";
import { Type } from "@sinclair/typebox";
import type { DatabaseHandle } from "../../db/database.js";
import {
  readAppRouting,
  saveAppRouting,
  type AppRouting,
} from "../core/relay-routing.js";
import {
  relayModelCatalogue,
  probeRelayModel,
  publicRelayError,
  relayModelProofs,
} from "../core/relay.js";
import {
  apiCatalogue,
  testApiModel,
  apiModelProofs,
} from "../core/relay-api.js";
import { isApiEngine } from "../core/relay-api-config.js";
import { changePersonalProvider, personalProviderOptions } from "../core/personal-providers.js";
import { ApiRelayError } from "../core/relay-api-wire.js";
import type { RelayModelTestRequest } from "@vaenyx/contracts";
import { recordAudit } from "../guard/audit.js";
interface Options {
  database: DatabaseHandle;
  secretsDirectory: string;
  authorize: (req: FastifyRequest, reply: FastifyReply) => string | null;
  authorizeOwner: Options["authorize"];
}
export function registerRelayRoutingRoutes(
  app: FastifyInstance,
  options: Options,
) {
  const { database: db, secretsDirectory: secrets } = options;
  app.options("/v1/relay/routing", async (req, reply) => {
    options.authorize(req, reply);
    return reply.code(204).send();
  });
  app.get("/v1/relay/routing", async (req, reply) => {
    const profile = options.authorize(req, reply);
    if (!profile) return;
    reply.header("Cache-Control", "no-store");
    const binding = relayBinding(db, profile);
    if (!binding) return readAppRouting(db, profile);
    try {
      await preparePersonalDefault(secrets, profile, binding);
      if (options.authorize(req, reply) !== profile) return;
      return personalRouting(secrets, profile, binding);
    } catch {
      return reply
        .code(503)
        .send({ error: "RELAY_MODEL_CATALOGUE_UNAVAILABLE" });
    }
  });
  app.get(
    "/v1/app-profiles/:profile/relay-model-proofs",
    async (req, reply) => {
      const profile = options.authorizeOwner(req, reply);
      if (!profile) return;
      reply.header("Cache-Control", "no-store");
      return {
        proofs: [
          ...relayModelProofs(db, profile),
          ...apiModelProofs(db, secrets, profile),
        ],
      };
    },
  );
  app.put<{ Body: { displayName: string | null } }>(
    "/v1/app-profiles/:profile/display-name",
    {
      schema: {
        body: Type.Object({
          displayName: Type.Union([Type.Null(), Type.String({ minLength: 1, maxLength: 80 })]),
        }, { additionalProperties: false }),
      },
    },
    async (req, reply) => {
      const id = options.authorizeOwner(req, reply);
      if (!id) return;
      if (req.headers["x-vaenyx-action"] !== "1" ||
          (req.headers["sec-fetch-site"] && req.headers["sec-fetch-site"] !== "same-origin"))
        return reply.code(403).send({ error: "Same-site action required." });
      const raw = req.body.displayName;
      const displayName = raw === null ? null : raw.trim();
      if (raw !== null && (!displayName || /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(raw)))
        return reply.code(400).send({ error: "Use a visible, single-line name." });
      setRelayDisplayName(db, id, displayName);
      recordAudit(db, {
        actorType: "owner", actorName: "Instance Owner",
        action: "relay.display_name", decision: "allowed",
        reason: "Owner updated the private label of an App connection.",
        resourceType: "relay_profile", resourceId: id,
      });
      reply.header("Cache-Control", "no-store");
      return { displayName };
    },
  );
  const providerPath = "/v1/app-profiles/:profile/personal-providers";
  app.get(providerPath, async (req, reply) => {
    const profile = options.authorizeOwner(req, reply);
    if (!profile) return;
    if (!relayBinding(db, profile)) return reply.code(404).send({ error: "RELAY_PROFILE_REQUIRED" });
    reply.header("Cache-Control", "no-store");
    return { providers: personalProviderOptions(db, secrets, profile) };
  });
  app.put<{ Body: { provider: string; enabled: boolean; revision: string | null } }>(
    providerPath,
    {
      schema: {
        body: Type.Object({
          provider: Type.String({ maxLength: 40 }),
          enabled: Type.Boolean(),
          revision: Type.Union([Type.String({ maxLength: 64 }), Type.Null()]),
        }, { additionalProperties: false }),
      },
    },
    async (req, reply) => {
      const profile = options.authorizeOwner(req, reply);
      if (!profile) return;
      if (req.headers["x-vaenyx-action"] !== "1" ||
          (req.headers["sec-fetch-site"] && req.headers["sec-fetch-site"] !== "same-origin"))
        return reply.code(403).send({ error: "RELAY_SELECTION_MANAGED" });
      const { provider, enabled, revision } = req.body;
      try {
        changePersonalProvider(db, secrets, profile, provider, enabled, revision);
        recordAudit(db, {
          actorType: "owner",
          actorName: "Instance Owner",
          action: enabled ? "relay.provider.approve" : "relay.provider.revoke",
          decision: "allowed",
          reason: "Owner changed one provider approval for this App connection.",
          resourceType: "relay_profile",
          resourceId: profile,
        });
        reply.header("Cache-Control", "no-store");
        return { providers: personalProviderOptions(db, secrets, profile) };
      } catch (error) {
        const code = error instanceof Error ? error.message : "";
        return reply.code(409).send({
          error: /^RELAY_[A-Z_]+$/.test(code) ? code : "RELAY_PROVIDER_APPROVAL_FAILED",
        });
      }
    },
  );
  const base = "/v1/app-profiles/:profile/relay-routing";
  app.get(base, async (req, reply) => {
    const profile = options.authorizeOwner(req, reply);
    if (profile) return readAppRouting(db, profile);
  });
  const choice = Type.Object(
    {
      engine: Type.String({ maxLength: 40 }),
      model: Type.String({ minLength: 1, maxLength: 160 }),
      effort: Type.Optional(Type.String({ maxLength: 20 })),
    },
    { additionalProperties: false },
  );
  app.put<{ Body: AppRouting }>(
    base,
    {
      schema: {
        body: Type.Object(
          {
            revision: Type.Union([
              Type.Null(),
              Type.String({ minLength: 1, maxLength: 80 }),
            ]),
            primary: Type.Union([Type.Null(), choice]),
            overrides: Type.Record(Type.String(), choice),
          },
          { additionalProperties: false },
        ),
      },
    },
    async (req, reply) => {
      const profile = options.authorizeOwner(req, reply);
      if (!profile) return;
      try {
        const value = await saveAppRouting(
          db,
          secrets,
          profile,
          req.body,
          () => options.authorizeOwner(req, reply) === profile,
        );
        if (options.authorizeOwner(req, reply) !== profile) return;
        recordAudit(db, {
          actorType: "owner",
          actorName: "Instance Owner",
          action: "relay.routing.save",
          decision: "allowed",
          reason: "The Owner selected tested models for this App profile.",
          resourceType: "relay_routing",
          resourceId: profile,
        });
        return value;
      } catch (error) {
        if (reply.sent) return;
        return reply.code(400).send({
          error:
            error instanceof ApiRelayError
              ? error.message
              : "RELAY_ROUTING_SAVE_FAILED",
        });
      }
    },
  );
  app.get("/v1/app-profiles/:profile/relay-models", async (req, reply) => {
    const profile = options.authorizeOwner(req, reply);
    if (!profile) return;
    const sub = await relayModelCatalogue(db, secrets, profile, {
      force: true,
    });
    return {
      ...sub,
      engines: [
        ...sub.engines,
        ...(await apiCatalogue(db, secrets, profile, true)),
      ],
    };
  });
  app.post<{ Body: RelayModelTestRequest }>(
    "/v1/app-profiles/:profile/relay-models/test",
    {
      schema: {
        body: Type.Object(
          {
            engine: Type.String({ maxLength: 40 }),
            model: Type.String({ minLength: 1, maxLength: 160 }),
            effort: Type.Optional(Type.String({ maxLength: 20 })),
            capability: Type.Optional(
              Type.Union([
                Type.Literal("text_analysis"),
                Type.Literal("structured_output"),
                Type.Literal("vision_analysis"),
              ]),
            ),
          },
          { additionalProperties: false },
        ),
      },
    },
    async (req, reply) => {
      const profile = options.authorizeOwner(req, reply);
      if (!profile) return;
      try {
        if (isApiEngine(req.body.engine))
          return await testApiModel(db, secrets, profile, req.body);
        if (
          req.body.engine !== "openai-cli" &&
          req.body.engine !== "claude-cli"
        )
          return reply.code(400).send({ error: "RELAY_ENGINE_INVALID" });
        return await probeRelayModel(db, secrets, profile, {
          ...req.body,
          engine: req.body.engine,
        });
      } catch (error) {
        return reply.code(400).send({
          error: publicRelayError(
            error,
            req.body.engine as "openai-cli" | "claude-cli",
          ),
        });
      }
    },
  );
}
