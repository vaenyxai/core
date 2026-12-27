import { createHash } from "node:crypto";
import type { DatabaseHandle } from "../../db/database.js";

export type RelayBinding = {
  pairVersion?: 2;
  origin: string;
  scope: string;
  networkUser: string;
  engine: "openai-cli" | "claude-cli";
};
const prefix = "relay.binding.";
// Bind to the initiating Tailscale identity as well as the browser app.
// Do not store network login names in the profile or expose them to apps.
export function networkUser(value: unknown): string {
  return typeof value === "string" && value.trim()
    ? createHash("sha256").update(value.trim()).digest("hex")
    : "";
}
export function bindRelay(
  db: DatabaseHandle,
  id: string,
  binding: RelayBinding,
) {
  db.sqlite
    .prepare("INSERT INTO instance_settings(key,value) VALUES (?,?)")
    .run(prefix + id, JSON.stringify(binding));
}
export function forgetBinding(db: DatabaseHandle, id: string) {
  db.sqlite
    .prepare("DELETE FROM instance_settings WHERE key=?")
    .run(prefix + id);
}
export function relayBinding(
  db: DatabaseHandle,
  id: string,
): RelayBinding | null {
  const row = db.sqlite
    .prepare("SELECT value FROM instance_settings WHERE key=?")
    .get(prefix + id) as { value: string } | undefined;
  if (!row) return null;
  // A malformed binding must never turn into an unrestricted legacy key.
  const value = JSON.parse(row.value);
  if (
    !/^[a-f0-9]{64}$/.test(value?.networkUser) ||
    typeof value?.origin !== "string" ||
    !/^[a-f0-9]{64}$/.test(value.scope) ||
    !["openai-cli", "claude-cli"].includes(value.engine)
  )
    throw new Error("RELAY_BINDING_INVALID");
  return value;
}
export const personalOperations = new Set([
  "GET /v1/relay/routing",
  "GET /v1/relay/models",
  "GET /v1/relay/profile",
  "POST /v1/relay/models/test",
  "POST /v1/ai/run",
]);
