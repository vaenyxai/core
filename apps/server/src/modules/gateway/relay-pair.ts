import { Type } from "@sinclair/typebox";
import { createHash, randomBytes } from "node:crypto";
import type { RelayConnectRequestView } from "@vaenyx/contracts";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { AppConfig } from "../../config.js";
import type { DatabaseHandle } from "../../db/database.js";
import { listAppProfiles, deleteAppProfile } from "../core/app-profiles.js";
import {
  privateRelayIdentity,
  privateRelayStatus,
} from "../core/phone-access.js";
import {
  personalOffer,
  provisionPersonal,
  forgetPersonalLogin,
} from "../core/personal-relay.js";
import { networkUser, relayBinding } from "../core/relay-binding.js";
import { validConnectTarget } from "../core/relay-connect.js";
import { isLocalDirectRequest } from "../guard/auth.js";
import { recordAudit } from "../guard/audit.js";

type Context = { config: AppConfig; database: DatabaseHandle };
type Grant = {
  entry: RelayConnectRequestView;
  confirmation: string;
  user: string;
  expires: number;
  digest: string;
};
const hash = (value: string) =>
  createHash("sha256").update(value).digest("hex");
const path = "/v1/app-profiles/pair";
const exchange = "/v1/relay/pair";
const target = Type.Object(
  { origin: Type.Optional(Type.String({ maxLength: 256 })) },
  { additionalProperties: false },
);
const payload = Type.Object(
  {
    version: Type.Literal(2),
    code: Type.String({ pattern: "^[A-Za-z0-9_-]{43}$" }),
    account_scope: Type.String({ pattern: "^[a-f0-9]{64}$" }),
  },
  { additionalProperties: false },
);
const retire = Type.Object(
  {
    tested: Type.String({ maxLength: 128 }),
    legacy: Type.Array(Type.String({ maxLength: 128 }), { minItems: 1 }),
  },
  { additionalProperties: false },
);
export function pairOnly(db: DatabaseHandle) {
  return Boolean(
    db.sqlite
      .prepare("SELECT 1 FROM instance_settings WHERE key='relay.pair.only'")
      .get(),
  );
}
function inventory(db: DatabaseHandle) {
  const legacy: string[] = [],
    tested: string[] = [];
  const success = db.sqlite.prepare(
    "SELECT 1 FROM relay_calls WHERE app_id=? AND ok=1 LIMIT 1",
  );
  for (const profile of listAppProfiles(db)) {
    if (profile.kind !== "relay") continue;
    const binding = relayBinding(db, profile.id);
    if (binding?.pairVersion !== 2) legacy.push(profile.id);
    else if (profile.enabled && success.get(profile.id))
      tested.push(profile.id);
  }
  return { legacy: legacy.sort(), tested };
}

