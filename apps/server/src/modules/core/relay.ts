import {
  decodeRelayInlineFile,
  MAX_INLINE_TOTAL_BYTES,
} from "./relay-inline-files.js";
import { ApiRelayError } from "./relay-api-wire.js";
import { newestModels } from "@vaenyx/contracts";
import type {
  ResearchRequest,
  ResearchResponse,
  ResearchFile,
} from "@vaenyx/contracts";
import { readFileSync } from "node:fs";
import { runResearch } from "./relay-research.js";
import { assertResearchRequest } from "./research-validation.js";
// THE SUBSCRIPTION DOOR (Oskar, 2026-07-29). His apps live on Cloudflare and
// can only reach free models; his paid ChatGPT and Claude subscriptions can
// only be used by a machine that runs their CLIs. Vaenyx is that machine, so it
// opens a door: an app hands in a request, Vaenyx does the work on one of the
// two subscriptions and hands back the answer.
//
// What this door IS, exactly — the boundary Oskar drew and the reason the code
// stays small:
//   * It exposes TWO LOGINS, nothing else: openai-cli (Codex) and claude-cli.
//     The caller names the one it wants. It has no bearing on which model
//     Vaenyx itself is using, so changing that setting cannot surprise an app.
//   * One valid key gets every safe capability that this code implements and a
//     real probe verifies. There is no second list of per-key switches.
//   * It NEVER falls back to another model. The failure that matters most is
//     the whole machine being off, and a machine that is off cannot fall back
//     to anything — so falling back is the caller's job, and this door's job is
//     to be honest about why it could not help.
//   * Files arrive as short-lived links and are fetched here, used, and deleted.
//     Nothing a customer sent is left on this machine, and the log keeps only
//     what happened, never what was in it.
import { randomUUID } from "node:crypto";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";

import type { DatabaseHandle } from "../../db/database.js";
import {
  codexLoginConnectedAt,
  codexProfileSignedIn,
  runCodexRelay,
  runCodexResearchTurn,
} from "../harness/codex.js";
import {
  claudeLoginConnectedAt,
  claudeMachineLogin,
} from "../models/claude-login.js";
import { claudeSubscriptionRelay } from "../models/claude-subscription-provider.js";

import { capabilityOff } from "./capabilities.js";
import { relayBinding } from "./relay-binding.js";
import { archivedModelIds, provedCodexModels } from "../models/adopted-models.js";
import { namesRed, probePdf, redSquarePng } from "./capability-probe.js";
import { renderRelayPdfPages } from "./relay-pdf.js";
import { recordEngineUsage } from "./relay-usage.js";
import {
  cachedRelayModelCatalogue,
  findRelayModel,
  loadRelayModelCatalogue,
  RELAY_ENGINE_EFFORTS,
  type RelayCatalogueModel,
  type RelayModelCatalogue,
} from "./relay-models.js";
import {
  normalizeSearchRunEvidence,
  normalizeSearchEvidence,
  RELAY_CAPABILITY_PROBE_REVISION,
  RELAY_CONTRACT_VERSION,
  relaySearchPrompt,
  type RelaySearchResult,
  RELAY_CONTRACT_REVISION,
} from "./relay-search.js";

export const RELAY_ENGINES = ["openai-cli", "claude-cli"] as const;
export type RelayEngine = (typeof RELAY_ENGINES)[number];

// Contract v2 uses task-shaped names. The old names remain wire aliases only,
// so existing text/vision/reading/web clients keep working.
export const RELAY_CAPABILITIES = [
  "text_analysis",
  "structured_output",
  "vision_analysis",
  "document_analysis",
  "web_search",
  "research",
  // v1 aliases remain accepted on /v1/ai/run.
  "text",
  "web",
  "hearing",
  "speaking",
  "vision",
  "reading",
  "ocr",
  "drawing",
] as const;
export type RelayCapability = (typeof RELAY_CAPABILITIES)[number];

export const RELAY_SAFE_CAPABILITIES = [
  "text_analysis",
  "structured_output",
  "vision_analysis",
  "document_analysis",
  "web_search",
] as const;
export type RelaySafeCapability = (typeof RELAY_SAFE_CAPABILITIES)[number];

// Claude reads a PDF natively. Codex's documented input transport takes local
// images, so Vaenyx renders the PDF pages to temporary PNGs before the call.
// Both are real document paths and both stay behind a probe.
// `web_search` is enabled only when its live tool returns structured URLs.
const ENGINE_CAPABILITIES: Record<RelayEngine, RelaySafeCapability[]> = {
  "openai-cli": [...RELAY_SAFE_CAPABILITIES],
  "claude-cli": [...RELAY_SAFE_CAPABILITIES],
};

export function canonicalCapability(
  capability: RelayCapability,
): RelaySafeCapability | null {
  const aliases: Partial<Record<RelayCapability, RelaySafeCapability>> = {
    text: "text_analysis",
    text_analysis: "text_analysis",
    structured_output: "structured_output",
    vision: "vision_analysis",
    vision_analysis: "vision_analysis",
    reading: "document_analysis",
    document_analysis: "document_analysis",
    web: "web_search",
    web_search: "web_search",
  };
  return aliases[capability] ?? null;
}

// What a call may ASK FOR, per engine (contract 2.1, 2026-09-01): a
// reasoning-effort tier and a model, both valid for that one call only.
// Efforts are the engine's own tiers (relay-models.ts); models come from the
// engine's LIVE catalogue for the calling profile — never a stored list — and
// health reports what that catalogue last said, without asking again.
function engineEfforts(engine: RelayEngine): string[] {
  return [...RELAY_ENGINE_EFFORTS[engine]];
}

function engineModels(engine: RelayEngine, profileId: string): string[] {
  const catalogue = cachedRelayModelCatalogue(engine, profileId);
  return catalogue
    ? catalogue.models
        .filter((model) => model.selectable)
        .map((model) => model.id)
    : [];
}

function catalogueVerifiedAt(
  engine: RelayEngine,
  profileId: string,
): string | null {
  return cachedRelayModelCatalogue(engine, profileId)?.verified_at ?? null;
}

// ── Per-model evidence ──────────────────────────────────────────────────────
// A green tick is bound to (profile, engine, MODEL, capability, revision,
// path). Kept apart from the default-model probes so a model that was never
// tested cannot borrow the default's tick, and a revision bump retires all.
interface StoredModelProbe {
  ok: boolean;
  reason: string | null;
  actualModel: string | null;
  modelReportedByEngine: boolean;
  effort: string | null;
  path: "run" | "test";
  probedAt: string;
  revision: string;
  credentialVersion: string | null;
}

type StoredModelProbes = Partial<
  Record<
    RelayEngine,
    Record<string, Partial<Record<RelaySafeCapability, StoredModelProbe>>>
  >
>;

function modelProbeKey(profileId: string): string {
  return `relay.model-probes.${profileId}`;
}

function readModelProbes(
  database: DatabaseHandle,
  profileId: string,
): StoredModelProbes {
  const row = database.sqlite
    .prepare("SELECT value FROM instance_settings WHERE key = ?")
    .get(modelProbeKey(profileId)) as { value?: string } | undefined;
  try {
    return row?.value ? (JSON.parse(row.value) as StoredModelProbes) : {};
  } catch {
    return {};
  }
}

export function recordRelayModelProbe(
  database: DatabaseHandle,
  profileId: string,
  engine: RelayEngine,
  model: string,
  capability: RelaySafeCapability,
  probe: Omit<StoredModelProbe, "probedAt" | "revision" | "credentialVersion">,
): void {
  const current = readModelProbes(database, profileId);
  const forEngine = current[engine] ?? {};
  const next: StoredModelProbes = {
    ...current,
    [engine]: {
      ...forEngine,
      [model]: {
        ...forEngine[model],
        [capability]: {
          ...probe,
          credentialVersion:
            engine === "openai-cli"
              ? codexLoginConnectedAt(profileId)
              : claudeLoginConnectedAt(profileId),
          probedAt: new Date().toISOString(),
          revision: RELAY_CAPABILITY_PROBE_REVISION,
        },
      },
    },
  };
  database.sqlite
    .prepare(
      `INSERT INTO instance_settings (key, value, updated_at)
       VALUES (?, ?, CURRENT_TIMESTAMP)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value,
                                      updated_at = CURRENT_TIMESTAMP`,
    )
    .run(modelProbeKey(profileId), JSON.stringify(next));
}

