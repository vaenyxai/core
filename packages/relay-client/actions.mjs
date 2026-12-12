import { problem } from "./protocol.mjs";

const uuid =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const actionId = /^[a-z][a-z0-9_.-]{0,47}$/;
function validText(text, max, empty = false) {
  if (typeof text !== "string" || text.length > max || (!empty && !text.trim()))
    return false;
  const value = text.normalize("NFKC");
  return (
    !/[<>\p{Cf}]|[^\S\n ]/u.test(value) &&
    ![...value].some((c) => c !== "\n" && /\p{Cc}/u.test(c)) &&
    !/(?:[a-z][a-z0-9+.-]*:\/{1,2}|\/\/|\\|\b(?:https?|javascript|file|data|mailto|tel|blob):|\bwww\.|%[a-f0-9]{2})/iu.test(
      value,
    ) &&
    !/(?:vaenyx_app_|\b(?:bearer|basic)\s+\S+|-----BEGIN |\b(?:api[-_ ]?key|authorization|password|token|secret|cookie)\s*[:=]|\b(?:gh[pousr]_|github_pat_|xox[baprs]-|AIza|AKIA|eyJ|sk-|rk-|pk-)[\w.-]{8,}|[A-Za-z0-9_-]{40,})/iu.test(
      value,
    )
  );
}

// One instance per connected App. The App maps its own explicit action IDs
// to code and owns all domain checks. There is no automatic polling, script
// evaluation, callback URL, retry or credential transfer in either direction.
export function createActionClient(relayClient, now = Date.now) {
  let registration;
  let busy = false;
  const post = (name, body) =>
    relayClient.request("/v1/relay/actions/" + name, {
      operation: "actions",
      write: true,
      body,
      run: true,
      timeoutMs: 6000,
      limit: 12000,
    });
  async function exclusive(work) {
    if (busy) throw problem("action_busy");
    busy = true;
    try {
      return await work();
    } finally {
      busy = false;
    }
  }
  function live() {
    if (!registration || registration.expiresAt <= now())
      throw problem("action_registration_required");
    return registration;
  }
  return {
    register(actions) {
      return exclusive(async () => {
        if (!Array.isArray(actions) || actions.length > 8)
          throw problem("invalid_request");
        const definitions = new Map();
        for (const row of actions) {
          if (
            !row ||
            typeof row !== "object" ||
            Object.keys(row).length !== 3 ||
            typeof row.id !== "string" ||
            !actionId.test(row.id) ||
            row.id === "constructor" ||
            row.id === "prototype" ||
            definitions.has(row.id) ||
            !validText(row.label, 80) ||
            row.label.includes("\n") ||
            row.label.trim() !== row.label ||
            !["read", "write"].includes(row.kind)
          )
            throw problem("invalid_request");
          definitions.set(row.id, {
            id: row.id,
            label: row.label,
            kind: row.kind,
          });
        }
        const data = await post("register", {
          actions: [...definitions.values()],
        });
        if (
          typeof data?.revision !== "string" ||
          !uuid.test(data.revision) ||
          !Number.isSafeInteger(data.expiresAt) ||
          (actions.length && data.expiresAt <= now())
        ) {
          throw problem("invalid_response", { unknown: true });
        }
        const { revision, expiresAt } = data;
        const seen =
          registration?.revision === revision ? registration.seen : new Map();
        registration = definitions.size
          ? { definitions, revision, expiresAt, seen }
          : undefined;
        return { revision, expiresAt };
      });
    },
    claim() {
      return exclusive(async () => {
        const { revision, definitions, expiresAt, seen } = live();
        const data = await post("claim", { revision });
        const row = data?.request;
        if (row === null) return null;
        if (
          typeof row?.id !== "string" ||
          !uuid.test(row.id) ||
          seen.has(row.id) ||
          !definitions.has(row.actionId) ||
          definitions.get(row.actionId).kind !== row.kind ||
          !validText(row.input, 500, true) ||
          !Number.isSafeInteger(row.expiresAt) ||
          row.expiresAt <= now() ||
          row.expiresAt > expiresAt
        )
          throw problem("invalid_response", { unknown: true });
        const { id, actionId, kind, input } = row;
        seen.set(id, { expiresAt: row.expiresAt });
        return { id, actionId, kind, input, expiresAt: row.expiresAt };
      });
    },
    complete(id, ok, result) {
      return exclusive(async () => {
        const { revision, seen } = live();
        const claimed = seen.get(id);
        if (
          !claimed ||
          claimed.expiresAt <= now() ||
          typeof ok !== "boolean" ||
          !validText(result, 4000)
        )
          throw problem("invalid_request");
        const body = { id, revision, ok, result };
        if (
          claimed.body &&
          (claimed.body.ok !== ok || claimed.body.result !== result)
        )
          throw problem("action_conflict");
        // A caller can resubmit the same receipt after a lost response
        // without receiving a second instruction to execute the action.
        claimed.body = body;
        const data = await post("complete", body);
        if (data?.accepted !== true)
          throw problem("invalid_response", { unknown: true });
        return { accepted: true };
      });
    },
  };
}
