// Client for the operator-hosted core-cloud publish service. When
// config.publishServiceUrl is set, publishing goes through here: the Owner's
// stored session token authenticates, the service holds the bot token and
// commits on their behalf. The token lives in publish_service_session (local,
// owner-scoped) and only ever leaves as a Bearer header to the service.
import type { DatabaseHandle } from "../../db/database.js";

import type { CommitFile } from "./publish.js";

export interface ServiceIdentity {
  displayName: string;
  banned: boolean;
}

export interface ServicePublishInput {
  kind: "method" | "routine";
  itemId: string;
  version: string;
  contentHash: string;
  files: CommitFile[];
  // G2/G2a acceptance carried by every publish (copy pack clause 2.3; the
  // service enforces it and records the rows server-side after success).
  acceptance: {
    copyVersion: string;
    language: string;
    agreementVersion?: string;
    warrantyConfirmed: true;
  };
}

// --- session token storage (one row per owner) ---

export function getServiceSession(
  database: DatabaseHandle,
  ownerId: string,
): { token: string; displayName: string } | null {
  const row = database.sqlite
    .prepare(
      "SELECT token, display_name FROM publish_service_session WHERE owner_id = ?",
    )
    .get(ownerId) as { token: string; display_name: string } | undefined;
  return row ? { token: row.token, displayName: row.display_name } : null;
}

export function saveServiceSession(
  database: DatabaseHandle,
  ownerId: string,
  token: string,
  displayName: string,
): void {
  database.sqlite
    .prepare(
      `INSERT INTO publish_service_session (owner_id, token, display_name)
       VALUES (?, ?, ?)
       ON CONFLICT(owner_id) DO UPDATE SET
         token = excluded.token,
         display_name = excluded.display_name,
         created_at = CURRENT_TIMESTAMP`,
    )
    .run(ownerId, token, displayName);
}

export function clearServiceSession(
  database: DatabaseHandle,
  ownerId: string,
): void {
  database.sqlite
    .prepare("DELETE FROM publish_service_session WHERE owner_id = ?")
    .run(ownerId);
}

// --- service calls ---

// GET /me — confirm the token is still valid and read the current display name.
// Null = not authenticated / service unreachable.
export async function fetchServiceIdentity(
  serviceUrl: string,
  token: string,
  fetchImpl: typeof fetch = fetch,
): Promise<ServiceIdentity | null> {
  try {
    const res = await fetchImpl(`${serviceUrl}/me`, {
      headers: { authorization: `Bearer ${token}` },
    });
    if (!res.ok) return null;
    const data = (await res.json()) as {
      displayName?: unknown;
      banned?: unknown;
    };
    if (typeof data.displayName !== "string") return null;
    return { displayName: data.displayName, banned: Boolean(data.banned) };
  } catch {
    return null;
  }
}

// GET/POST /admin/publishing — the operator's emergency stop. Paused means the
// service refuses every publish, the operator's own included. It lives on the
// service, not in a deploy, so stopping abuse is a switch rather than a release.
export async function fetchPublishingPause(
  serviceUrl: string,
  token: string,
  fetchImpl: typeof fetch = fetch,
): Promise<{ paused: boolean; envOverride: boolean } | null> {
  try {
    const res = await fetchImpl(`${serviceUrl}/admin/publishing`, {
      headers: { authorization: `Bearer ${token}` },
    });
    if (!res.ok) return null;
    const data = (await res.json()) as {
      paused?: unknown;
      envOverride?: unknown;
    };
    return {
      paused: Boolean(data.paused),
      envOverride: Boolean(data.envOverride),
    };
  } catch {
    return null;
  }
}

export async function setPublishingPause(
  serviceUrl: string,
  token: string,
  paused: boolean,
  fetchImpl: typeof fetch = fetch,
): Promise<boolean> {
  const res = await fetchImpl(`${serviceUrl}/admin/publishing`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${token}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({ paused }),
  });
  if (!res.ok) throw new Error("PUBLISH_PAUSE_FAILED");
  return paused;
}

export async function fetchAiReportInbox(
  serviceUrl: string,
  token: string,
  before: string | undefined,
  fetchImpl: typeof fetch = fetch,
): Promise<unknown | null> {
  try {
    const url = new URL(`${serviceUrl}/admin/ai-reports`);
    if (before) url.searchParams.set("before", before);
    const response = await fetchImpl(url, {
      headers: { authorization: `Bearer ${token}` },
      redirect: "error",
      signal: AbortSignal.timeout(8000),
    });
    return response.ok ? await response.json() : null;
  } catch {
    return null;
  }
}

// POST /publish — hand the collected declarative files to the service, which
// stamps the byline, commits with the bot token, and returns the commit sha.
export async function publishViaService(
  serviceUrl: string,
  token: string,
  input: ServicePublishInput,
  fetchImpl: typeof fetch = fetch,
): Promise<{ commitSha: string; url: string }> {
  const res = await fetchImpl(`${serviceUrl}/publish`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${token}`,
      "content-type": "application/json",
    },
    body: JSON.stringify(input),
  });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`SERVICE_PUBLISH_${res.status}:${text.slice(0, 200)}`);
  }
  const data = (await res.json()) as { commitSha?: unknown; url?: unknown };
  if (typeof data.commitSha !== "string") {
    throw new Error("SERVICE_PUBLISH_NO_SHA");
  }
  return {
    commitSha: data.commitSha,
    url: typeof data.url === "string" ? data.url : "",
  };
}

// POST /flywheel/receiving — the publisher's switch (K9). Separate from the
// publish call on purpose: publishing something is not agreeing to hear from
// everyone who installs it, so it is a second answer, given once at publish and
// changeable afterwards. A failure here never fails the publish — the item is
// already live and the switch defaults to off, which is the safe direction.
export async function setServiceReceiving(
  serviceUrl: string,
  token: string,
  input: { kind: "method" | "routine"; itemId: string; receive: boolean },
  fetchImpl: typeof fetch = fetch,
): Promise<boolean> {
  try {
    const res = await fetchImpl(`${serviceUrl}/flywheel/receiving`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${token}`,
        "content-type": "application/json",
      },
      body: JSON.stringify(input),
    });
    return res.ok;
  } catch {
    return false;
  }
}

