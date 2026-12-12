import { randomUUID } from "node:crypto";
import type { DatabaseHandle } from "../../db/database.js";
import { redactDiagnosticText } from "../../runtime/owner-safe-errors.js";

type Action = { id: string; label: string; kind: "read" | "write" };
type Registration = {
  profileId: string;
  name: string;
  revision: string;
  actions: Action[];
  expiresAt: number;
};
type Entry = {
  id: string;
  profileId: string;
  name: string;
  actionId: string;
  label: string;
  kind: Action["kind"];
  input: string;
  status:
    | "pending"
    | "claimed"
    | "completed"
    | "failed"
    | "cancelled"
    | "expired"
    | "unknown";
  expiresAt: number;
  result?: string;
};

const lifetime = 10 * 60_000;
const approvalLifetime = 2 * 60_000;
const uuid =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const actionId = /^[a-z][a-z0-9_.-]{0,47}$/;

function invalid(): never {
  throw Error("ACTION_INVALID");
}
function conflict(): never {
  throw Error("ACTION_CONFLICT");
}
function fields(value: unknown, keys: string[]): Record<string, unknown> {
  if (
    !value ||
    typeof value !== "object" ||
    Array.isArray(value) ||
    Object.keys(value).length !== keys.length ||
    keys.some((key) => !Object.hasOwn(value, key))
  )
    invalid();
  return value as Record<string, unknown>;
}
function plain(value: unknown, max: number, empty = false): string {
  if (
    typeof value !== "string" ||
    value.length > max ||
    (!empty && !value.trim())
  )
    invalid();
  const normalized = value.normalize("NFKC");
  if (
    /[<>\p{Cf}]|[^\S\n ]/u.test(normalized) ||
    [...normalized].some((c) => c !== "\n" && /\p{Cc}/u.test(c)) ||
    /(?:[a-z][a-z0-9+.-]*:\/{1,2}|\/\/|\\|\b(?:https?|javascript|file|data|mailto|tel|blob):|\bwww\.|%[a-f0-9]{2})/iu.test(
      normalized,
    ) ||
    /(?:vaenyx_app_|\b(?:bearer|basic)\s+\S+|-----BEGIN |\b(?:api[-_ ]?key|authorization|password|token|secret|cookie)\s*[:=]|\b(?:gh[pousr]_|github_pat_|xox[baprs]-|AIza|AKIA|eyJ)[\w.-]{8,}|[A-Za-z0-9_-]{40,})/iu.test(
      normalized,
    ) ||
    redactDiagnosticText(normalized) !== normalized
  )
    invalid();
  return value;
}
function definitions(value: unknown): Action[] {
  if (!Array.isArray(value) || value.length > 8) invalid();
  const ids = new Set<string>();
  const result: Action[] = [];
  for (const item of value) {
    const { id, label, kind } = fields(item, ["id", "label", "kind"]);
    if (
      typeof id !== "string" ||
      !actionId.test(id) ||
      ids.has(id) ||
      id === "constructor" ||
      id === "prototype" ||
      (kind !== "read" && kind !== "write")
    )
      invalid();
    const title = plain(label, 80);
    if (title.includes("\n") || title.trim() !== title) invalid();
    ids.add(id);
    result.push({ id, label: title, kind });
  }
  return result;
}

