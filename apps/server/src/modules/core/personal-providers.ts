// Personal grants name the exact owner connection revision. No API Key is
// copied into the browser or into an App profile.
import { randomUUID } from "node:crypto";
import { connectionRevision } from "./token-vault.js";
import type { DatabaseHandle } from "../../db/database.js";
import { readProviderConnections } from "../models/connections.js";
import { relayBinding } from "./relay-binding.js";
import { API_PROVIDERS, apiProvider, type ApiConnection, type ApiProvider } from "./relay-api-config.js";

const key = (profile: string) => "relay.personal.providers." + profile;

function source(secrets: string, provider: ApiProvider): ApiConnection | null {
  const saved = readProviderConnections(secrets)[provider];
  if (provider === "local") {
    if (!saved?.baseUrl) return null;
    try {
      const url = new URL(saved.baseUrl);
      if (!["http:", "https:"].includes(url.protocol) ||
          !["127.0.0.1", "localhost", "[::1]"].includes(url.hostname) ||
          url.username || url.password || url.search || url.hash) return null;
    } catch {
      return null;
    }
  } else if (!saved?.apiKey?.trim()) return null;
  const apiKey = saved.apiKey?.trim() ?? "";
  const baseUrl = provider === "local" ? saved.baseUrl!.replace(/\/+$/, "") : undefined;
  const revision = connectionRevision(secrets, JSON.stringify([provider, apiKey, baseUrl]));
  return { apiKey, baseUrl, revision, connectedAt: null };
}

type Grant = { source: string; revision: string };

function savedGrants(db: DatabaseHandle, profile: string): Record<string, Grant> {
  const row = db.sqlite.prepare("SELECT value FROM instance_settings WHERE key=?")
    .get(key(profile)) as { value: string } | undefined;
  if (!row) return {};
  const value = JSON.parse(row.value);
  if (!value || typeof value !== "object" || Array.isArray(value)) throw Error("RELAY_BINDING_INVALID");
  return value;
}

export function personalApiConnection(
  db: DatabaseHandle, secrets: string, profile: string, provider: ApiProvider,
): ApiConnection | null {
  const allowed = savedGrants(db, profile)[provider];
  if (!allowed) return null;
  const current = source(secrets, provider);
  return current?.revision === allowed.source ? { ...current, revision: allowed.revision } : null;
}

export function personalProviderOptions(db: DatabaseHandle, secrets: string, profile: string) {
  if (!relayBinding(db, profile)) throw Error("RELAY_PROFILE_REQUIRED");
  const grants = savedGrants(db, profile);
  return API_PROVIDERS.map(({ id, name }) => {
    const current = source(secrets, id);
    return { id, name, connected: current !== null,
      approved: !!current && grants[id]?.source === current.revision,
      approval_stale: !!grants[id] && grants[id]?.source !== current?.revision,
      connection_revision: current?.revision ?? null,
      billing: id === "local" ? "local" : "provider_account" };
  });
}

export function changePersonalProvider(
  db: DatabaseHandle, secrets: string, profile: string, id: string,
  enabled: boolean, expectedRevision: string | null,
) {
  if (!relayBinding(db, profile)) throw Error("RELAY_PROFILE_REQUIRED");
  const provider = apiProvider(id);
  if (!provider) throw Error("RELAY_PROVIDER_INVALID");
  const current = source(secrets, provider.id);
  if (enabled && (!current || current.revision !== expectedRevision)) throw Error("RELAY_CONNECTION_CHANGED");
  const grants = savedGrants(db, profile);
  if (enabled) {
    if (grants[id]?.source === current!.revision) return;
    grants[id] = { source: current!.revision, revision: randomUUID() };
  } else delete grants[id];
  db.sqlite.prepare("INSERT INTO instance_settings(key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value")
    .run(key(profile), JSON.stringify(grants));
}

export function forgetPersonalProviders(db: DatabaseHandle, profile: string) {
  db.sqlite.prepare("DELETE FROM instance_settings WHERE key=?").run(key(profile));
}