export interface RelayModelVerification {
  capability: RelaySafeCapability;
  ok: boolean;
  reason: string | null;
  actual_model: string | null;
  model_reported_by_engine: boolean;
  effort: string | null;
  path: "run" | "test";
  at: string;
}

export function modelVerifications(
  database: DatabaseHandle,
  profileId: string,
  engine: RelayEngine,
  model: string,
): RelayModelVerification[] {
  const probes = readModelProbes(database, profileId)[engine]?.[model] ?? {};
  return RELAY_SAFE_CAPABILITIES.flatMap((capability) => {
    const probe = probes[capability];
    if (
      !probe ||
      probe.revision !== RELAY_CAPABILITY_PROBE_REVISION ||
      probe.credentialVersion !==
        (engine === "openai-cli"
          ? codexLoginConnectedAt(profileId)
          : claudeLoginConnectedAt(profileId))
    )
      return [];
    return [
      {
        capability,
        ok: probe.ok,
        reason: probe.reason,
        actual_model: probe.actualModel,
        model_reported_by_engine: probe.modelReportedByEngine,
        effort: probe.effort,
        path: probe.path,
        at: probe.probedAt,
      },
    ];
  });
}

export function relayModelProofs(database: DatabaseHandle, profileId: string) {
  return RELAY_ENGINES.flatMap((engine) =>
    engineSignedIn(engine, profileId)
      ? Object.keys(readModelProbes(database, profileId)[engine] ?? {}).flatMap(
          (model) =>
            modelVerifications(database, profileId, engine, model).map(
              (proof) => ({ ...proof, engine, model }),
            ),
        )
      : [],
  );
}
export interface RelayModelCatalogueEngine {
  engine: RelayEngine;
  capabilities?: RelaySafeCapability[];
  login_status: "connected" | "not_connected";
  catalogue_status: "ok" | "not_connected" | "unavailable";
  unavailable_reason: string | null;
  verified_at: string | null;
  default_model: string | null;
  efforts: string[];
  models: (RelayCatalogueModel & { verified: RelayModelVerification[] })[];
}

export interface RelayModelCatalogueResponse {
  contract_version: number;
  contract_revision: string;
  capability_probe_revision: string;
  engines: RelayModelCatalogueEngine[];
}

/** The live catalogue for the CALLING profile, both engines, each model
 *  carrying whatever this profile has proved on it under the current probe
 *  revision. Asks the engine (cached ten minutes); never a stored list. */
export async function relayModelCatalogue(
  database: DatabaseHandle,
  secretsDirectory: string,
  profileId: string,
  options: { force?: boolean } = {},
): Promise<RelayModelCatalogueResponse> {
  const engines: RelayModelCatalogueEngine[] = [];
  const personal = relayBinding(database, profileId);
  const archived = personal
    ? archivedModelIds(database)[personal.engine === "openai-cli" ? "codex" : "claude-sub"] ?? []
    : [];
  for (const engine of RELAY_ENGINES) {
    if (!engineSignedIn(engine, profileId)) {
      engines.push({
        engine,
        login_status: "not_connected",
        catalogue_status: "not_connected",
        unavailable_reason: "NOT_CONNECTED",
        verified_at: null,
        default_model: null,
        efforts: engineEfforts(engine),
        models: [],
      });
      continue;
    }
    let catalogue: RelayModelCatalogue;
    try {
      catalogue = await loadRelayModelCatalogue(
        engine,
        profileId,
        secretsDirectory,
        options,
      );
    } catch (error) {
      engines.push({
        engine,
        login_status: "connected",
        catalogue_status: "unavailable",
        unavailable_reason: publicRelayError(error, engine),
        verified_at: null,
        default_model: null,
        efforts: engineEfforts(engine),
        models: [],
      });
      continue;
    }
    const listed = catalogue.models;
    const models = engine === "openai-cli" && personal?.engine === engine
      ? [
          ...listed,
          ...provedCodexModels(database)
            .filter(({ id }) => !findRelayModel(catalogue, id))
            .map(({ id }) => admittedCodexRow(id)),
        ]
      : listed;
    engines.push({
      engine,
      // Catalogue support matches /profile. Verification remains per model and task.
      capabilities: [...ENGINE_CAPABILITIES[engine]],
      login_status: "connected",
      catalogue_status: "ok",
      unavailable_reason: null,
      verified_at: catalogue.verified_at,
      default_model: catalogue.default_model,
      efforts: engineEfforts(engine),
      models: newestModels(models, model => model.id)
        .filter((model) => personal?.engine !== engine || !archived.includes(model.id))
        .map((model) => ({
          ...model,
          verified: modelVerifications(database, profileId, engine, model.id),
        })),
    });
  }
  return {
    contract_version: RELAY_CONTRACT_VERSION,
    contract_revision: RELAY_CONTRACT_REVISION,
    capability_probe_revision: RELAY_CAPABILITY_PROBE_REVISION,
    engines,
  };
}

function admittedCodexRow(id: string): RelayCatalogueModel {
  return {
    id,
    resolved_id: id,
    display_name: id,
    default: false,
    selectable: true,
    unavailable_reason: null,
    efforts: [],
    default_effort: null,
    input: [],
    upgrade_to: null,
    model_reported_by_engine: false,
  };
}

// Resolve a caller's model/effort against the engine's live catalogue —
// refused by name, never accepted-and-ignored, never swapped for a default.
async function resolveRelaySelection(
  database: DatabaseHandle,
  engine: RelayEngine,
  profileId: string,
  secretsDirectory: string,
  requestedModel: string | undefined,
  requestedEffort: string | undefined,
): Promise<RelayCatalogueModel | null> {
  if (
    requestedEffort !== undefined &&
    !engineEfforts(engine).includes(requestedEffort)
  ) {
    throw new Error(`RELAY_EFFORT_INVALID:${engine}:${requestedEffort}`);
  }
  if (requestedModel === undefined) return null;
  if (!engineSignedIn(engine, profileId)) {
    throw new Error(`RELAY_PROFILE_NOT_CONNECTED:${engine}`);
  }
  let catalogue: RelayModelCatalogue;
  try {
    catalogue = await loadRelayModelCatalogue(
      engine,
      profileId,
      secretsDirectory,
    );
  } catch {
    throw new Error("RELAY_MODEL_CATALOGUE_UNAVAILABLE");
  }
  const admitted = engine === "openai-cli" &&
    relayBinding(database, profileId)?.engine === engine &&
    provedCodexModels(database).some(({ id }) => id === requestedModel);
  const chosen = findRelayModel(catalogue, requestedModel)
    ?? (admitted ? admittedCodexRow(requestedModel) : null);
  if (!chosen)
    throw new Error(`RELAY_MODEL_INVALID:${engine}:${requestedModel}`);
  if (!chosen.selectable) {
    throw new Error(`RELAY_MODEL_NOT_AVAILABLE:${engine}:${requestedModel}`);
  }
  if (
    requestedEffort !== undefined &&
    !chosen.efforts.includes(requestedEffort)
  ) {
    throw new Error(
      `RELAY_EFFORT_INVALID:${engine}:${chosen.id}:${requestedEffort}`,
    );
  }
  return chosen;
}

interface StoredProbe {
  available: boolean;
  unavailableReason: string | null;
  provider: string | null;
  model: string | null;
  probedAt: string;
  revision: string;
}

