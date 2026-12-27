// Owner-facing model-provider management: list the known backends with their
// live connection/health, and connect/disconnect the API-key + local ones by
// writing the local model-providers.json secrets file and re-registering. Codex
// is always present (its own CLI login) and cannot be connected/removed here.
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

import type { ModelProviderInfo } from "@vaenyx/contracts";

import {
  readProviderConnections,
} from "./connections.js";
import { writeEngineChoice } from "./engine-slots.js";
import { getModelRegistry, initModelRegistry } from "./registry.js";

interface KnownProvider {
  id: string;
  name: string;
  kind: "cli-login" | "api-key" | "openai-compatible" | "anthropic";
  needsKey: boolean;
  needsBaseUrl: boolean;
  /** A backend that does ONE job and cannot hold a conversation (a dedicated
   *  OCR service). Everything else here can chat, so the flag marks the
   *  exception rather than making every entry declare the obvious. Such a
   *  backend never registers as a chat provider, so "connected" is decided by
   *  whether its key is there rather than by the chat registry. */
  nonChat?: boolean;
}

export const KNOWN_PROVIDERS: KnownProvider[] = [
  {
    id: "codex",
    name: "Codex CLI (ChatGPT)",
    kind: "cli-login",
    needsKey: false,
    needsBaseUrl: false,
  },
  {
    id: "openai",
    name: "OpenAI",
    kind: "api-key",
    needsKey: true,
    needsBaseUrl: false,
  },
  {
    id: "anthropic",
    name: "Claude (API Key)",
    kind: "anthropic",
    needsKey: true,
    needsBaseUrl: false,
  },
  // The subscription mirror of Codex (2026-07-29): the Owner's own Claude
  // plan via the Agent SDK. The "key" is a `claude setup-token` value, not an
  // API key — the connect card labels it accordingly. Wording rule: never
  // state plan quota numbers anywhere; only "uses your own Claude plan,
  // subject to that plan's limits" (quota policy changed three times in four
  // months — a written number becomes a false claim on the next change).
  {
    id: "claude-sub",
    name: "Claude (Subscription)",
    kind: "api-key",
    needsKey: true,
    needsBaseUrl: false,
  },
  {
    id: "gemini",
    name: "Gemini",
    kind: "api-key",
    needsKey: true,
    needsBaseUrl: false,
  },
  {
    id: "grok",
    name: "Grok",
    kind: "api-key",
    needsKey: true,
    needsBaseUrl: false,
  },
  // Free-tier presets (2026-07-22): generous free quotas, no credit card.
  // Same OpenAI-compatible pathway; ids must match OPENAI_COMPATIBLE_PRESETS.
  {
    id: "groq",
    name: "Groq",
    kind: "api-key",
    needsKey: true,
    needsBaseUrl: false,
  },
  {
    id: "cerebras",
    name: "Cerebras",
    kind: "api-key",
    needsKey: true,
    needsBaseUrl: false,
  },
  {
    id: "openrouter",
    name: "OpenRouter",
    kind: "api-key",
    needsKey: true,
    needsBaseUrl: false,
  },
  {
    id: "zhipu",
    name: "Zhipu BigModel",
    kind: "api-key",
    needsKey: true,
    needsBaseUrl: false,
  },
  {
    id: "mistral",
    name: "Mistral",
    kind: "api-key",
    needsKey: true,
    needsBaseUrl: false,
  },
  // Workers AI: key-based cloud, but its endpoint embeds the account id.
  {
    id: "workersai",
    name: "Workers AI (Cloudflare)",
    kind: "api-key",
    needsKey: true,
    needsBaseUrl: true,
  },
  {
    id: "local",
    name: "Local model",
    kind: "openai-compatible",
    needsKey: false,
    needsBaseUrl: true,
  },
];

/** The Owner's word for a backend ("Claude (Subscription)"), never its id. A
 *  test result that names `claude-sub` sends them looking for something that is
 *  written nowhere on the screen. */
export function providerDisplayName(id: string): string {
  if (id === "sd-local") return "Stable Diffusion 1.5 (Local)";
  if (id === "qwen-local") return "Qwen3-VL (Local)";
  if (id === "windows-ocr") return "Windows OCR";
  return KNOWN_PROVIDERS.find((known) => known.id === id)?.name ?? id;
}

