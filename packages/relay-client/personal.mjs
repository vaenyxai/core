import { createRelayConnection } from "./connect.mjs";
import { relayJSON } from "./client.mjs";
import { browserStore, createRelayVault } from "./vault.mjs";
import { exactOrigin, problem, digest, requestJSON } from "./protocol.mjs";
import { assignments, checkProof, keyFor } from "./assignments.mjs";
import { computerAddress } from "./computer-number.mjs";

const substrate = (engine) =>
  ["openai-cli", "claude-cli"].includes(engine) ||
  (typeof engine === "string" && /^api-[a-z0-9-]{1,35}$/.test(engine));

export function connectionAddress(value) {
  const input = String(value ?? "").trim();
  if (!/^[0-9 -]+$/.test(input)) return privateAddress(input);
  const address = computerAddress(input);
  if (!address) throw problem("invalid_computer_number");
  return privateAddress(address);
}

export function privateAddress(value) {
  const address = String(value ?? "")
    .trim()
    .replace(/\/$/, "");
  if (
    !/^https:\/\/[a-z0-9-]+\.[a-z0-9-]+\.ts\.net(?::8443|:10000)?$/.test(
      address,
    )
  )
    throw problem("private_address_required");
  return exactOrigin(address);
}

// A locator plus a short-lived pre-authorization, never a permanent app key.
export async function parsePairCode(raw, origin = globalThis.location?.origin) {
  const match = /^VX2\.([a-zA-Z0-9_-]{1,260})\.([0-9a-f]{16})\.([a-zA-Z0-9_-]{43})$/.exec(String(raw).trim());
  if (!match) throw problem("invalid_pair_code");
  const site = (await digest(exactOrigin(origin))).slice(0, 16);
  if (match[2] !== "0".repeat(16) && match[2] !== site)
    throw problem("wrong_pair_app");
  try {
    const address = globalThis.atob(match[1].replaceAll("-", "+").replaceAll("_", "/"));
    return { address: privateAddress(address), code: match[3] };
  } catch {
    throw problem("invalid_pair_code");
  }
}

