import { createRelayConnection } from "./connect.mjs";
import { relayJSON } from "./client.mjs";
import { browserStore, createRelayVault } from "./vault.mjs";
import { exactOrigin, problem } from "./protocol.mjs";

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
const keyFor = (job) => {
  if (!/^[a-z0-9][a-z0-9_-]{0,59}$/i.test(job)) throw problem("invalid_job");
  return "job:" + job;
};

// One handle per signed-in account. The app's trusted server computes scope and
// verifies the current session on every operation. Never take a user id from a URL.
export async function createPersonalRelay({
  authorize,
  clientName,
  returnPath,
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
  const vault = createRelayVault(storeFor(scope));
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
  async function readRouting(snapshot) {
    const route = await send(snapshot, "/v1/relay/routing");
    if (
      !route.follows_main ||
      typeof route.revision !== "string" ||
      !route.revision ||
      !["openai-cli", "claude-cli"].includes(route.app_engine) ||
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
    const pick =
      saved.choices?.[keyFor(job)] ?? saved.choices?.[keyFor("default")];
    return {
      ...base,
      connected: true,
      address: saved.relay_origin,
      profile: saved.profile_name,
      follows: !saved.choices?.[keyFor(job)],
      model: pick?.model ?? route.primary?.model ?? null,
      engine: route.app_engine,
      main: route.primary?.model ?? null,
    };
  }
  async function models() {
    const snapshot = await check();
    const { engines } = await send(
      snapshot,
      "/v1/relay/models?refresh=1",
      undefined,
      "models",
    );
    const engine = engines?.[0];
    if (
      engines?.length !== 1 ||
      engine.catalogue_status !== "ok" ||
      !["openai-cli", "claude-cli"].includes(engine.engine)
    )
      throw problem("RELAY_MODEL_CATALOGUE_UNAVAILABLE");
    return engine.models.map((m) => ({
      engine: engine.engine,
      model: m.id,
      label: m.display_name || m.id,
      selectable: m.selectable === true,
      reason: m.unavailable_reason,
      ...(m.default_effort && m.efforts?.includes(m.default_effort)
        ? { effort: m.default_effort }
        : {}),
    }));
  }
  async function choose(choice, job = "default") {
    const key = keyFor(job),
      snapshot = await check(undefined, "models");
    if (!snapshot.data.connection) throw problem("unconfigured");
    let pick;
    if (choice) {
      const { engine, model, effort } = choice;
      if (
        !model ||
        choice.selectable === false ||
        !["openai-cli", "claude-cli"].includes(engine)
      )
        throw problem("RELAY_MODEL_NOT_AVAILABLE");
      const proof = await send(
        snapshot,
        "/v1/relay/models/test",
        { engine, model, effort, capability: "text_analysis" },
        "models",
      );
      if (
        proof.status !== "ok" ||
        proof.capability !== "text_analysis" ||
        proof.engine !== engine ||
        proof.requested_model !== model ||
        (effort && proof.effort !== effort)
      )
        throw problem("RELAY_MODEL_TEST_REQUIRED");
      pick = {
        engine,
        model,
        ...(proof.effort ? { effort: proof.effort } : {}),
      };
    }
    await check(snapshot, "models");
    await vault.update((d) => {
      if (d.connection?.profile_id !== snapshot.data.connection.profile_id)
        throw problem("connection_changed");
      d.connection.choices ??= {};
      if (pick) d.connection.choices[key] = pick;
      else delete d.connection.choices[key];
    }, snapshot.epoch);
    return pick ?? null;
  }
  async function run(body, job = "default") {
    if (
      !body?.task ||
      !body.capability ||
      ["model", "engine", "effort", "selection", "routing_revision"].some(
        (k) => k in body,
      )
    )
      throw problem("invalid_request");
    const payload = globalThis.structuredClone(body);
    const snapshot = await check(undefined, "run");
    const route = await readRouting(snapshot);
    const choices = snapshot.data.connection.choices;
    const pick = choices?.[keyFor(job)] ?? choices?.[keyFor("default")];
    const selected = pick ?? route.primary;
    if (!selected || selected.engine !== route.app_engine)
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
    models,
    choose,
    run,
    account: scope.slice(-8),
    start: (address) =>
      connection.start(address ? privateAddress(address) : undefined),
    complete: connection.complete,
    cancel: connection.cancel,
    disconnect: connection.clear,
  };
}