type StoredProbes = Partial<
  Record<RelayEngine, Partial<Record<RelaySafeCapability, StoredProbe>>>
>;

function probeKey(profileId: string): string {
  return `relay.probes.${profileId}`;
}

function readStoredProbes(
  database: DatabaseHandle,
  profileId: string,
): StoredProbes {
  const row = database.sqlite
    .prepare("SELECT value FROM instance_settings WHERE key = ?")
    .get(probeKey(profileId)) as { value?: string } | undefined;
  try {
    return row?.value ? (JSON.parse(row.value) as StoredProbes) : {};
  } catch {
    return {};
  }
}

export function recordRelayCapabilityProbe(
  database: DatabaseHandle,
  profileId: string,
  engine: RelayEngine,
  capability: RelaySafeCapability,
  probe: Omit<StoredProbe, "probedAt" | "revision"> & { probedAt?: string },
): void {
  const current = readStoredProbes(database, profileId);
  const next: StoredProbes = {
    ...current,
    [engine]: {
      ...current[engine],
      [capability]: {
        ...probe,
        probedAt: probe.probedAt ?? new Date().toISOString(),
        revision: RELAY_CAPABILITY_PROBE_REVISION,
      },
    },
  };
  database.sqlite
    .prepare(
      `INSERT INTO instance_settings (key, value, updated_at)
       VALUES (?, ?, CURRENT_TIMESTAMP)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value,
                                      updated_at = CURRENT_TIMESTAMP`,
    )
    .run(probeKey(profileId), JSON.stringify(next));
}

export interface RelayConfig {
  enabled: boolean;
  // Hosts a download link may point at. Without this, anyone holding a token
  // could make this machine fetch any address it can reach.
  fileHosts: string[];
  maxFiles: number;
  maxFileBytes: number;
  maxTotalBytes: number;
  timeoutSeconds: number;
  maxCallsPerMinute: number;
}

export const DEFAULT_RELAY_CONFIG: RelayConfig = {
  enabled: false,
  fileHosts: [],
  maxFiles: 5,
  maxFileBytes: 25 * 1024 * 1024,
  maxTotalBytes: 60 * 1024 * 1024,
  timeoutSeconds: 180,
  maxCallsPerMinute: 30,
};

const CONFIG_KEY = "relay.config";

export function readRelayConfig(database: DatabaseHandle): RelayConfig {
  const row = database.sqlite
    .prepare("SELECT value FROM instance_settings WHERE key = ?")
    .get(CONFIG_KEY) as { value?: string } | undefined;
  if (!row?.value) return { ...DEFAULT_RELAY_CONFIG };
  try {
    const stored = JSON.parse(row.value) as Partial<RelayConfig>;
    return { ...DEFAULT_RELAY_CONFIG, ...stored };
  } catch {
    return { ...DEFAULT_RELAY_CONFIG };
  }
}

export function writeRelayConfig(
  database: DatabaseHandle,
  changes: Partial<RelayConfig>,
): RelayConfig {
  const next: RelayConfig = { ...readRelayConfig(database), ...changes };
  next.fileHosts = [
    ...new Set(
      next.fileHosts.map((host) => host.trim().toLowerCase()).filter(Boolean),
    ),
  ];
  next.maxFiles = Math.min(20, Math.max(0, Math.round(next.maxFiles)));
  next.maxFileBytes = Math.min(
    200 * 1024 * 1024,
    Math.max(0, Math.round(next.maxFileBytes)),
  );
  next.maxTotalBytes = Math.min(
    400 * 1024 * 1024,
    Math.max(0, Math.round(next.maxTotalBytes)),
  );
  next.timeoutSeconds = Math.min(
    600,
    Math.max(10, Math.round(next.timeoutSeconds)),
  );
  next.maxCallsPerMinute = Math.min(
    600,
    Math.max(1, Math.round(next.maxCallsPerMinute)),
  );
  database.sqlite
    .prepare(
      `INSERT INTO instance_settings (key, value, updated_at)
       VALUES (?, ?, CURRENT_TIMESTAMP)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value,
                                      updated_at = CURRENT_TIMESTAMP`,
    )
    .run(CONFIG_KEY, JSON.stringify(next));
  return next;
}

export interface RelayHealth {
  contract_version: number;
  contract_revision: string;
  capability_probe_revision: string;
  on: boolean;
  engines: {
    id: RelayEngine;
    signedIn: boolean;
    capabilities: RelaySafeCapability[];
    capability_status: RelayCapabilityStatus[];
    // What a call may ask for on this engine. `models` is what the live
    // catalogue last listed for this profile (empty until it was asked —
    // GET /v1/relay/models asks); `model_catalogue_verified_at` says when.
    efforts: string[];
    models: string[];
    model_catalogue_verified_at: string | null;
  }[];
  limits: {
    maxFiles: number;
    maxFileBytes: number;
    maxTotalBytes: number;
    timeoutSeconds: number;
    maxCallsPerMinute: number;
  };
}

export interface RelayCapabilityStatus {
  engine: RelayEngine;
  login_status: "connected" | "not_connected";
  capability: RelaySafeCapability;
  supported: boolean;
  available: boolean;
  unavailable_reason: string | null;
  provider: string | null;
  model: string | null;
  last_probe_at: string | null;
}

function engineSignedIn(engine: RelayEngine, profileId: string): boolean {
  return engine === "openai-cli"
    ? codexProfileSignedIn(profileId)
    : claudeMachineLogin(profileId);
}

function capabilityStatuses(
  database: DatabaseHandle,
  profileId: string,
  engine: RelayEngine,
): RelayCapabilityStatus[] {
  const signedIn = engineSignedIn(engine, profileId);
  const probes = readStoredProbes(database, profileId)[engine] ?? {};
  return RELAY_SAFE_CAPABILITIES.map((capability) => {
    const supported = ENGINE_CAPABILITIES[engine].includes(capability);
    const probe = probes[capability];
    const globalOff =
      (capability === "web_search" && capabilityOff(database, "web")) ||
      (capability === "vision_analysis" && capabilityOff(database, "vision")) ||
      (capability === "document_analysis" &&
        capabilityOff(database, "reading"));
    const currentProbe = probe?.revision === RELAY_CAPABILITY_PROBE_REVISION;
    const available = Boolean(
      supported && signedIn && !globalOff && currentProbe && probe?.available,
    );
    return {
      engine,
      login_status: signedIn ? "connected" : "not_connected",
      capability,
      supported,
      available,
      unavailable_reason: available
        ? null
        : !supported
          ? "NOT_IMPLEMENTED"
          : !signedIn
            ? "NOT_CONNECTED"
            : globalOff
              ? "DISABLED_BY_OWNER_SAFETY_CEILING"
              : !currentProbe
                ? "NOT_PROBED"
                : (probe?.unavailableReason ?? "PROBE_FAILED"),
      provider: currentProbe ? (probe?.provider ?? null) : null,
      model: currentProbe ? (probe?.model ?? null) : null,
      last_probe_at: currentProbe ? (probe?.probedAt ?? null) : null,
    };
  });
}

