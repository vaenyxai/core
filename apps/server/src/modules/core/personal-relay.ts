import { createHash } from "node:crypto";
import type { RelayConnectRequestView } from "@vaenyx/contracts";
import type { AppConfig } from "../../config.js";
import type { DatabaseHandle } from "../../db/database.js";
import {
  codexLoginConnectedAt,
  codexProfileSignedIn,
  getCodexStatus,
  grantCodexLoginToProfile,
  disconnectCodexProfile,
} from "../harness/codex.js";
import {
  claudeLoginConnectedAt,
  claudeMachineLogin,
  grantClaudeLoginToProfile,
  disconnectClaudeProfile,
} from "../models/claude-login.js";
import { readEnginePair } from "../models/engine-slots.js";
import { createAppProfile } from "./app-profiles.js";
import { bindRelay, type RelayBinding } from "./relay-binding.js";
import { RelayConnectError } from "./relay-connect.js";
import { readRelayConfig } from "./relay.js";
import {
  cachedRelayModelCatalogue,
  loadRelayModelCatalogue,
} from "./relay-models.js";

type Engine = RelayBinding["engine"];
type Context = { database: DatabaseHandle; config: AppConfig };
const revision = (...values: unknown[]) =>
  createHash("sha256").update(JSON.stringify(values)).digest("base64url");
function main(secrets: string) {
  const primary = readEnginePair(secrets, "relaySubscription").primary;
  const engine: Engine | null =
    primary?.provider === "codex"
      ? "openai-cli"
      : primary?.provider === "claude-sub"
        ? "claude-cli"
        : null;
  return { engine, model: engine ? primary?.model || null : null };
}
function login(engine: Engine, profile: string) {
  if (engine === "openai-cli") {
    if (!codexProfileSignedIn(profile)) return null;
    if (profile === "core") {
      const status = getCodexStatus();
      if (!status.loggedIn || status.authMethod !== "chatgpt") return null;
    }
    return codexLoginConnectedAt(profile);
  }
  return claudeMachineLogin(profile) ? claudeLoginConnectedAt(profile) : null;
}
export function personalOffer(
  context: Context,
  entry: RelayConnectRequestView,
): NonNullable<RelayConnectRequestView["personal"]> {
  const { engine, model } = main(context.config.secretsDirectory);
  const enabled = readRelayConfig(context.database).enabled;
  const credential = enabled && engine ? login(engine, "core") : null;
  return {
    engine,
    model,
    blocked: !enabled
      ? "relay_off"
      : !engine
        ? "subscription_required"
        : !credential
          ? "sign_in"
          : null,
    confirmation: revision(
      entry.request_id,
      entry.client_origin,
      entry.account_scope,
      engine,
      model,
      credential,
    ),
  };
}
export function checkOffer(
  context: Context,
  entry: RelayConnectRequestView,
  confirmation?: string,
) {
  const offer = personalOffer(context, entry);
  if (
    !entry.account_scope ||
    !offer.engine ||
    offer.blocked ||
    confirmation !== offer.confirmation
  )
    throw new RelayConnectError("RELAY_CONNECT_SETTINGS_CHANGED", 409);
  return offer.engine;
}
export function forgetPersonalLogin(id: string, engine: Engine) {
  if (engine === "openai-cli") disconnectCodexProfile(id);
  else disconnectClaudeProfile(id);
}
export function provisionPersonal(
  context: Context,
  entry: RelayConnectRequestView,
  confirmation: string,
  networkUser: string,
  pairVersion?: 2,
) {
  const engine = checkOffer(context, entry, confirmation);
  const { database, config } = context;
  const scope = entry.account_scope!;
  let id: string | undefined;
  database.sqlite.exec("BEGIN IMMEDIATE");
  try {
    const { profile, token } = createAppProfile(
      database,
      {
        kind: "relay",
        name:
          new URL(entry.client_origin).host.slice(0, 62) +
          " · " +
          scope.slice(-8),
      },
      config,
      config.secretsDirectory,
    );
    id = profile.id;
    bindRelay(database, id, {
      origin: entry.client_origin,
      scope,
      engine,
      networkUser,
      pairVersion,
    });
    if (engine === "openai-cli") grantCodexLoginToProfile(id);
    else grantClaudeLoginToProfile(id);
    database.sqlite.exec("COMMIT");
    return { profile: { ...profile, version: 1, personal: true }, token };
  } catch (error) {
    database.sqlite.exec("ROLLBACK");
    if (id) forgetPersonalLogin(id, engine);
    throw error;
  }
}

// An explicit chat choice takes precedence. For an unset chat model, ask the
// approved subscription which model it defaults to. Never consult a paid fallback.
export async function preparePersonalDefault(
  secrets: string,
  id: string,
  binding: RelayBinding,
) {
  const current = main(secrets);
  if (
    current.engine === binding.engine &&
    !current.model &&
    login(binding.engine, id)
  ) {
    await loadRelayModelCatalogue(binding.engine, id, secrets);
  }
}
export function personalRouting(
  secrets: string,
  id: string,
  binding: RelayBinding,
) {
  const current = main(secrets);
  const engine = binding.engine;
  const credential = login(engine, id);
  const model =
    current.engine === engine && credential
      ? (current.model ?? cachedRelayModelCatalogue(engine, id)?.default_model)
      : null;
  return {
    revision: revision(id, engine, credential, current, model),
    primary: model ? { engine, model } : null,
    overrides: {},
    app_engine: credential ? engine : null,
    follows_main: true,
  };
}