export function registerPairCodes(
  app: FastifyInstance,
  context: Context,
  ownerGate: (
    request: FastifyRequest,
    reply: FastifyReply,
  ) => { id: string; name: string } | null,
  outsideTailnet: (request: FastifyRequest) => boolean,
  invalidate: (id: string) => void,
) {
  const { database: db } = context;
  const grants = new Map<string, Grant>();
  app.addHook("onClose", async () => {
    grants.clear();
  });
  const config = { cors: false as const };
  const reject = (r: FastifyReply, error: string, status = 403) =>
    r.code(status).send({ error });
  function local(request: FastifyRequest) {
    return (
      isLocalDirectRequest(request) &&
      !request.headers["tailscale-user-login"] &&
      /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(request.headers.host ?? "")
    );
  }
  function writeAllowed(request: FastifyRequest) {
    return (
      request.headers["x-vaenyx-action"] === "1" &&
      request.headers["sec-fetch-site"] === "same-origin" &&
      request.headers.origin ===
        (local(request) ? "http://" : "https://") + request.headers.host
    );
  }
  app.get(path, { config }, async (request, reply) => {
    if (!ownerGate(request, reply)) return;
    return inventory(db);
  });
  app.post<{ Body: { origin?: string } }>(
    path,
    { config, bodyLimit: 1024, schema: { body: target } },
    async (request, reply) => {
      const owner = ownerGate(request, reply);
      if (!owner) return;
      if (!writeAllowed(request)) return reject(reply, "OWNER_REQUIRED");
      // Version 2.0 panels may still explicitly request a site-restricted code.
      const { origin = "" } = request.body;
      if (origin && !validConnectTarget(origin, origin + "/"))
        return reject(reply, "INVALID_APP", 400);
      const [status, user] = await Promise.all([
        privateRelayStatus(),
        privateRelayIdentity(),
      ]);
      if (!user || !status.address || status.state !== "ready")
        return reject(reply, "RELAY_TAILNET_REQUIRED", 409);
      if (
        !local(request) &&
        (request.headers.origin !== status.address ||
          networkUser(request.headers["tailscale-user-login"]) !== user)
      )
        return reject(reply, "OWNER_REQUIRED");
      const expires = Date.now() + 300000;
      const entry: RelayConnectRequestView = {
        version: 1,
        request_id: randomBytes(32).toString("base64url"),
        client_name: origin ? new URL(origin).host.slice(0, 80) : "",
        client_origin: origin,
        return_uri: origin + "/",
        expires_at: new Date(expires).toISOString(),
        status: "approved",
      };
      const offer = personalOffer(context, entry);
      if (offer.blocked) return reject(reply, offer.blocked, 409);
      for (const [site, g] of grants)
        if (g.expires <= Date.now()) grants.delete(site);
      if (grants.size >= 32 && !grants.has(origin))
        return reject(reply, "RELAY_PAIR_LIMIT", 429);
      const code = randomBytes(32).toString("base64url");
      recordAudit(db, {
        actorType: "owner",
        actorId: owner.id,
        actorName: owner.name,
        action: "relay.pair.issue",
        decision: "allowed",
        reason: "Owner approved a single-use app connection.",
        resourceType: "system",
      });
      grants.set(origin, {
        entry,
        confirmation: offer.confirmation,
        user,
        expires,
        digest: hash(code),
      });
      return {
        code: [
          "VX2",
          Buffer.from(status.address).toString("base64url"),
          origin ? hash(origin).slice(0, 16) : "0".repeat(16),
          code,
        ].join("."),
        expires,
      };
    },
  );

  function cors(request: FastifyRequest, reply: FastifyReply) {
    reply.header("cache-control", "no-store").header("vary", "Origin");
    const origin = request.headers.origin;
    if (!origin || !validConnectTarget(origin, origin + "/")) return false;
    // Only anonymous clients can receive a response. Invalid codes always get
    // the same refusal, including when this site has never had a pending grant.
    reply
      .header("access-control-allow-origin", origin)
      .header("access-control-allow-headers", "content-type")
      .header("access-control-allow-methods", "POST,OPTIONS")
      .header("access-control-max-age", "0");
    return true;
  }
  app.options(exchange, { config }, async (request, reply) => {
    if (!cors(request, reply)) return reject(reply, "INVALID_APP");
    return reply.code(204).send();
  });
  app.post<{ Body: { version: 2; code: string; account_scope: string } }>(
    exchange,
    { config, bodyLimit: 1024, schema: { body: payload } },
    async (request, reply) => {
      if (
        !cors(request, reply) ||
        request.headers.cookie ||
        request.headers.authorization ||
        outsideTailnet(request)
      )
        return reject(reply, "RELAY_TAILNET_REQUIRED");
      const origin = request.headers.origin!;
      if (origin.length > 256) return reject(reply, "INVALID_APP", 400);
      // A general grant is consumed synchronously by its first valid private
      // redemption. Bind permanently to the browser Origin and verified app
      // account, never a destination supplied in the request body.
      const digest = hash(request.body.code);
      const key = grants.get(origin)?.digest === digest ? origin : "";
      const grant = grants.get(key);
      if (!grant || grant.expires <= Date.now() || grant.digest !== digest)
        return reject(reply, "RELAY_PAIR_EXPIRED", 410);
      if (networkUser(request.headers["tailscale-user-login"]) !== grant.user)
        return reject(reply, "RELAY_TAILNET_REQUIRED");
      grants.delete(key);
      const offer = personalOffer(context, grant.entry);
      if (offer.blocked || offer.confirmation !== grant.confirmation)
        return reject(reply, "RELAY_CONNECT_SETTINGS_CHANGED", 409);
      const entry = {
        ...grant.entry,
        client_origin: origin,
        client_name: new URL(origin).host.slice(0, 80),
        return_uri: origin + "/",
        account_scope: request.body.account_scope,
      };
      try {
        const { profile, token } = provisionPersonal(
          context,
          entry,
          personalOffer(context, entry).confirmation,
          grant.user,
          2,
        );
        return {
          version: 1,
          profile_id: profile.id,
          profile_name: profile.name,
          token,
          account_scope: entry.account_scope,
          key_version: profile.version,
        };
      } catch {
        return reject(reply, "RELAY_CONNECT_SETTINGS_CHANGED", 409);
      }
    },
  );
  app.post<{ Body: { tested: string; legacy: string[] } }>(
    path + "/retire",
    { config, schema: { body: retire } },
    async (request, reply) => {
      const owner = ownerGate(request, reply);
      if (!owner) return;
      if (!local(request) || !writeAllowed(request))
        return reject(reply, "LOCAL_OWNER_REQUIRED");
      const { tested, legacy } = inventory(db);
      if (
        !tested.includes(request.body.tested) ||
        JSON.stringify(legacy) !== JSON.stringify(request.body.legacy)
      )
        return reject(reply, "RELAY_PAIR_RECHECK", 409);
      const old = legacy.map((id) => ({ id, binding: relayBinding(db, id) }));
      db.sqlite.exec("BEGIN IMMEDIATE");
      try {
        for (const { id } of old) {
          deleteAppProfile(db, id);
          recordAudit(db, {
            actorType: "owner",
            actorId: owner.id,
            actorName: owner.name,
            action: "app_profile.delete",
            decision: "allowed",
            reason: "Owner retired a previous app connection.",
            resourceType: "app_profile",
            resourceId: id,
          });
        }
        db.sqlite
          .prepare(
            "INSERT OR REPLACE INTO instance_settings(key,value) VALUES ('relay.pair.only','1')",
          )
          .run();
        db.sqlite.exec("COMMIT");
      } catch {
        db.sqlite.exec("ROLLBACK");
        return reject(reply, "RELAY_PAIR_RECHECK", 409);
      }
      grants.clear();
      for (const { id, binding } of old) {
        invalidate(id);
        if (binding) forgetPersonalLogin(id, binding.engine);
      }
      return { removed: old.length };
    },
  );
}
