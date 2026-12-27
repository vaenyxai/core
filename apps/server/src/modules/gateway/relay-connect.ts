import { registerPairCodes, pairOnly } from "./relay-pair.js";
import { Type } from "@sinclair/typebox";
import { randomBytes } from "node:crypto";
import { Value } from "@sinclair/typebox/value";
import {
  RelayConnectStartSchema,
  RelayConnectExchangeSchema,
  type RelayConnectStart,
  type RelayConnectExchange,
} from "@vaenyx/contracts";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { AppConfig } from "../../config.js";
import type { DatabaseHandle } from "../../db/database.js";
import {
  appProfileKeyInfo,
  listAppProfiles,
  revealAppProfileToken,
} from "../core/app-profiles.js";
import {
  createRelayConnectStore,
  RelayConnectError,
} from "../core/relay-connect.js";
import { networkUser } from "../core/relay-binding.js";
import {
  privateRelayStatus,
  enablePrivateRelay,
} from "../core/phone-access.js";
import {
  personalOffer,
  provisionPersonal,
  checkOffer,
} from "../core/personal-relay.js";
import { authenticateOwner, isLocalDirectRequest } from "../guard/auth.js";
import { recordAudit } from "../guard/audit.js";

export function registerRelayConnectRoutes(
  app: FastifyInstance,
  context: { config: AppConfig; database: DatabaseHandle },
  outsideTailnet: (request: FastifyRequest) => boolean,
  invalidate: (id: string) => void,
) {
  // Scoped parser: no changes to the application's existing JSON-only API routes.
  void app.register(async (scope) => {
    scope.addContentTypeParser(
      "application/x-www-form-urlencoded",
      { parseAs: "string", bodyLimit: 8192 },
      (_request, body, done) => done(null, body),
    );
    const store = createRelayConnectStore({
      profile(id) {
        const p = listAppProfiles(context.database).find(
          (profile) => profile.id === id,
        );
        return p
          ? {
              id: p.id,
              name: p.name,
              kind: p.kind,
              enabled: p.enabled,
              personal: Boolean(p.personalEngine),
              version: appProfileKeyInfo(context.database, id).version,
            }
          : null;
      },
      provision: (entry, confirmation, identity) =>
        provisionPersonal(context, entry, confirmation, identity),
      token(id) {
        return revealAppProfileToken(
          context.database,
          id,
          context.config.secretsDirectory,
        );
      },
    });
    scope.addHook("onClose", async () => {
      store.clear();
    });
    const safe = (reply: FastifyReply) =>
      reply
        .header("cache-control", "no-store")
        .header("referrer-policy", "no-referrer");
    const error = (reply: FastifyReply, caught: unknown) => {
      if (caught instanceof RelayConnectError)
        return reply.code(caught.status).send({ error: caught.code });
      return reply.code(409).send({ error: "RELAY_CONNECT_TOKEN_UNAVAILABLE" });
    };
    // CORS exists ONLY for exact Origins with an unexpired Owner-approved grant.
    // Start is a top-level form navigation, not a cross-origin API response.
    const approvedCors = (request: FastifyRequest, reply: FastifyReply) => {
      const origin = request.headers.origin;
      if (!origin || !store.permitsExchangeOrigin(origin)) return false;
      reply
        .header("access-control-allow-origin", origin)
        .header("vary", "Origin")
        .header("access-control-allow-headers", "content-type")
        .header("access-control-allow-methods", "POST,OPTIONS")
        .header("access-control-max-age", "0");
      return true;
    };
    scope.addHook("onRequest", async (request, reply) => {
      if (request.routeOptions.url?.startsWith("/v1/relay/connect/") && pairOnly(context.database))
        return safe(reply).code(410).send({ error: "RELAY_PAIR_REQUIRED" });
    });
    scope.post<{ Body: string }>(
      "/v1/relay/connect/start",
      { bodyLimit: 8192, config: { cors: false } },
      async (request, reply) => {
        safe(reply);
        if (outsideTailnet(request))
          return reply.code(403).send({ error: "RELAY_TAILNET_REQUIRED" });
        if (
          typeof request.body !== "string" ||
          !request.headers["content-type"]?.startsWith(
            "application/x-www-form-urlencoded",
          )
        )
          return reply
            .code(400)
            .send({ error: "RELAY_CONNECT_INVALID_REQUEST" });
        const fields = new URLSearchParams(request.body);
        if ([...fields.keys()].some((key) => fields.getAll(key).length !== 1))
          return reply
            .code(400)
            .send({ error: "RELAY_CONNECT_INVALID_REQUEST" });
        const input: Record<string, unknown> = Object.fromEntries(fields);
        const phone = input.approval === "phone";
        if (phone) delete input.approval;
        if (input.version === "1") input.version = 1;
        if (!Value.Check(RelayConnectStartSchema, input))
          return reply
            .code(400)
            .send({ error: "RELAY_CONNECT_INVALID_REQUEST" });
        try {
          const receipt = phone
            ? randomBytes(32).toString("base64url")
            : undefined;
          const result = store.start(
            input as RelayConnectStart,
            request.headers.origin ?? "",
            networkUser(request.headers["tailscale-user-login"]),
            receipt,
          );
          if (receipt) {
            reply.header(
              "set-cookie",
              "__Host-vx-pair-" +
                result.request_id +
                "=" +
                receipt +
                "; Secure; HttpOnly; Path=/; SameSite=Strict; Max-Age=360",
            );
            return reply
              .code(303)
              .redirect(result.authorization_path + "#phone");
          }
          return reply.code(303).redirect(result.authorization_path);
        } catch (caught) {
          return error(reply, caught);
        }
      },
    );
    scope.options(
      "/v1/relay/connect/exchange",
      { config: { cors: false } },
      async (request, reply) => {
        safe(reply);
        if (!approvedCors(request, reply))
          return reply
            .code(403)
            .send({ error: "RELAY_CONNECT_ORIGIN_MISMATCH" });
        return reply.code(204).send();
      },
    );
    scope.post<{ Body: RelayConnectExchange }>(
      "/v1/relay/connect/exchange",
      {
        attachValidation: true,
        schema: { body: RelayConnectExchangeSchema },
        bodyLimit: 8192,
        config: { cors: false },
      },
      async (request, reply) => {
        safe(reply);
        if (!approvedCors(request, reply))
          return reply
            .code(403)
            .send({ error: "RELAY_CONNECT_ORIGIN_MISMATCH" });
        if (outsideTailnet(request))
          return reply.code(403).send({ error: "RELAY_TAILNET_REQUIRED" });
        if (request.headers.cookie || request.validationError)
          return reply
            .code(400)
            .send({ error: "RELAY_CONNECT_INVALID_REQUEST" });
        try {
          const result = store.exchange(
            request.body,
            request.headers.origin!,
            networkUser(request.headers["tailscale-user-login"]),
          );
          recordAudit(context.database, {
            actorType: "app",
            actorId: result.profile_id,
            actorName: result.profile_name,
            action: "relay.connect.exchanged",
            decision: "allowed",
            reason: "Owner-approved connection handed to the requesting app.",
            resourceType: "app_profile",
            resourceId: result.profile_id,
          });
          return result;
        } catch (caught) {
          return error(reply, caught);
        }
      },
    );
    const params = Type.Object(
      {
        id: Type.String({
          minLength: 43,
          maxLength: 43,
          pattern: "^[A-Za-z0-9_-]+$",
        }),
      },
      { additionalProperties: false },
    );
    scope.post<{ Params: { id: string } }>(
      "/v1/relay/connect/:id/phone",
      { schema: { params }, config: { cors: false }, bodyLimit: 1024 },
      async (request, reply) => {
        safe(reply);
        if (
          outsideTailnet(request) ||
          request.headers["sec-fetch-site"] !== "same-origin" ||
          request.headers["x-vaenyx-action"] !== "1"
        )
          return reply
            .code(403)
            .send({ error: "RELAY_CONNECT_ORIGIN_MISMATCH" });
        const name = "__Host-vx-pair-" + request.params.id;
        const receipt = request.headers.cookie
          ?.split(";")
          .map((part) => part.trim())
          .find((part) => part.startsWith(name + "="))
          ?.slice(name.length + 1);
        try {
          const result = store.phoneResult(
            request.params.id,
            receipt ?? "",
            networkUser(request.headers["tailscale-user-login"]),
          );
          if (result.status !== "pending")
            reply.header(
              "set-cookie",
              name + "=; Secure; HttpOnly; Path=/; SameSite=Strict; Max-Age=0",
            );
          return result;
        } catch (caught) {
          return error(reply, caught);
        }
      },
    );
    const ownerGate = (request: FastifyRequest, reply: FastifyReply) => {
      safe(reply);
      const owner = authenticateOwner(context.database, request);
      if (!owner || owner.modeId) {
        reply
          .code(owner ? 403 : 401)
          .send({ error: "Owner User Mode login required." });
        return null;
      }
      if (request.headers["sec-fetch-site"] === "cross-site") {
        reply.code(403).send({ error: "RELAY_CONNECT_ORIGIN_MISMATCH" });
        return null;
      }
      return owner;
    };
    registerPairCodes(scope, context, ownerGate, outsideTailnet, invalidate);
    scope.get(
      "/v1/app-profiles/relay-address",
      { config: { cors: false } },
      async (request, reply) => {
        if (!ownerGate(request, reply)) return;
        const local =
          isLocalDirectRequest(request) &&
          !request.headers["tailscale-user-login"];
        return { ...(await privateRelayStatus()), local };
      },
    );
    scope.post(
      "/v1/app-profiles/relay-address",
      { config: { cors: false } },
      async (request, reply) => {
        const owner = ownerGate(request, reply);
        if (!owner) return;
        if (
          !isLocalDirectRequest(request) ||
          request.headers["tailscale-user-login"] ||
          request.headers["sec-fetch-site"] !== "same-origin" ||
          request.headers["x-vaenyx-action"] !== "1" ||
          request.headers.origin !== "http://" + request.headers.host ||
          !/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(request.headers.host ?? "")
        )
          return reply.code(403).send({ error: "LOCAL_OWNER_REQUIRED" });
        recordAudit(context.database, {
          actorType: "owner",
          actorId: owner.id,
          actorName: owner.name,
          action: "relay.address.setup",
          decision: "allowed",
          reason:
            "Local Owner requested a private Serve address on an unused configuration.",
          resourceType: "system",
        });
        return { ...(await enablePrivateRelay()), local: true };
      },
    );
    scope.get<{ Params: { id: string } }>(
      "/v1/app-profiles/connect/:id",
      { schema: { params }, config: { cors: false } },
      async (request, reply) => {
        if (!ownerGate(request, reply)) return;
        try {
          const entry = store.inspect(
            request.params.id,
            networkUser(request.headers["tailscale-user-login"]),
          );
          if (!entry.account_scope) return entry;
          if (outsideTailnet(request))
            throw new RelayConnectError("RELAY_TAILNET_REQUIRED", 403);
          return { ...entry, personal: personalOffer(context, entry) };
        } catch (caught) {
          return error(reply, caught);
        }
      },
    );
    scope.post<{
      Params: { id: string };
      Body: {
        profile_id: string;
        confirmed_origin: string;
        confirmation?: string;
      };
    }>(
      "/v1/app-profiles/connect/:id/approve",
      {
        config: { cors: false },
        schema: {
          params,
          body: Type.Object(
            {
              profile_id: Type.String({ minLength: 1, maxLength: 128 }),
              confirmed_origin: Type.String({ maxLength: 2048 }),
              confirmation: Type.Optional(
                Type.String({ minLength: 43, maxLength: 43 }),
              ),
            },
            { additionalProperties: false },
          ),
        },
      },
      async (request, reply) => {
        const owner = ownerGate(request, reply);
        if (!owner) return;
        try {
          const entry = store.inspect(
            request.params.id,
            networkUser(request.headers["tailscale-user-login"]),
          );
          if (entry.client_origin !== request.body.confirmed_origin)
            return reply
              .code(403)
              .send({ error: "RELAY_CONNECT_ORIGIN_MISMATCH" });
          if (entry.account_scope) {
            if (outsideTailnet(request))
              throw new RelayConnectError("RELAY_TAILNET_REQUIRED", 403);
            checkOffer(context, entry, request.body.confirmation);
          }
          const result = store.approve(
            request.params.id,
            request.body.profile_id,
            request.body.confirmation,
          );
          recordAudit(context.database, {
            actorType: "owner",
            actorId: owner.id,
            actorName: owner.name,
            action: "relay.connect.approved",
            decision: "allowed",
            reason: entry.account_scope
              ? "Owner approved an independent personal subscription connection."
              : "Owner approved an existing App Profile connection handover.",
            resourceType: entry.account_scope
              ? "relay_connection"
              : "app_profile",
            resourceId: entry.account_scope
              ? entry.request_id
              : request.body.profile_id,
          });
          return entry.phone_approval ? { approved: true } : result;
        } catch (caught) {
          return error(reply, caught);
        }
      },
    );
    scope.post<{ Params: { id: string } }>(
      "/v1/app-profiles/connect/:id/deny",
      {
        config: { cors: false },
        schema: {
          params,
          body: Type.Object({}, { additionalProperties: false }),
        },
      },
      async (request, reply) => {
        if (!ownerGate(request, reply)) return;
        try {
          store.inspect(
            request.params.id,
            networkUser(request.headers["tailscale-user-login"]),
          );
          return store.deny(request.params.id);
        } catch (caught) {
          return error(reply, caught);
        }
      },
    );
  });
}