export function listModelProviders(
  secretsDirectory: string,
): ModelProviderInfo[] {
  const registry = getModelRegistry();
  const defaultId = registry.default().id;
  const connections = readProviderConnections(secretsDirectory);
  return KNOWN_PROVIDERS.map((known) => {
    const provider = registry.get(known.id);
    const health = provider?.healthCheck();
    // A one-job backend never joins the chat registry, so its key IS its
    // connection — asking the registry would report it missing forever.
    const keyed = Boolean(connections[known.id]?.apiKey?.trim());
    const connected = known.nonChat ? keyed : Boolean(provider);
    return {
      id: known.id,
      name: known.name,
      kind: known.kind,
      needsKey: known.needsKey,
      needsBaseUrl: known.needsBaseUrl,
      connected,
      healthy: known.nonChat ? keyed : (health?.ok ?? false),
      detail: known.id === "workersai" && connections.workersai?.accountId ? "Cloudflare ••••" + connections.workersai.accountId.slice(-8) : known.nonChat
        ? keyed
          ? "Key saved."
          : "Not connected."
        : (health?.detail ?? "Not connected."),
      isDefault: known.id === defaultId,
      capabilities: providerCapabilities(known.id),
      ...(connections[known.id]?.model
        ? { model: connections[known.id]?.model }
        : {}),
    };
  });
}

// Only offer providers with implemented adapters. Changing credentials never
// chooses a new provider for an existing or empty job.
// The truth, checked against the code and held there by a test
// (models.test.ts, "the capability lists match what the engines implement"):
//   * hearing  — STT_ENGINES in core/voice.ts
//   * speaking — TTS_PROVIDER_ENGINES in core/voice.ts (Gemini, Workers AI;
//                plus "browser"
//                and "local", which are engines rather than connections)
//   * vision   — VISION_CANDIDATES in core/vision.ts
// Exported for the test that holds them against the engine tables.
export const CAPABILITY_LISTS_FOR_TESTS = {
  get hearing() {
    return STT_CAPABLE_PROVIDERS;
  },
  get speaking() {
    return TTS_CAPABLE_PROVIDERS;
  },
  get vision() {
    return VISION_CAPABLE_PROVIDERS;
  },
};

// Cloudflare added 2026-08-16 after being asked with a real token: it hears on
// its own native route (see STT_ENGINES). It is here so Hearing has a free
// stand-in — the only one there is.
const STT_CAPABLE_PROVIDERS = ["groq", "openai", "workersai"];
const TTS_CAPABLE_PROVIDERS = ["gemini", "workersai"];
const VISION_CAPABLE_PROVIDERS = [
  "gemini",
  "zhipu",
  "openai",
  "mistral",
  "groq",
  "claude-sub",
];
// OCR's list is short and stays short on purpose: only engines built to READ
// pictures of words belong here (see core/ocr.ts). One entry is not an
// oversight — a chat model may never be on it, and the only free dedicated
// reader tried so far (OCR.space) was removed on 2026-08-18 for answering
// HTTP 502/503 to nearly everything.
const OCR_CAPABLE_PROVIDERS = ["mistral"];
const IMAGE_CAPABLE_PROVIDERS = ["workersai", "gemini", "zhipu", "openai"];

/** What each backend can be used FOR, so the engine pickers can offer the
 *  Owner what they have actually signed in to instead of a fixed menu where
 *  most entries answer "connect this somewhere else first" (Oskar, 2026-07-27).
 *  Signing in adds a backend; it never replaces one, and every slot chooses
 *  from the same accumulated set. */
export function providerCapabilities(id: string): string[] {
  const capabilities: string[] = [];
  // Anything registered as a chat backend can be the main agent — everything
  // except the one-job backends, which would otherwise offer themselves as a
  // model to talk to and fail at the first message.
  if (!KNOWN_PROVIDERS.find((known) => known.id === id)?.nonChat) {
    capabilities.push("chat");
  }
  if (OCR_CAPABLE_PROVIDERS.includes(id)) capabilities.push("ocr");
  if (STT_CAPABLE_PROVIDERS.includes(id)) capabilities.push("voice-in");
  if (TTS_CAPABLE_PROVIDERS.includes(id)) capabilities.push("voice-out");
  if (VISION_CAPABLE_PROVIDERS.includes(id)) capabilities.push("vision");
  if (IMAGE_CAPABLE_PROVIDERS.includes(id)) capabilities.push("image");
  return capabilities;
}