// Health answers for the CALLING key's own profile (phase two, 2026-08-06):
// "signed in" used to mean Vaenyx's machine logins, which since the fallback
// was removed have no bearing on any app's calls — a health check that lights
// a button the run would refuse is worse than none. Cheap by construction:
// both checks are a file-stat in the profile's own directory.
export function relayHealth(
  database: DatabaseHandle,
  profileId: string,
): RelayHealth {
  const config = readRelayConfig(database);
  const openaiStatus = capabilityStatuses(database, profileId, "openai-cli");
  const claudeStatus = capabilityStatuses(database, profileId, "claude-cli");
  return {
    contract_version: RELAY_CONTRACT_VERSION,
    contract_revision: RELAY_CONTRACT_REVISION,
    capability_probe_revision: RELAY_CAPABILITY_PROBE_REVISION,
    on: config.enabled,
    engines: [
      {
        id: "openai-cli",
        signedIn: codexProfileSignedIn(profileId),
        capabilities: [...ENGINE_CAPABILITIES["openai-cli"]],
        capability_status: openaiStatus,
        efforts: engineEfforts("openai-cli"),
        models: engineModels("openai-cli", profileId),
        model_catalogue_verified_at: catalogueVerifiedAt(
          "openai-cli",
          profileId,
        ),
      },
      {
        id: "claude-cli",
        signedIn: claudeMachineLogin(profileId),
        capabilities: [...ENGINE_CAPABILITIES["claude-cli"]],
        capability_status: claudeStatus,
        efforts: engineEfforts("claude-cli"),
        models: engineModels("claude-cli", profileId),
        model_catalogue_verified_at: catalogueVerifiedAt(
          "claude-cli",
          profileId,
        ),
      },
    ],
    limits: {
      maxFiles: config.maxFiles,
      maxFileBytes: config.maxFileBytes,
      maxTotalBytes: config.maxTotalBytes,
      timeoutSeconds: config.timeoutSeconds,
      maxCallsPerMinute: config.maxCallsPerMinute,
    },
  };
}

export interface RelayFileRequest {
  id?: string;
  sha256?: string | null;
  mime?: string | null;
  name: string;
  url?: string;
  inline_base64?: string;
  file_ref?: { version: 1; token: string };
}

export interface RelayRunRequest {
  localRead?: import("./local-file-types.js").LocalFileRead;
  research?: ResearchRequest;
  task: string;
  prompt?: string;
  engine: RelayEngine;
  capability: RelayCapability;
  query?: string;
  allowedDomains?: string[];
  maxResults?: number;
  language?: string;
  region?: string;
  // Self-declared and IGNORED since phase two: the key is the identity, and a
  // field anyone can type is not. Still accepted on the wire so a v1 client
  // keeps working unchanged.
  caller?: string;
  files: RelayFileRequest[];
  // Which app key knocked. Always set — the shared door key retired in phase
  // two, so there is no callerless path left.
  appProfileId: string;
  // Per-call knobs (2026-08-30): a reasoning-effort tier and a model
  // override, valid for this one call only. Checked against the engine's own
  // whitelist — an illegal value is refused echoing the caller's word.
  effort?: string;
  model?: string;
}

export interface RelayRunResult {
  research?: ResearchResponse;
  text: string;
  engine: RelayEngine;
  provider: string;
  // The model that ran, as far as the engine will say: Claude reports it
  // (model_reported_by_engine = true); Codex echoes the thread's configured
  // model and would have failed the turn on an unsupported one.
  model: string;
  requested_model: string | null;
  model_reported_by_engine: boolean;
  model_evidence: string;
  effort: string | null;
  effort_reported_by_engine: boolean;
  contract_revision: string;
  ms: number;
  searched_at: string | null;
  query: string | null;
  results: RelaySearchResult[];
  citations: string[];
  fallback_occurred: false;
  fallback_disclosure: string;
  capability_probe_revision: string;
  structured?: unknown;
}

const recentRelayCalls = new Map<string, number[]>();

export function assertRelayRateLimit(
  profileId: string,
  maxCallsPerMinute: number,
  now: number = Date.now(),
): void {
  const cutoff = now - 60_000;
  const recent = (recentRelayCalls.get(profileId) ?? []).filter(
    (timestamp) => timestamp > cutoff,
  );
  if (recent.length >= maxCallsPerMinute) {
    recentRelayCalls.set(profileId, recent);
    throw new Error("RELAY_RATE_LIMITED");
  }
  recent.push(now);
  recentRelayCalls.set(profileId, recent);
}

function mediaTypeFor(name: string, headerType: string | null): string {
  const clean = (headerType ?? "").split(";")[0]?.trim().toLowerCase() ?? "";
  if (clean.startsWith("image/") || clean === "application/pdf") return clean;
  const lower = name.toLowerCase();
  if (lower.endsWith(".pdf")) return "application/pdf";
  if (lower.endsWith(".png")) return "image/png";
  if (lower.endsWith(".webp")) return "image/webp";
  return "image/jpeg";
}

// Fetch the linked files into a scratch folder. Everything about this is
// bounded: which hosts, how many, how big each, how big in total, how long.
// Over any limit is an error the caller can read, never a silent truncation.
async function fetchLinkedFiles(
  files: RelayFileRequest[],
  config: RelayConfig,
  directory: string,
): Promise<{ path: string; base64: string; mediaType: string }[]> {
  if (files.length > config.maxFiles) throw new Error("RELAY_TOO_MANY_FILES");
  const fetched: { path: string; base64: string; mediaType: string }[] = [];
  let total = 0,
    inlineTotal = 0;

  for (const file of files) {
    const inline = decodeRelayInlineFile(file, config.maxFileBytes);
    if (inline) {
      inlineTotal += inline.body.length;
      total += inline.body.length;
      if (inlineTotal > MAX_INLINE_TOTAL_BYTES || total > config.maxTotalBytes)
        throw Error("RELAY_TOTAL_TOO_LARGE");
      const path = resolve(
        directory,
        randomUUID() +
          "-" +
          file.name.replace(/[^a-zA-Z0-9._ -]/g, "_").slice(-60),
      );
      writeFileSync(path, inline.body);
      fetched.push({
        path,
        base64: inline.body.toString("base64"),
        mediaType: inline.mime,
      });
      continue;
    }
    let host: string;
    try {
      const parsed = new URL(file.url!);
      if (parsed.protocol !== "https:") throw new Error("insecure");
      host = parsed.hostname.toLowerCase();
    } catch {
      throw new Error("RELAY_HOST_NOT_ALLOWED:unparseable");
    }
    const allowed = config.fileHosts.some(
      (entry) => host === entry || host.endsWith(`.${entry}`),
    );
    if (!allowed) throw new Error(`RELAY_HOST_NOT_ALLOWED:${host}`);

    let response: Response;
    try {
      response = await fetch(file.url!, {
        redirect: "follow",
        signal: AbortSignal.timeout(config.timeoutSeconds * 1000),
      });
    } catch (error) {
      throw new Error(`RELAY_FETCH_FAILED:${host}`, { cause: error });
    }
    if (!response.ok) {
      throw new Error(`RELAY_FETCH_FAILED:${response.status}`);
    }
    const declared = Number(response.headers.get("content-length") ?? "0");
    if (declared > config.maxFileBytes) throw new Error("RELAY_FILE_TOO_LARGE");

    const body = Buffer.from(await response.arrayBuffer());
    if (body.byteLength > config.maxFileBytes) {
      throw new Error("RELAY_FILE_TOO_LARGE");
    }
    total += body.byteLength;
    if (total > config.maxTotalBytes) throw new Error("RELAY_TOTAL_TOO_LARGE");

    const path = resolve(directory, `${randomUUID()}-${file.name.slice(-60)}`);
    writeFileSync(path, body);
    fetched.push({
      path,
      base64: body.toString("base64"),
      mediaType: mediaTypeFor(file.name, response.headers.get("content-type")),
    });
  }
  return fetched;
}

// What one profile's door looks like from the app's side. No credential, no
// token, no export of any kind — connected or not, and the account file's own
// timestamp. A leaked app key must not be exchangeable for anything that signs
// in somewhere else.
//
// There is no shared-door mode any more (Oskar, 2026-08-02): a profile's calls
// ride the profile's own login, full stop. An engine the app has not connected
// is a clear "not connected" — never Vaenyx's own account by proxy. The `mode`
// field survives on the wire, always "dedicated", so a client written against
// v1 does not break parsing; it says one true thing and will go in v2.
export interface RelayProfileEngineStatus {
  id: RelayEngine;
  connected: boolean;
  connectedAt: string | null;
  capabilities: RelaySafeCapability[];
  capability_status: RelayCapabilityStatus[];
  efforts: string[];
  models: string[];
  model_catalogue_verified_at: string | null;
}