// One handle per signed-in account. The app's trusted server computes scope and
// verifies the current session on every operation. Never take a user id from a URL.
export async function createPersonalRelay({
  authorize,
  clientName,
  returnPath,
  jobs = [],
  origin = globalThis.location?.origin,
  fetcher = globalThis.fetch,
  storeFor = (scope) =>
    browserStore({ name: "vaenyx-personal-v1", record: scope }),
}) {
  const { scope } = await authorize({ operation: "read", write: false });
  if (
    !/^[a-f0-9]{64}$/.test(scope) ||
    !clientName?.trim() ||
    clientName.length > 80 ||
    !/^\/[A-Za-z0-9][A-Za-z0-9_/-]*$/.test(returnPath)
  )
    throw problem("invalid_authority");
  const plan = assignments(jobs),
    vault = createRelayVault(storeFor(scope));
  const connection = createRelayConnection({
    personal: true,
    vault,
    clientName,
    returnPath,
    origin,
    fetcher,
    authorize: async (options) => {
      const c = await authorize(options);
      if (c.scope !== scope) throw problem("identity_changed");
      if (c.relay_origin) privateAddress(c.relay_origin);
      return c;
    },
  });
  async function check(previous, operation = "read") {
    const current = await connection.read({
      operation,
      write: operation !== "read",
    });
    if (
      previous &&
      (current.epoch !== previous.epoch ||
        current.context.session_binding !== previous.context.session_binding ||
        current.data.connection?.profile_id !==
          previous.data.connection?.profile_id ||
        current.revision !== previous.revision)
    )
      throw problem("connection_changed");
    return current;
  }
  async function pair(raw, active = () => true) {
    const { address, code } = await parsePairCode(raw, origin);
    const context = await connection.authority({ operation: "connect", write: true, address });
    if (context.relay_origin && context.relay_origin !== address) throw problem("connection_changed");
    const before = await vault.read();
    const current = async () => {
      const next = await connection.authority({ operation: "connect", write: true });
      if (!active() || context.session_binding !== next.session_binding ||
          (next.relay_origin && next.relay_origin !== address)) throw problem("identity_changed");
    };
    if (!active()) throw problem("identity_changed");
    const reply = await requestJSON(address + "/v1/relay/pair", {
      method: "POST", credentials: "omit", referrerPolicy: "no-referrer",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ version: 2, code, account_scope: scope }),
    }, { fetcher, timeoutMs: 20000, limit: 4096, secret: code });
    if (reply?.version !== 1 || reply.account_scope !== scope ||
        typeof reply.token !== "string" || !/^vaenyx_app_[a-zA-Z0-9_-]{43}$/.test(reply.token) ||
        typeof reply.profile_id !== "string" || !reply.profile_id || reply.profile_id.length > 128 ||
        typeof reply.profile_name !== "string" || !reply.profile_name || reply.profile_name.length > 160 ||
        !Number.isSafeInteger(reply.key_version) || reply.key_version < 1)
      throw problem("invalid_pair_response");
    await current();
    await vault.update(data => {
      data.attempts = { ...data.attempts, ...data.connection?.attempts };
      data.pending = null;
      data.connection = {
        token: reply.token, profile_id: reply.profile_id, profile_name: reply.profile_name,
        key_version: reply.key_version, account_scope: scope, relay_origin: address,
        saved_at: new Date().toISOString(), catalogue: null, tests: {}, attempts: data.attempts,
        selection: null, used: [], paired: true,
      };
    }, before.epoch, before.revision);
  }
  async function send(snapshot, path, body, operation = "read") {
    const saved = snapshot.data.connection;
    if (!saved) throw problem("unconfigured");
    await check(snapshot, operation);
    const run = body !== undefined;
    const result = await relayJSON({
      address: privateAddress(saved.relay_origin),
      accountScope: scope,
      token: saved.token,
      path,
      body,
      fetcher,
      run,
      timeoutMs: run ? 125000 : path.endsWith("routing") ? 12000 : 30000,
    });
    try {
      await check(snapshot);
    } catch {
      throw problem("connection_changed", { unknown: run });
    }
    return result;
  }
  // Pin both checks to the same authorized account, PC and vault revision.
  // Load the web preflight only for connection troubleshooting.
  async function accessProbe() {
    const snapshot = await check();
    if (!snapshot.data.connection) throw problem("unconfigured");
    const address = privateAddress(snapshot.data.connection.relay_origin);
    const { checkPrivateAccess } = await import("./private-access.mjs");
    return async () => {
      await check(snapshot);
      try {
        await checkPrivateAccess(address, { fetcher, timeoutMs: 4000 });
      } finally {
        await check(snapshot);
      }
    };
  }
  async function readRouting(snapshot) {
    const route = await send(snapshot, "/v1/relay/routing");
    if (
      !route.follows_main ||
      typeof route.revision !== "string" ||
      !route.revision ||
      (route.app_engine !== null && !["openai-cli", "claude-cli"].includes(route.app_engine)) ||
      (route.primary &&
        (!route.primary.model || route.primary.engine !== route.app_engine))
    )
      throw problem("RELAY_PROFILE_NOT_CONNECTED");
    return route;
  }
  async function status(job = "default") {
    const snapshot = await check(),
      saved = snapshot.data.connection;
    const base = {
      account: scope.slice(-8),
      address: snapshot.context.relay_origin || null,
    };
    if (!saved)
      return { ...base, connected: false, pending: !!snapshot.data.pending };
    const route = await readRouting(snapshot);
    return {
      ...base,
      connected: true,
      address: saved.relay_origin,
      profile: saved.profile_name,
      ...plan.resolve(saved, route, job),
      jobs: plan.list(saved, route),
      main: route.primary?.model ?? null,
    };
  }
  async function models(job = "default") {
    const { capability } = plan.lookup(job);
    const snapshot = await check();
    let catalogue;
    try {
      catalogue = await send(snapshot, "/v1/relay/models?refresh=1&providers=all", undefined, "models");
    } catch (error) {
      // Pre-multi-provider Core rejects the new query parameter before execution.
      if (error?.status !== 400) throw error;
      catalogue = await send(snapshot, "/v1/relay/models?refresh=1", undefined, "models");
    }
    const { engines } = catalogue;
    const available = (Array.isArray(engines) ? engines : []).filter(engine =>
      substrate(engine?.engine) && engine.catalogue_status === "ok" && Array.isArray(engine.models),
    );
    if (!available.length) throw problem("RELAY_MODEL_CATALOGUE_UNAVAILABLE");
    return available.flatMap(engine => {
      const subscription = !engine.engine.startsWith("api-");
      const company = engine.provider ?? (engine.engine === "openai-cli" ? "openai" : "anthropic");
      const providerName = engine.provider_name ??
        (engine.engine === "openai-cli" ? "OpenAI" : engine.engine === "claude-cli" ? "Anthropic" : engine.engine.slice(4));
      const kind = engine.connection_kind ?? (subscription ? "subscription" : "api");
      const capabilityMissing = Array.isArray(engine.capabilities) && !engine.capabilities.includes(capability);
      return engine.models.map(m => ({
        engine: engine.engine,
        provider: company,
        providerName,
        kind,
        model: m.id,
        label: m.display_name || m.id,
        selectable: m.selectable === true && !capabilityMissing,
        reason: capabilityMissing ? "RELAY_CAPABILITY_UNSUPPORTED" : m.unavailable_reason,
        ...(m.default_effort && m.efforts?.includes(m.default_effort) ? { effort: m.default_effort } : {}),
      }));
    });
  }
  async function test(choice, job = "default") {
    const { capability } = plan.lookup(job);
    const snapshot = await check(undefined, "models");
    if (!snapshot.data.connection) throw problem("unconfigured");
    if (!choice) throw problem("RELAY_MODEL_NOT_AVAILABLE");
    const { engine, model, effort } = choice;
    if (
      !model ||
      choice.selectable === false ||
      !substrate(engine)
    )
      throw problem("RELAY_MODEL_NOT_AVAILABLE");
    const proof = await send(
      snapshot,
      "/v1/relay/models/test",
      { engine, model, effort, capability },
      "models",
    );
    let pick;
    try {
      pick = checkProof(proof, { engine, model, effort }, capability);
    } catch (error) {
      if (
        proof.status === "failed" &&
        proof.engine === engine &&
        proof.requested_model === model &&
        proof.capability === capability
      ) {
        await record(snapshot, job, {
          engine,
          model,
          effort,
          capability,
          ok: false,
          testedAt: proof.verified_at,
          reason: /^[A-Z_]{3,70}$/.test(proof.unavailable_reason)
            ? proof.unavailable_reason
            : "RELAY_MODEL_TEST_REQUIRED",
        });
      }
      throw error;
    }
    await record(snapshot, job, { ...pick, ok: true });
    return { ...pick, apply: () => save(snapshot, job, pick) };
  }
  async function record(snapshot, job, proof) {
    await check(snapshot, "models");
    await vault.update(
      (d) => {
        d.connection.jobTests ??= {};
        d.connection.jobTests[keyFor(job)] = proof;
      },
      snapshot.epoch,
      snapshot.revision,
    );
    snapshot.revision++;
  }
  async function save(snapshot, job, pick) {
    const key = keyFor(job);
    if (!snapshot.data.connection) throw problem("unconfigured");
    await check(snapshot, "models");
    await vault.update(
      (d) => {
        if (d.connection?.profile_id !== snapshot.data.connection.profile_id)
          throw problem("connection_changed");
        d.connection.choices ??= {};
        if (pick) d.connection.choices[key] = pick;
        else delete d.connection.choices[key];
      },
      snapshot.epoch,
      snapshot.revision,
    );
    return pick ?? null;
  }
  async function choose(choice, job = "default") {
    plan.lookup(job);
    if (choice) return (await test(choice, job)).apply();
    return save(await check(undefined, "models"), job, null);
  }
  async function run(body, job) {
    if (
      !body?.task ||
      !body.capability ||
      ["model", "engine", "effort", "selection", "routing_revision"].some(
        (k) => k in body,
      )
    )
      throw problem("invalid_request");
    job ??= plan.infer(body.task);
    plan.validate(job, body.capability);
    const payload = globalThis.structuredClone(body);
    const snapshot = await check(undefined, "run");
    const route = await readRouting(snapshot);
    const choices = snapshot.data.connection.choices;
    const pick = choices?.[keyFor(job)] ?? choices?.[keyFor("default")];
    const selected = pick ?? route.primary;
    if (!selected || !substrate(selected.engine) || (!pick && selected.engine !== route.app_engine))
      throw problem("RELAY_ROUTING_REQUIRED");
    const { engine, model, effort } = selected;
    const result = await send(
      snapshot,
      "/v1/ai/run",
      {
        ...payload,
        engine,
        model,
        effort,
        routing_revision: route.revision,
        selection: pick ? "app" : "configured",
      },
      "run",
    );
    if (
      result.routing_revision !== route.revision ||
      result.engine !== engine ||
      result.requested_model !== model ||
      result.selection_source !== (pick ? "app" : "app_profile") ||
      result.fallback_occurred !== false ||
      typeof result.text !== "string" ||
      !result.text.trim() ||
      !/^2\./.test(result.contract_revision || "")
    )
      throw problem("response_binding_mismatch", { unknown: true });
    return result;
  }
  return {
    status,
    accessProbe,
    pair,
    models,
    test,
    choose,
    run,
    account: scope.slice(-8),
    start: (address) =>
      connection.start(address ? connectionAddress(address) : undefined),
    complete: connection.complete,
    cancel: connection.cancel,
    disconnect: connection.clear,
  };
}