// One-time migration, run at startup: keys that older builds stored
// INSIDE the engine entries (voice.apiKey was a Groq key, voiceOutput.apiKey
// a Gemini key) move to their real provider entries.
export function normalizeEngineConnections(config: {
  secretsDirectory: string;
}): void {
  const connections = readProviderConnections(config.secretsDirectory);
  let changed = false;
  if (connections.voice?.apiKey) {
    if (!connections.groq?.apiKey) {
      connections.groq = {
        ...connections.groq,
        apiKey: connections.voice.apiKey,
      };
    }
    connections.voice = { provider: "groq" };
    changed = true;
  }
  if (connections.voiceOutput?.apiKey) {
    if (!connections.gemini?.apiKey) {
      connections.gemini = {
        ...connections.gemini,
        apiKey: connections.voiceOutput.apiKey,
      };
    }
    connections.voiceOutput = {
      engine: connections.voiceOutput.engine ?? "gemini",
      ...(connections.voiceOutput.voice
        ? { voice: connections.voiceOutput.voice }
        : {}),
    };
    changed = true;
  }
  if (changed) writeConnections(config.secretsDirectory, connections);
}

export function writeConnections(
  secretsDirectory: string,
  connections: Record<string, unknown>,
): void {
  mkdirSync(secretsDirectory, { recursive: true });
  writeFileSync(
    resolve(secretsDirectory, "model-providers.json"),
    `${JSON.stringify(connections, null, 2)}\n`,
  );
}

export function connectModelProvider(
  config: { secretsDirectory: string },
  id: string,
  input: { apiKey?: string; baseUrl?: string; model?: string },
): void {
  const known = KNOWN_PROVIDERS.find((provider) => provider.id === id);
  if (!known || known.kind === "cli-login") {
    throw new Error("MODEL_PROVIDER_NOT_CONNECTABLE");
  }
  const connections = readProviderConnections(config.secretsDirectory);
  // 🔴 AN EMPTY FIELD MEANS "LEAVE IT", NEVER "DELETE IT". The connect form
  // cannot show a stored key — so every time it is reopened to change
  // something ELSE, the key box arrives blank, and writing that blank through
  // deleted the key. Oskar chose a model for Gemini, pressed Update, and
  // Gemini vanished from the Models list with its key gone (2026-08-07).
  // Removing a key has exactly one door, and it is called Disconnect.
  const keep = connections[id];
  const nextKey = input.apiKey?.trim() ? input.apiKey : keep?.apiKey;
  const nextBaseUrl = input.baseUrl?.trim() ? input.baseUrl : keep?.baseUrl;
  connections[id] = {
    ...keep,
    ...(nextKey !== undefined ? { apiKey: nextKey } : {}),
    ...(nextBaseUrl !== undefined ? { baseUrl: nextBaseUrl } : {}),
    // The model is different: an empty model is a real choice — "use the
    // backend's default" — and the form offers it as the first option.
    ...(input.model !== undefined ? { model: input.model } : {}),
    ...(input.model !== undefined && input.model !== keep?.model ? { effort: undefined } : {}),
  };
  // Older installations with a key and no OCR slot already used Mistral.
  // Keep that legacy choice without opting new accounts in.
  if (id === "mistral" && !keep?.apiKey && nextKey && !connections.ocr) connections.ocr = {provider:"none"};
  writeConnections(config.secretsDirectory, connections);
  // Re-register so the new/updated connection takes effect immediately.
  initModelRegistry(config);
}

export function disconnectModelProvider(
  config: { secretsDirectory: string },
  id: string,
): void {
  const connections = readProviderConnections(config.secretsDirectory);
  if (!(id in connections)) return;
  delete connections[id];
  writeConnections(config.secretsDirectory, connections);
  initModelRegistry(config);
}

// Pick which registered backend a chat uses. The id must be currently
// registered (Codex, or a connected provider); stored in model-default.json.
export function setDefaultModelProvider(
  config: { secretsDirectory: string },
  id: string,
): void {
  if (!getModelRegistry().get(id)) {
    throw new Error("MODEL_PROVIDER_NOT_AVAILABLE");
  }
  mkdirSync(config.secretsDirectory, { recursive: true });
  writeFileSync(
    resolve(config.secretsDirectory, "model-default.json"),
    `${JSON.stringify({ id }, null, 2)}\n`,
  );
  const connections = readProviderConnections(config.secretsDirectory);
  if (connections.assignmentVersion?.provider === "1") {
    const choice = { provider: id, model: connections[id]?.model, effort: connections[id]?.effort };
    writeEngineChoice(config.secretsDirectory, "text", "primary", choice);
  }
  initModelRegistry(config);
}