export function relayProfileEngineStatus(
  database: DatabaseHandle,
  profileId: string,
): {
  contract_version: number;
  contract_revision: string;
  capability_probe_revision: string;
  mode: "dedicated";
  engines: RelayProfileEngineStatus[];
} {
  return {
    contract_version: RELAY_CONTRACT_VERSION,
    contract_revision: RELAY_CONTRACT_REVISION,
    capability_probe_revision: RELAY_CAPABILITY_PROBE_REVISION,
    mode: "dedicated",
    engines: [
      {
        id: "openai-cli",
        connected: codexProfileSignedIn(profileId),
        connectedAt: codexLoginConnectedAt(profileId),
        capabilities: [...ENGINE_CAPABILITIES["openai-cli"]],
        capability_status: capabilityStatuses(
          database,
          profileId,
          "openai-cli",
        ),
        efforts: engineEfforts("openai-cli"),
        models: engineModels("openai-cli", profileId),
        model_catalogue_verified_at: catalogueVerifiedAt(
          "openai-cli",
          profileId,
        ),
      },
      {
        id: "claude-cli",
        connected: claudeMachineLogin(profileId),
        connectedAt: claudeLoginConnectedAt(profileId),
        capabilities: [...ENGINE_CAPABILITIES["claude-cli"]],
        capability_status: capabilityStatuses(
          database,
          profileId,
          "claude-cli",
        ),
        efforts: engineEfforts("claude-cli"),
        models: engineModels("claude-cli", profileId),
        model_catalogue_verified_at: catalogueVerifiedAt(
          "claude-cli",
          profileId,
        ),
      },
    ],
  };
}

// ── One model, one capability, one real call ────────────────────────────────
// The per-model Test (contract 2.1): a caller picks a model and proves it on
// the capability it means to use, before assigning work to it. The evidence
// is recorded against that model alone; nothing here lights a default's tick.
export interface RelayModelTestRequest {
  engine: RelayEngine;
  model: string;
  effort?: string;
  capability?: RelaySafeCapability;
}

export interface RelayModelTestResult {
  engine: RelayEngine;
  capability: RelaySafeCapability;
  requested_model: string;
  model: string | null;
  model_reported_by_engine: boolean;
  model_evidence: string;
  effort: string | null;
  effort_reported_by_engine: boolean;
  status: "ok" | "failed";
  unavailable_reason: string | null;
  ms: number;
  verified_at: string;
  contract_revision: string;
  capability_probe_revision: string;
}

export async function probeRelayModel(
  database: DatabaseHandle,
  secretsDirectory: string,
  profileId: string,
  request: RelayModelTestRequest,
): Promise<RelayModelTestResult> {
  const config = readRelayConfig(database);
  if (!config.enabled) throw new Error("RELAY_OFF");
  assertRelayRateLimit(profileId, config.maxCallsPerMinute);
  const capability = request.capability ?? "text_analysis";
  const chosen = await resolveRelaySelection(
    database,
    request.engine,
    profileId,
    secretsDirectory,
    request.model,
    request.effort,
  );
  if (!chosen) throw new Error("RELAY_MODEL_REQUIRED");
  if (capability === "vision_analysis" && capabilityOff(database, "vision")) {
    throw new Error("RELAY_CAPABILITY_OFF:vision_analysis");
  }
  if (capability === "document_analysis" && capabilityOff(database, "reading"))
    throw new Error("RELAY_CAPABILITY_OFF:document_analysis");
  if (capability === "web_search" && capabilityOff(database, "web"))
    throw new Error("RELAY_CAPABILITY_OFF:web_search");

  const started = Date.now();
  const scratch = resolve(tmpdir(), "vaenyx-relay-model-test", randomUUID());
  mkdirSync(scratch, { recursive: true });
  const finish = (outcome: {
    ok: boolean;
    reason: string | null;
    model: string | null;
    reported: boolean;
    effort: string | null;
    effortReported: boolean;
  }): RelayModelTestResult => {
    recordRelayModelProbe(
      database,
      profileId,
      request.engine,
      chosen.id,
      capability,
      {
        ok: outcome.ok,
        reason: outcome.reason,
        actualModel: outcome.model,
        modelReportedByEngine: outcome.reported,
        effort: outcome.effort,
        path: "test",
      },
    );
    return {
      engine: request.engine,
      capability,
      requested_model: chosen.id,
      model: outcome.model,
      model_reported_by_engine: outcome.reported,
      model_evidence: outcome.reported
        ? "engine_report"
        : "thread_config_echo_and_turn_completed",
      effort: outcome.effort,
      effort_reported_by_engine: outcome.effortReported,
      status: outcome.ok ? "ok" : "failed",
      unavailable_reason: outcome.ok ? null : outcome.reason,
      ms: Date.now() - started,
      verified_at: new Date().toISOString(),
      contract_revision: RELAY_CONTRACT_REVISION,
      capability_probe_revision: RELAY_CAPABILITY_PROBE_REVISION,
    };
  };

  try {
    const image = capability === "vision_analysis" ? redSquarePng() : null;
    const imagePath = resolve(scratch, "probe.png");
    if (image) writeFileSync(imagePath, image);
    const pdfCode = "VAENYX-" + randomUUID().slice(0, 8).toUpperCase();
    const pdf = capability === "document_analysis" ? probePdf(pdfCode) : null;
    const web = capability === "web_search";
    const search = {
      query: "W3C Web standards",
      allowedDomains: ["w3.org"],
      maxResults: 3,
    };
    // Each capability is judged the way a real call of that kind is used:
    // text by a plain one-word reply, structured output by the same strict
    // JSON rule the run path enforces (RELAY_STRUCTURED_OUTPUT_INVALID), and
    // vision by naming the colour of a generated square. Judging a text test
    // by strict JSON failed models that wrap JSON in a code fence (haiku,
    // live 2026-09-04) although their text answers are fine.
    const prompt = pdf
      ? "Read the attached PDF. Return only the exact VAENYX code printed on its page."
      : web
        ? relaySearchPrompt(search)
        : capability === "vision_analysis"
          ? "What color is the square in the attached image? Reply with the color only."
          : capability === "structured_output"
            ? 'Return exactly this JSON and nothing else: {"vaenyx_probe":"ok"}'
            : "Reply with exactly the single word PONG and nothing else.";
    recordEngineUsage(database, profileId, request.engine);
    const output =
      request.engine === "openai-cli"
        ? await runCodexRelay(
            prompt,
            pdf
              ? await renderRelayPdfPages(pdf, scratch)
              : image
                ? [imagePath]
                : [],
            profileId,
            web,
            request.effort,
            chosen.id,
          )
        : await claudeSubscriptionRelay(
            secretsDirectory,
            prompt,
            pdf
              ? { base64: pdf.toString("base64"), mediaType: "application/pdf" }
              : image
                ? { base64: image.toString("base64"), mediaType: "image/png" }
                : undefined,
            profileId,
            web,
            {
              model: chosen.id,
              expectedModel: chosen.resolved_id,
              effort: request.effort,
            },
          );
    let ok: boolean;
    if (pdf) {
      ok = output.text.trim() === pdfCode;
    } else if (web) {
      ok = normalizeSearchEvidence(output.searchEvidence, search).length > 0;
    } else if (capability === "vision_analysis") {
      ok = namesRed(output.text);
    } else if (capability === "structured_output") {
      try {
        ok =
          (JSON.parse(output.text) as { vaenyx_probe?: unknown })
            .vaenyx_probe === "ok";
      } catch {
        ok = false;
      }
    } else {
      ok = output.text.toUpperCase().includes("PONG");
    }
    return finish({
      ok,
      reason: ok
        ? null
        : web
          ? "VERIFIABLE_SOURCES_NOT_RETURNED"
          : pdf
            ? "DOCUMENT_PROBE_FAILED"
            : capability === "vision_analysis"
              ? "VISION_PROBE_FAILED"
              : capability === "structured_output"
                ? "STRUCTURED_PROBE_FAILED"
                : "TEXT_PROBE_FAILED",
      model: output.model,
      reported: output.modelReportedByEngine,
      effort: output.reasoningEffort ?? request.effort ?? null,
      effortReported:
        request.engine === "openai-cli" && output.reasoningEffort !== null,
    });
  } catch (error) {
    return finish({
      ok: false,
      reason: publicRelayError(error, request.engine),
      model: null,
      reported: false,
      effort: request.effort ?? null,
      effortReported: false,
    });
  } finally {
    rmSync(scratch, { force: true, recursive: true });
  }
}