// Owner authorization and authenticated, private Relay routing happen before
// entry. This broker never connects to an arbitrary destination, consults
// memory, loads credentials, runs a model or attempts delivery twice.
export function createAppActions(database: DatabaseHandle, now = Date.now) {
  const registrations = new Map<
    string,
    {
      hash: string;
      app: Registration;
      timer: ReturnType<typeof setTimeout>;
    }
  >();
  const requests = new Map<string, Entry>();
  function invalidate(profileId: string) {
    clearTimeout(registrations.get(profileId)?.timer);
    registrations.delete(profileId);
    for (const [id, row] of requests)
      if (row.profileId === profileId) requests.delete(id);
  }
  function profile(profileId: string) {
    const row = database.sqlite
      .prepare(
        "SELECT token_hash AS hash, name FROM app_profiles WHERE id=? AND enabled=1 AND kind='relay'",
      )
      .get(profileId) as { hash: string; name: string } | undefined;
    const active = registrations.get(profileId);
    if (
      active &&
      (!row?.hash ||
        row.hash !== active.hash ||
        row.name !== active.app.name ||
        active.app.expiresAt <= now())
    )
      invalidate(profileId);
    return row;
  }
  function prune() {
    for (const profileId of registrations.keys()) profile(profileId);
    for (const row of requests.values())
      if (row.expiresAt <= now()) {
        if (row.status === "pending") row.status = "expired";
        if (row.status === "claimed") row.status = "unknown";
      }
  }
  function current(profileId: string, revision: unknown) {
    const app = registrations.get(profileId)?.app;
    if (!app) throw Error("ACTION_FORBIDDEN");
    if (revision !== app.revision) conflict();
    return app;
  }
  function find(id: unknown, profileId?: string) {
    if (typeof id !== "string" || !uuid.test(id)) invalid();
    const row = requests.get(id);
    if (!row || (profileId !== undefined && profileId !== row.profileId)) {
      throw Error("ACTION_NOT_FOUND");
    }
    return row;
  }
  return {
    invalidate,
    close() {
      for (const profileId of registrations.keys()) invalidate(profileId);
    },
    list() {
      prune();
      return {
        apps: Array.from(registrations.values(), ({ app }) =>
          structuredClone(app),
        ),
        requests: Array.from(requests.values(), (row) => ({
          ...row,
        })).reverse(),
      };
    },
    register(profileId: string, body: unknown) {
      prune();
      const owner = profile(profileId);
      if (!owner?.hash) throw Error("ACTION_FORBIDDEN");
      const actions = definitions(fields(body, ["actions"]).actions);
      const active = registrations.get(profileId)?.app;
      // Same registration is idempotent. A hard lease bounds retention of
      // both approved data and consumed request IDs, including under polling.
      if (
        active &&
        JSON.stringify(actions) === JSON.stringify(active.actions)
      ) {
        return { revision: active.revision, expiresAt: active.expiresAt };
      }
      if (!active && registrations.size >= 32 && actions.length)
        throw Error("ACTION_LIMIT");
      invalidate(profileId);
      const revision = randomUUID();
      const expiresAt = actions.length ? now() + lifetime : now();
      if (actions.length) {
        const app: Registration = {
          profileId,
          name: owner.name,
          revision,
          actions,
          expiresAt,
        };
        // Release text even when nobody polls again. Never touch a closed DB
        // or let an old lease remove a later registration.
        const timer = setTimeout(() => {
          if (registrations.get(profileId)?.app === app) invalidate(profileId);
        }, lifetime);
        timer.unref();
        registrations.set(profileId, { hash: owner.hash, app, timer });
      }
      return { revision, expiresAt };
    },
    approve(body: unknown) {
      prune();
      const {
        profileId,
        revision,
        actionId,
        kind,
        input,
        requestId,
        approved,
      } = fields(body, [
        "profileId",
        "revision",
        "actionId",
        "kind",
        "input",
        "requestId",
        "approved",
      ]);
      if (
        typeof profileId !== "string" ||
        typeof requestId !== "string" ||
        !uuid.test(requestId) ||
        approved !== true
      )
        invalid();
      const app = current(profileId, revision);
      const action = app.actions.find((a) => a.id === actionId);
      if (!action || kind !== action.kind) conflict();
      const payload = plain(input, 500, true);
      const existing = requests.get(requestId);
      if (existing) {
        if (
          existing.profileId !== profileId ||
          existing.actionId !== action.id ||
          existing.kind !== kind ||
          existing.input !== payload
        )
          conflict();
        return { ...existing };
      }
      if (
        requests.size >= 128 ||
        [...requests.values()].filter((r) => r.profileId === profileId)
          .length >= 32
      )
        throw Error("ACTION_LIMIT");
      const row: Entry = {
        id: requestId,
        profileId,
        name: app.name,
        actionId: action.id,
        label: action.label,
        kind: action.kind,
        input: payload,
        status: "pending",
        expiresAt: Math.min(app.expiresAt, now() + approvalLifetime),
      };
      requests.set(row.id, row);
      return { ...row };
    },
    cancel(body: unknown) {
      prune();
      const row = find(fields(body, ["id"]).id);
      if (row.status !== "pending" && row.status !== "cancelled") conflict();
      row.status = "cancelled";
      return { ...row };
    },
    claim(profileId: string, body: unknown) {
      prune();
      current(profileId, fields(body, ["revision"]).revision);
      // Synchronous transition before handing out a payload. A lost network
      // reply must become unknown, never another delivery of a possible write.
      for (const row of requests.values()) {
        if (row.profileId !== profileId || row.status !== "pending") continue;
        row.status = "claimed";
        const { id, actionId, kind, input, expiresAt } = row;
        return { request: { id, actionId, kind, input, expiresAt } };
      }
      return { request: null };
    },
    complete(profileId: string, body: unknown) {
      prune();
      const { id, revision, ok, result } = fields(body, [
        "id",
        "revision",
        "ok",
        "result",
      ]);
      current(profileId, revision);
      const row = find(id, profileId);
      if (typeof ok !== "boolean") invalid();
      const text = plain(result, 4000);
      const status = ok ? "completed" : "failed";
      if (
        row.status !== "claimed" &&
        !(row.status === status && row.result === text)
      )
        conflict();
      row.status = status;
      row.result = text;
      return { accepted: true };
    },
  };
}
