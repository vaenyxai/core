import { createHash } from "node:crypto";
import type { DatabaseHandle } from "../../db/database.js";
import { codexLoginConnectedAt } from "../harness/codex.js";
import { claudeLoginConnectedAt } from "./claude-login.js";
import { readProviderConnections } from "./connections.js";
import type { EngineChoice } from "./engine-slots.js";

type Side = "primary" | "backup";
type Proof = { signature: string; at: string; passed: boolean };

function signature(dir: string, slot: string, choice: EngineChoice) {
  const {provider, model, effort} = choice;
  const connection = readProviderConnections(dir)[provider];
  const login = provider === "codex" ? codexLoginConnectedAt("core")
    : provider === "claude-sub" ? claudeLoginConnectedAt("core") : null;
  const live = ["web","survey","manual","scheduled"].includes(slot) || slot.startsWith("schedule-");
  return createHash("sha256").update(JSON.stringify([provider, model, effort, login, connection, ...(live ? [slot, "search-v2"] : [])])).digest("hex");
}

export function recordAssignmentTest(db: DatabaseHandle, dir: string, slot: string, side: Side,
  choice: EngineChoice, passed: boolean) {
  const proof: Proof = { signature: signature(dir, slot, choice), at: new Date().toISOString(), passed };
  db.sqlite.prepare("INSERT INTO instance_settings(key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value")
    .run("assignment.test." + slot + "." + side + "." + proof.signature, JSON.stringify(proof));
}

export function assignmentTest(db: DatabaseHandle, dir: string, slot: string, side: Side, choice: EngineChoice | null) {
  if (!choice) return undefined;
  const key = "assignment.test." + slot + "." + side;
  const hash = signature(dir, slot, choice);
  const find = db.sqlite.prepare("SELECT value FROM instance_settings WHERE key=?");
  const row = (find.get(key + "." + hash) ?? find.get(key)) as {value:string} | undefined;
  if (!row) return undefined;
  const proof = JSON.parse(row.value) as Proof;
  if (proof.signature === hash) return { at: proof.at, passed: proof.passed };
  return undefined;
}