export async function probeRelayCapabilities(
  database: DatabaseHandle,
  secretsDirectory: string,
  profileId: string,
): Promise<ReturnType<typeof relayProfileEngineStatus>> {
  assertRelayRateLimit(profileId, readRelayConfig(database).maxCallsPerMinute);
  const scratch = resolve(tmpdir(), "vaenyx-relay-probe", randomUUID());
  mkdirSync(scratch, { recursive: true });
  const imagePath = resolve(scratch, "probe.png");
  const image = redSquarePng();
  writeFileSync(imagePath, image);
  const documentCode = `VAENYX-${randomUUID()
    .replace(/-/g, "")
    .slice(0, 6)
    .toUpperCase()}`;
  const document = probePdf(documentCode);
  const documentPaths = await renderRelayPdfPages(document, scratch);

  const call = async (
    engine: RelayEngine,
    prompt: string,
    options: { web?: boolean; image?: boolean; pdf?: boolean } = {},
  ) => {
    recordEngineUsage(database, profileId, engine);
    return engine === "openai-cli"
      ? runCodexRelay(
          prompt,
          options.pdf ? documentPaths : options.image ? imagePath : undefined,
          profileId,
          options.web === true,
        )
      : claudeSubscriptionRelay(
          secretsDirectory,
          prompt,
          options.pdf
            ? {
                base64: document.toString("base64"),
                mediaType: "application/pdf",
              }
            : options.image
              ? { base64: image.toString("base64"), mediaType: "image/png" }
              : undefined,
          profileId,
          options.web === true,
        );
  };

  const note = (
    engine: RelayEngine,
    capability: RelaySafeCapability,
    available: boolean,
    detail: { provider?: string; model?: string; reason?: string } = {},
  ) =>
    recordRelayCapabilityProbe(database, profileId, engine, capability, {
      available,
      unavailableReason: available ? null : (detail.reason ?? "PROBE_FAILED"),
      provider: detail.provider ?? null,
      model: detail.model ?? null,
    });

  const probeEngine = async (engine: RelayEngine) => {
    if (!engineSignedIn(engine, profileId)) return;
    try {
      const output = await call(
        engine,
        'Return exactly this JSON and nothing else: {"vaenyx_probe":"ok"}',
      );
      const parsed = JSON.parse(output.text) as { vaenyx_probe?: unknown };
      const ok = parsed.vaenyx_probe === "ok";
      for (const capability of [
        "text_analysis",
        "structured_output",
      ] as const) {
        note(engine, capability, ok, {
          provider: output.provider,
          model: output.model,
          reason: "STRUCTURED_PROBE_FAILED",
        });
      }
    } catch (error) {
      for (const capability of [
        "text_analysis",
        "structured_output",
      ] as const) {
        note(engine, capability, false, {
          reason: publicRelayError(error, engine),
        });
      }
    }

    try {
      const output = await call(
        engine,
        "What color is the square in the attached image? Reply with the color only.",
        { image: true },
      );
      note(engine, "vision_analysis", namesRed(output.text), {
        provider: output.provider,
        model: output.model,
        reason: "VISION_PROBE_FAILED",
      });
    } catch (error) {
      note(engine, "vision_analysis", false, {
        reason: publicRelayError(error, engine),
      });
    }

    try {
      const output = await call(
        engine,
        "Read the attached PDF and reply with the exact VAENYX code printed on its page. Reply with the code only.",
        { pdf: true },
      );
      note(engine, "document_analysis", output.text.includes(documentCode), {
        provider: output.provider,
        model: output.model,
        reason: "DOCUMENT_PROBE_FAILED",
      });
    } catch (error) {
      note(engine, "document_analysis", false, {
        reason: publicRelayError(error, engine),
      });
    }

    if (!capabilityOff(database, "web")) {
      try {
        const output = await call(
          engine,
          relaySearchPrompt({
            query: "OpenAI Codex CLI official documentation",
            allowedDomains: ["openai.com", "chatgpt.com"],
            maxResults: 3,
          }),
          { web: true },
        );
        const evidence = normalizeSearchRunEvidence(
          output.searchEvidence,
          output.text,
          {
            allowedDomains: ["openai.com", "chatgpt.com"],
            maxResults: 3,
          },
        );
        note(engine, "web_search", evidence.length > 0, {
          provider: output.provider,
          model: output.model,
          reason: "VERIFIABLE_SOURCES_NOT_RETURNED",
        });
      } catch (error) {
        note(engine, "web_search", false, {
          reason: publicRelayError(error, engine),
        });
      }
    }
  };

  try {
    await Promise.all(RELAY_ENGINES.map((engine) => probeEngine(engine)));
    return relayProfileEngineStatus(database, profileId);
  } finally {
    rmSync(scratch, { force: true, recursive: true });
  }
}