// GET /acceptance — the account's recorded publish-flow acceptances (latest per
// key). Null = the route does not exist (an older deployed service) — callers
// skip the ensure step, matching that build's non-enforcement. Any OTHER
// failure (network, 5xx, malformed body) returns "unavailable" so callers block
// with a retryable error instead of silently skipping the consent check.
export async function fetchServiceAcceptances(
  serviceUrl: string,
  token: string,
  fetchImpl: typeof fetch = fetch,
): Promise<Array<{ keyName: string; copyVersion: string }> | null | "unavailable"> {
  try {
    const res = await fetchImpl(`${serviceUrl}/acceptance`, {
      headers: { authorization: `Bearer ${token}` },
    });
    if (res.status === 404) return null;
    if (!res.ok) return "unavailable";
    const data = (await res.json()) as { records?: unknown };
    if (!Array.isArray(data.records)) return "unavailable";
    return (data.records as Array<{ keyName?: unknown; copyVersion?: unknown }>)
      .filter(
        (row) =>
          typeof row.keyName === "string" && typeof row.copyVersion === "string",
      )
      .map((row) => ({
        keyName: row.keyName as string,
        copyVersion: row.copyVersion as string,
      }));
  } catch {
    return "unavailable";
  }
}

// POST /acceptance — record one publish-flow acceptance (e.g. the G3a overseas
// consent) against the signed-in account.
export async function recordServiceAcceptance(
  serviceUrl: string,
  token: string,
  input: {
    keyName: string;
    copyVersion: string;
    language: string;
    agreementVersion?: string;
    contributionId?: string;
  },
  fetchImpl: typeof fetch = fetch,
): Promise<boolean> {
  try {
    const res = await fetchImpl(`${serviceUrl}/acceptance`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${token}`,
        "content-type": "application/json",
      },
      body: JSON.stringify(input),
    });
    return res.ok;
  } catch {
    return false;
  }
}

// PATCH /me — change the public display name (the community byline). Returns the
// saved name.
export async function updateServiceDisplayName(
  serviceUrl: string,
  token: string,
  displayName: string,
  fetchImpl: typeof fetch = fetch,
): Promise<string> {
  const res = await fetchImpl(`${serviceUrl}/me`, {
    method: "PATCH",
    headers: {
      authorization: `Bearer ${token}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({ displayName }),
  });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`SERVICE_DISPLAY_NAME_${res.status}:${text.slice(0, 120)}`);
  }
  const data = (await res.json()) as { displayName?: unknown };
  return typeof data.displayName === "string" ? data.displayName : displayName;
}

export async function startAppleCommunityLogin(serviceUrl: string, redirect: string) {
  const url = new URL(serviceUrl + "/auth/apple/start");
  url.searchParams.set("redirect_uri", redirect);
  url.searchParams.set("flow", "native");
  const response = await fetch(url, { redirect: "error", signal: AbortSignal.timeout(12000) });
  if (!response.ok) throw Error("Apple community login is unavailable.");
  const { state } = (await response.json()) as { state?: unknown };
  if (typeof state !== "string" || !/^[a-f0-9]{64}$/.test(state)) throw Error("Invalid Apple login state.");
  return state;
}

export async function completeAppleCommunityLogin(
  serviceUrl: string,
  code: string,
  state: string,
  localState: string,
  callback: string,
) {
  const response = await fetch(serviceUrl + "/auth/apple/callback", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ code, state }),
    redirect: "error",
    signal: AbortSignal.timeout(25000),
  });
  if (!response.ok) throw Error("Apple community login could not be verified.");
  const { returnUrl } = (await response.json()) as { returnUrl?: unknown };
  if (typeof returnUrl !== "string") throw Error("Invalid Apple login result.");
  const url = new URL(returnUrl);
  const token = url.searchParams.get("token");
  if (url.origin + url.pathname !== callback || url.searchParams.get("state") !== localState ||
      url.username || url.password || !token || !/^[a-f0-9]{64}$/.test(token)) {
    throw Error("Invalid Apple login result.");
  }
  return token;
}

export async function deleteCommunityAccount(serviceUrl: string, token: string) {
  const response = await fetch(serviceUrl + "/me/delete", {
    method: "POST",
    headers: { "content-type": "application/json", authorization: "Bearer " + token },
    body: JSON.stringify({ confirm: "delete" }),
    redirect: "error",
    signal: AbortSignal.timeout(120000),
  });
  if (response.status === 409) throw Error("The community account is busy. Try again.");
  if (!response.ok) throw Error("Could not finish community account deletion. Try again.");
  const result = (await response.json()) as { deleted?: unknown };
  if (result.deleted !== true) throw Error("Could not verify community account deletion.");
}