export async function runRelay(
  database: DatabaseHandle,
  secretsDirectory: string,
  request: RelayRunRequest,
): Promise<RelayRunResult> {
  const config = readRelayConfig(database);
  if (!config.enabled) throw new Error("RELAY_OFF");
  if (
    request.capability !== "research" &&
    request.files.some((f) => f.file_ref || (!f.url && !f.inline_base64))
  )
    throw new Error("RELAY_LOCAL_FILE_RESEARCH_REQUIRED");
  assertRelayRateLimit(request.appProfileId, config.maxCallsPerMinute);
  if (request.capability === "research") {
    assertResearchRequest(request.research, request.files, request.model);
    if (!request.prompt?.trim()) throw new Error("RELAY_PROMPT_REQUIRED");
    const researchRequest = request.research;
    if (
      researchRequest.budget.max_download_bytes > config.maxTotalBytes ||
      researchRequest.budget.max_elapsed_ms > config.timeoutSeconds * 1000
    )
      throw new Error("RELAY_RESEARCH_LIMIT_EXCEEDED");
    if (
      (researchRequest.allowed_tools.some(
        (tool) => tool === "search" || tool === "read_url",
      ) &&
        capabilityOff(database, "web")) ||
      (researchRequest.allowed_tools.some(
        (tool) => tool === "read_file" || tool === "read_url",
      ) &&
        capabilityOff(database, "reading"))
    )
      throw new Error("RELAY_CAPABILITY_OFF:research");
    let chosen: RelayCatalogueModel | null = null;
    const research = await runResearch({
      research: researchRequest,
      files: request.files as ResearchFile[],
      prompt: request.prompt,
      query: request.query,
      model: request.model!,
      fileHosts: config.fileHosts,
      allowedDomains: request.allowedDomains ?? [],
      maxFileBytes: Math.min(config.maxFileBytes, config.maxTotalBytes),
      maxFiles: config.maxFiles,
      visionEnabled: !capabilityOff(database, "vision"),
      localRead: request.localRead,
      modelCall: async (prompt, imagePaths, web, signal) => {
        chosen ??= await resolveRelaySelection(
          database,
          request.engine,
          request.appProfileId,
          secretsDirectory,
          request.model,
          request.effort,
        );
        signal.throwIfAborted();
        recordEngineUsage(database, request.appProfileId, request.engine);
        if (request.engine === "openai-cli")
          return runCodexResearchTurn(
            prompt,
            imagePaths,
            request.appProfileId,
            web,
            request.effort,
            chosen!.id,
            signal,
          );
        const attachments = imagePaths.map((path) => {
          const body = readFileSync(path);
          return {
            base64: body.toString("base64"),
            mediaType:
              body[0] === 0xff
                ? "image/jpeg"
                : body.subarray(8, 12).toString() === "WEBP"
                  ? "image/webp"
                  : "image/png",
          };
        });
        return claudeSubscriptionRelay(
          secretsDirectory,
          prompt,
          attachments,
          request.appProfileId,
          web,
          {
            model: chosen!.id,
            expectedModel: chosen!.resolved_id,
            effort: request.effort,
            signal,
          },
        );
      },
    });
    return {
      text: JSON.stringify(research.result),
      engine: request.engine,
      provider: request.engine === "openai-cli" ? "openai" : "anthropic",
      model: research.model.actual ?? "unknown",
      requested_model: request.model!,
      model_reported_by_engine: research.model.actual !== null,
      model_evidence: research.model.evidence ?? "unknown",
      effort: request.effort ?? null,
      effort_reported_by_engine: false,
      contract_revision: "2.2",
      ms: Math.round(research.usage.elapsed_ms),
      searched_at: null,
      query: request.query ?? null,
      results: [],
      citations: research.sources.flatMap((source) =>
        source.url ? [source.url] : [],
      ),
      fallback_occurred: false,
      fallback_disclosure:
        "No fallback. Only the selected subscription engine was used.",
      capability_probe_revision: RELAY_CAPABILITY_PROBE_REVISION,
      research,
    };
  }
  if (request.research !== undefined) throw new Error("invalid_research_input");
  const capability = canonicalCapability(request.capability);
  if (
    !capability ||
    !ENGINE_CAPABILITIES[request.engine].includes(capability)
  ) {
    throw new Error(
      `RELAY_CAPABILITY_UNSUPPORTED:${request.engine}:${request.capability}`,
    );
  }
  const safetyCeiling =
    capability === "web_search"
      ? "web"
      : capability === "vision_analysis"
        ? "vision"
        : capability === "document_analysis"
          ? "reading"
          : null;
  if (safetyCeiling && capabilityOff(database, safetyCeiling)) {
    throw new Error(`RELAY_CAPABILITY_OFF:${capability}`);
  }

  // One valid relay key gets every implemented safe capability. There is no
  // per-key capability grant here; the key, Tailnet boundary, engine login and
  // machine-wide safety ceiling are the complete authorization chain.
  const prompt = request.prompt?.trim();
  const query =
    request.query?.trim() || (capability === "web_search" ? prompt : "");
  if (capability === "web_search" && !query)
    throw new Error("RELAY_QUERY_REQUIRED");
  if (capability !== "web_search" && !prompt)
    throw new Error("RELAY_PROMPT_REQUIRED");

  // Per-call model/effort (contract 2.1): resolved against the engine's LIVE
  // catalogue for this profile and refused echoing the caller's own word —
  // never accepted-and-ignored, never swapped for the default.
  const chosen = await resolveRelaySelection(
    database,
    request.engine,
    request.appProfileId,
    secretsDirectory,
    request.model,
    request.effort,
  );

  // The call rides the profile's own login, nothing else. The shared door
  // key — the last path that used Vaenyx's own credentials here — retired in
  // phase two.
  const profileKey = request.appProfileId;

  const started = Date.now();
  const scratch = resolve(tmpdir(), "vaenyx-relay", randomUUID());
  mkdirSync(scratch, { recursive: true });
  try {
    const files = await fetchLinkedFiles(request.files, config, scratch);
    const attachment = files[0];
    if (
      files.some((f) => f.mediaType.startsWith("image/")) &&
      capabilityOff(database, "vision")
    )
      throw Error("RELAY_CAPABILITY_OFF:vision_analysis");
    if (
      files.some((f) => f.mediaType === "application/pdf") &&
      capabilityOff(database, "reading")
    )
      throw Error("RELAY_CAPABILITY_OFF:document_analysis");
    if (
      (capability === "vision_analysis" ||
        capability === "document_analysis") &&
      !attachment
    ) {
      throw new Error("RELAY_NO_FILE");
    }
    if (
      capability === "vision_analysis" &&
      files.some((file) => !file.mediaType.startsWith("image/"))
    ) {
      throw new Error("RELAY_IMAGE_REQUIRED");
    }
    if (
      capability === "document_analysis" &&
      files.some((file) => file.mediaType !== "application/pdf")
    ) {
      throw new Error("RELAY_PDF_REQUIRED");
    }

    // Counted before the engine answers: a failed call still hit the
    // subscription, and "which app spent this" must include the failures.
    recordEngineUsage(database, request.appProfileId, request.engine);

    // A web-search call is a text call whose engine child is allowed the ONE extra
    // tool, live web search — decided here, enforced inside each engine
    // (separate session lane / tool allow-list), never by prompt alone.
    const allowWeb = capability === "web_search";
    const enginePrompt = allowWeb
      ? relaySearchPrompt({
          query: query!,
          allowedDomains: request.allowedDomains,
          maxResults: request.maxResults,
          language: request.language,
          region: request.region,
        })
      : prompt!;
    const codexImagePaths: string[] = [];
    if (request.engine === "openai-cli")
      for (const file of files) {
        if (file.mediaType === "application/pdf") {
          const folder = resolve(scratch, randomUUID());
          mkdirSync(folder, { recursive: true });
          codexImagePaths.push(
            ...(await renderRelayPdfPages(
              Buffer.from(file.base64, "base64"),
              folder,
            )),
          );
        } else if (file.mediaType.startsWith("image/"))
          codexImagePaths.push(file.path);
        else throw Error("RELAY_FILE_TYPE_UNSUPPORTED");
      }
    const engineResult =
      request.engine === "claude-cli"
        ? await claudeSubscriptionRelay(
            secretsDirectory,
            enginePrompt,
            files.length
              ? files.map((file) => ({
                  base64: file.base64,
                  mediaType: file.mediaType,
                }))
              : undefined,
            profileKey,
            allowWeb,
            chosen || request.effort
              ? {
                  ...(chosen
                    ? { model: chosen.id, expectedModel: chosen.resolved_id }
                    : {}),
                  ...(request.effort ? { effort: request.effort } : {}),
                }
              : undefined,
          )
        : await runCodexRelay(
            enginePrompt,
            codexImagePaths,
            profileKey,
            allowWeb,
            request.effort,
            chosen?.id,
          );

    const results = allowWeb
      ? normalizeSearchRunEvidence(
          engineResult.searchEvidence,
          engineResult.text,
          {
            allowedDomains: request.allowedDomains,
            maxResults: request.maxResults,
          },
        )
      : [];
    if (allowWeb && results.length === 0) {
      recordRelayCapabilityProbe(
        database,
        request.appProfileId,
        request.engine,
        capability,
        {
          available: false,
          unavailableReason: "VERIFIABLE_SOURCES_NOT_RETURNED",
          provider: engineResult.provider,
          model: engineResult.model,
        },
      );
      throw new Error(
        `RELAY_CAPABILITY_UNSUPPORTED:${request.engine}:web_search:VERIFIABLE_SOURCES_NOT_RETURNED`,
      );
    }

    let structured: unknown;
    if (capability === "structured_output") {
      try {
        structured = JSON.parse(engineResult.text);
      } catch {
        throw new Error("RELAY_STRUCTURED_OUTPUT_INVALID");
      }
    }

    // A successful ordinary call refreshes the DEFAULT-model evidence only when
    // it ran on the default; a call on a chosen model proves that model.
    if (chosen) {
      recordRelayModelProbe(
        database,
        request.appProfileId,
        request.engine,
        chosen.id,
        capability,
        {
          ok: true,
          reason: null,
          actualModel: engineResult.model,
          modelReportedByEngine: engineResult.modelReportedByEngine,
          effort: engineResult.reasoningEffort ?? request.effort ?? null,
          path: "run",
        },
      );
    } else {
      recordRelayCapabilityProbe(
        database,
        request.appProfileId,
        request.engine,
        capability,
        {
          available: true,
          unavailableReason: null,
          provider: engineResult.provider,
          model: engineResult.model,
        },
      );
    }

    return {
      text: engineResult.text,
      engine: request.engine,
      provider: engineResult.provider,
      model: engineResult.model,
      requested_model: chosen?.id ?? null,
      model_reported_by_engine: engineResult.modelReportedByEngine,
      model_evidence: engineResult.modelReportedByEngine
        ? "engine_report"
        : "thread_config_echo_and_turn_completed",
      effort: engineResult.reasoningEffort ?? request.effort ?? null,
      effort_reported_by_engine:
        request.engine === "openai-cli" &&
        engineResult.reasoningEffort !== null,
      contract_revision: RELAY_CONTRACT_REVISION,
      ms: Date.now() - started,
      searched_at: allowWeb ? new Date().toISOString() : null,
      query: allowWeb ? query! : null,
      results,
      citations: results.map((result) => result.url),
      fallback_occurred: false,
      fallback_disclosure:
        "No fallback. This request used only the selected subscription engine.",
      capability_probe_revision: RELAY_CAPABILITY_PROBE_REVISION,
      ...(structured === undefined ? {} : { structured }),
    };
  } finally {
    // Whatever happened, the customer's file does not stay on this machine.
    rmSync(scratch, { force: true, recursive: true });
  }
}

// The log is deliberately thin: when, what kind of job, which engine, how long,
// and whether it worked. Never the prompt, never the file, never the answer.
export function recordRelayCall(
  database: DatabaseHandle,
  entry: {
    task: string;
    engine: string;
    capability: string;
    ms: number;
    ok: boolean;
    failure: string | null;
    // Which app made the call: an app_profiles.id, or "door" for the shared
    // key. WHO belongs in the log; what was said still never does.
    appId?: string | null;
  },
): void {
  database.sqlite
    .prepare(
      `INSERT INTO relay_calls (id, task, engine, capability, ms, ok, failure, app_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      randomUUID(),
      entry.task.slice(0, 60),
      entry.engine,
      entry.capability,
      entry.ms,
      entry.ok ? 1 : 0,
      entry.failure?.slice(0, 200) ?? null,
      entry.appId ?? "door",
    );
  database.sqlite
    .prepare(
      `DELETE FROM relay_calls WHERE id NOT IN (
         SELECT id FROM relay_calls ORDER BY created_at DESC, rowid DESC LIMIT 50
       )`,
    )
    .run();
}

export function listRelayCalls(database: DatabaseHandle, appId?: string): {
  task: string;
  engine: string;
  capability: string;
  ms: number;
  ok: boolean;
  failure: string | null;
  createdAt: string;
}[] {
  const rows = database.sqlite
    .prepare(
      `SELECT task, engine, capability, ms, ok, failure, created_at AS createdAt
       FROM relay_calls ${appId === undefined ? "" : "WHERE app_id = ?"}
       ORDER BY created_at DESC, rowid DESC LIMIT 20`,
    )
    .all(...(appId === undefined ? [] : [appId])) as {
    task: string;
    engine: string;
    capability: string;
    ms: number;
    ok: number;
    failure: string | null;
    createdAt: string;
  }[];
  return rows.map((row) => ({ ...row, ok: row.ok === 1 }));
}

export function publicRelayError(error: unknown, engine: RelayEngine): string {
  if (
    error instanceof ApiRelayError &&
    /^RELAY_[A-Z0-9_]+$/.test(error.message)
  )
    return error.message;
  const raw = error instanceof Error ? error.message : "";
  // Expose only stable categories. Provider errors may contain private paths or keys.
  if (engine === "openai-cli") {
    const failures = new Map([
      ["CODEX_NOT_LOGGED_IN", "RELAY_NOT_SIGNED_IN:openai-cli"],
      ["CODEX_THREAD_START_FAILED", "RELAY_CODEX_THREAD_START_FAILED"],
      ["CODEX_TURN_FAILED", "RELAY_CODEX_TURN_FAILED"],
      ["CODEX_TURN_CANCELLED", "RELAY_CODEX_TURN_CANCELLED"],
      ["CODEX_RETURNED_NO_ANSWER", "RELAY_CODEX_EMPTY_RESPONSE"],
      ["CODEX_CHAT_BOUNDARY_VIOLATION", "RELAY_CODEX_TOOL_BLOCKED"],
      ["CODEX_START_FAILED", "RELAY_CODEX_START_FAILED"],
      ["CODEX_RATE_LIMIT", "RELAY_CODEX_RATE_LIMIT"],
      ["CODEX_QUOTA", "RELAY_CODEX_QUOTA"],
      ["CODEX_NETWORK", "RELAY_CODEX_NETWORK"],
      ["CODEX_ACCESS_DENIED", "RELAY_CODEX_ACCESS_DENIED"],
      ["CODEX_SERVER_ERROR", "RELAY_CODEX_SERVER_ERROR"],
      ["CODEX_INVALID_REQUEST", "RELAY_CODEX_INVALID_REQUEST"],
    ]);
    const known = failures.get(raw);
    if (known) return known;
    if (/^CODEX_EXITED_(?:[0-9]+|UNKNOWN)$/.test(raw)) return "RELAY_CODEX_EXITED";
  }
  const exact = new Set([
    "RELAY_OFF",
    "RELAY_RESEARCH_LIMIT_EXCEEDED",
    "invalid_research_input",
    "duplicate_file_id",
    "RELAY_INLINE_FILE_INVALID",
    "RELAY_FILE_TYPE_UNSUPPORTED",
    "RELAY_FILE_HASH_MISMATCH",
    "RELAY_TOO_MANY_FILES",
    "RELAY_FILE_TOO_LARGE",
    "RELAY_TOTAL_TOO_LARGE",
    "RELAY_NO_FILE",
    "RELAY_IMAGE_REQUIRED",
    "RELAY_PDF_REQUIRED",
    "RELAY_PDF_TOO_MANY_PAGES",
    "RELAY_PDF_UNREADABLE",
    "RELAY_QUERY_REQUIRED",
    "RELAY_PROMPT_REQUIRED",
    "RELAY_STRUCTURED_OUTPUT_INVALID",
    "RELAY_RATE_LIMITED",
    "RELAY_MODEL_CATALOGUE_UNAVAILABLE",
    "RELAY_MODEL_REQUIRED",
    "RELAY_TIMEOUT",
    "CLAUDE_SDK_NOT_INSTALLED",
  ]);
  if (raw === "CODEX_TASK_TIMED_OUT" || raw === "CODEX_RPC_TIMED_OUT") {
    return "RELAY_TIMEOUT";
  }
  if (exact.has(raw)) return raw;
  const safePrefixes = [
    "RELAY_PROVIDER_",
    "RELAY_REQUIREMENT_",
    "RELAY_CONNECTION_",
    "RELAY_ROUTING_",
    "RELAY_SELECTION_",
    "RELAY_MODEL_TEST_REQUIRED",
    "RELAY_VERIFIABLE_",
    "RELAY_CAPABILITY_OFF:",
    "RELAY_CAPABILITY_UNSUPPORTED:",
    "RELAY_EFFORT_INVALID:",
    "RELAY_MODEL_INVALID:",
    "RELAY_MODEL_NOT_AVAILABLE:",
    "RELAY_MODEL_NOT_HONOURED:",
    "RELAY_PROFILE_NOT_CONNECTED:",
    "RELAY_NOT_SIGNED_IN:",
    "RELAY_HOST_NOT_ALLOWED:",
    "RELAY_FETCH_FAILED:",
  ];
  if (safePrefixes.some((prefix) => raw.startsWith(prefix))) {
    return raw.slice(0, 240);
  }
  return `RELAY_ENGINE_FAILED:${engine}`;
}
