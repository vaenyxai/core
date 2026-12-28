import { createHash } from "node:crypto";
import { setTimeout as wait } from "node:timers/promises";
import { createWorkConnection } from "./work-connection.mjs";
import { localPlanPage } from "./plan-page.mjs";
import { startLocalPlan } from "./plan-login.mjs";
import { workChoices } from "./work-models.mjs";

const engine = "openai-app-server";
const capabilities = ["structured_output", "text_analysis"];
const digest = (value) =>
  createHash("sha256").update(JSON.stringify(value)).digest("hex");
const owner = (g) => digest([g.company, g.member]);
const id = (v) => typeof v === "string" && /^[\w-]{1,96}$/.test(v);
const token = (v) => id(v) && v.length === 43;
function check(ok) {
  if (!ok) throw Error("work_denied");
}
const only = (o, keys) =>
  o &&
  typeof o === "object" &&
  !Array.isArray(o) &&
  Object.keys(o).every((k) => keys.includes(k));
const fresh = (g) =>
  [g.expiresAt, g.sessionExpires].every(
    (t) => Number.isSafeInteger(t) && t > Date.now(),
  );

function validate(operation, p) {
  check(
    [
      "connect",
      "disconnect",
      "profile",
      "routing",
      "models",
      "test",
      "run",
    ].includes(operation),
  );
  const run = operation === "run";
  if (!run && operation !== "test") return check(p === undefined);
  check(
    only(p, [
      "engine",
      "model",
      "capability",
      "task",
      ...(run ? ["selection", "routing_revision", "prompt"] : []),
    ]) &&
      p.engine === engine &&
      id(p.task) &&
      capabilities.includes(p.capability) &&
      typeof p.model === "string" &&
      /^[\w.-]{1,160}$/.test(p.model),
  );
  if (run)
    check(
      p.selection === "app" &&
        id(p.routing_revision) &&
        typeof p.prompt === "string" &&
        p.prompt.trim() &&
        p.prompt.length <= 16000,
    );
}

export function createSuiteHost({
  edition,
  suiteOrigin,
  request = globalThis.fetch,
  version,
  store,
  launch,
  start = startLocalPlan,
}) {
  check(
    ["core", "lite"].includes(edition) &&
      new globalThis.URL(suiteOrigin).origin === suiteOrigin &&
      suiteOrigin.startsWith("https://"),
  );
  let closed = false;
  const slots = new Map();
  const get = (g) => slots.get(owner(g));
  const valid = (s) => !closed && s && get(s.grant) === s && fresh(s.grant);
  async function exchange(path, body) {
    check(!closed);
    const res = await request(suiteOrigin + "/api/integration/work/" + path, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ edition, ...body }),
      credentials: "omit",
      cache: "no-store",
      redirect: "error",
      signal: globalThis.AbortSignal.timeout(10000),
    });
    check(res.status === 200 && !res.redirected);
    const result = await res.json();
    check(!closed && result.ok === true && fresh(result));
    return result;
  }
  async function recheck(g) {
    check(fresh(g));
    const checkResult = await exchange("check", { lease: g.lease });
    check(fresh(g) && checkResult.expiresAt === g.expiresAt);
  }
  const connection = createWorkConnection(
    {
      hostId: store.hostId,
      version,
      prior: (m) => store.prior(m),
      current(m, generation, identity) {
        const s = get(m);
        return !!(
          valid(s) &&
          s.generation === generation &&
          (!identity ||
            (identity.subject === s.identity?.subject &&
              identity.registration === s.identity.registration))
        );
      },
      async bind(m, generation, registration) {
        const s = get(m);
        if (!valid(s) || s.generation !== generation) return false;
        await recheck(s.grant);
        if (!valid(s) || (await store.bind(m, registration)) !== true)
          return false;
        s.identity = registration;
        return true;
      },
      allowed(g) {
        const s = get(g);
        return !!(
          valid(s) &&
          s.grant.session === g.session &&
          s.grant.workspace === g.workspace &&
          (g.op === "begin"
            ? s.grant.lease === g.lease
            : s.generation === g.generation)
        );
      },
      openBrowser: (m, url) => get(m).open(url),
      async quota(m) {
        const s = get(m);
        check(valid(s) && s.running);
        await Promise.all([recheck(s.grant), recheck(s.running)]);
        check(valid(s));
        // Local operation budget, not a claim about the provider's balance.
        return [s.count++];
      },
    },
    {
      launch,
      start: (opts) => {
        const s = get(opts.owner);
        check(valid(s));
        return start({
          ...opts,
          returnPort: s.port,
          progress: s.progress,
          async remember(identity) {
            await recheck(s.grant);
            return valid(s) && store.bind(opts.owner, identity);
          },
        });
      },
    },
  );
  function drop(s) {
    if (!s || get(s.grant) !== s) return;
    slots.delete(owner(s.grant));
    s.page?.stop();
    s.proofs.clear();
    connection.host.sweep();
  }
  async function dispatch(s, g, op, extra = {}) {
    check(valid(s) && fresh(g));
    const job = extra.job;
    const ticket = connection.issue({
      ...g,
      ...extra,
      op,
      generation: s.generation,
      sessionExpires: Math.min(g.sessionExpires, g.expiresAt),
    });
    check(ticket);
    const result = await connection.host.dispatch(ticket, {
      op,
      generation: s.generation,
      job,
    });
    check(!result.error && valid(s));
    return result;
  }
  async function connect(grant) {
    const key = owner(grant);
    check(!closed && !slots.has(key) && slots.size < 64);
    const s = { grant, proofs: new Map(), count: 0 };
    slots.set(key, s);
    try {
      s.generation = (
        await dispatch(s, grant, "begin", { consent: true })
      ).generation;
      const page = await localPlanPage({
        work: true,
        lifetime: 600000,
        description:
          "连接成功后关闭此页，回到原来的工作窗口。仅使用你自己的订阅。",
        async connect(port, open, progress) {
          await recheck(grant);
          Object.assign(s, { port, open, progress });
          const out = await dispatch(s, grant, "confirm");
          check(out.state === "ready");
          await recheck(grant);
          check(valid(s));
          s.ready = true;
          return "App Server";
        },
        release() {
          if (!s.ready) drop(s);
        },
      });
      if (!valid(s)) {
        page.stop();
        throw Error("expired");
      }
      s.page = page;
      return { url: page.url };
    } catch {
      drop(s);
      throw Error("denied");
    }
  }
  async function execute(s, g, p, revision) {
    const test = g.operation === "test";
    const key = digest([revision, g.project, g.method, p.capability, p.model]);
    check(
      !s.running &&
        !s.refreshing &&
        (test || (s.proofs.has(key) && p.routing_revision === revision)),
    );
    if (test) s.proofs.delete(key);
    s.running = g;
    try {
      const job = g.requestId;
      let result = await dispatch(s, g, "submit", {
        job,
        model: p.model,
        input: test ? 'Return exactly {"ready":true} as JSON.' : p.prompt,
      });
      while (["checking_quota", "queued", "running"].includes(result.state)) {
        await wait(250);
        result = await dispatch(s, g, "read", { job });
      }
      check(
        result.state === "review_required" &&
          result.model === p.model &&
          result.fallback_occurred === false,
      );
      await Promise.all([recheck(s.grant), recheck(g)]);
      check(valid(s));
      const info = {
        engine,
        model: p.model,
        requested_model: p.model,
        fallback_occurred: false,
        routing_revision: revision,
      };
      if (test) {
        check(JSON.parse(result.answer)?.ready === true);
        s.proofs.set(key, p.model);
        return {
          ...info,
          status: "ok",
          capability: p.capability,
          verified_at: new Date().toISOString(),
        };
      }
      if (p.capability === "structured_output")
        check(
          JSON.parse(result.answer) !== null &&
            typeof JSON.parse(result.answer) === "object",
        );
      return {
        ...info,
        selection_source: "app",
        contract_revision: "2.1",
        text: result.answer,
        model_evidence: "configured",
        model_reported_by_engine: false,
      };
    } catch {
      // Never reuse a failed or unverifiable run as evidence of readiness.
      s.proofs.delete(key);
      throw Error("work_unconfirmed");
    } finally {
      s.running = null;
    }
  }
  async function invoke(message) {
    check(
      only(message, ["operation", "ticket", "payload"]) &&
        token(message.ticket),
    );
    const {
      operation,
      ticket,
      payload: p,
    } = globalThis.structuredClone(message);
    validate(operation, p);
    const payloadHash = digest(p ?? null);
    const g = await exchange("consume", { ticket, operation, payloadHash });
    check(
      g.payloadHash === payloadHash &&
        g.engine === engine &&
        g.edition === edition &&
        g.operation === operation &&
        token(g.lease) &&
        [
          g.company,
          g.member,
          g.workspace,
          g.session,
          g.app,
          g.project,
          g.method,
          g.requestId,
          g.revision,
        ].every(id),
    );
    if (g.app === "suite")
      check(
        ["connect", "profile", "disconnect", "models"].includes(operation) &&
          (operation === "profile" || !g.probe) &&
          g.project === "workspace" &&
          g.method === "connection",
      );
    else
      check(
        !["connect", "disconnect"].includes(operation) &&
          (p ? p.task === g.method : g.method === "connection"),
      );
    await recheck(g);
    const s = get(g);
    if (operation === "disconnect") {
      if (s && s.grant.session === g.session) drop(s);
      return { connected: false };
    }
    if (s) {
      try {
        await recheck(s.grant);
      } catch {
        drop(s);
      }
    }
    if (operation === "connect") return connect(g);
    if (
      !valid(s) ||
      s.grant.session !== g.session ||
      s.grant.workspace !== g.workspace ||
      !s.ready
    ) {
      check(operation === "profile");
      return { connected: false };
    }
    const revision = digest([s.generation, g.app, g.revision, g.workspace]);
    let models;
    const refresh = operation === "models" && g.app === "suite";
    if (refresh) {
      check(!s.running && !s.refreshing);
      s.refreshing = true;
      try {
        ({ models } = await dispatch(s, g, "models", {
          async refresh() {
            await Promise.all([recheck(s.grant), recheck(g)]);
            check(valid(s));
          },
        }));
        const active = new Set(models);
        for (const [key, model] of s.proofs)
          if (!active.has(model)) s.proofs.delete(key);
      } catch {
        // A catalogue outage must not disconnect a working account.
        throw Error("catalogue_unavailable");
      } finally {
        s.refreshing = false;
      }
    } else {
      try {
        ({ models } = await dispatch(s, g, "models"));
      } catch {
        drop(s);
        throw Error("unavailable");
      }
    }
    if (operation === "profile")
      return { connected: true, engine, id: revision, key_version: revision };
    if (operation === "routing") return { follows_main: true, revision };
    if (operation === "models")
      return {
        engines: [
          {
            engine,
            provider: "openai",
            provider_name: "OpenAI",
            connection_kind: "subscription",
            catalogue_status: "ok",
            capabilities,
            models: refresh
              ? workChoices(models)
              : models.map((id) => ({
                  id,
                  display_name: id,
                  selectable: true,
                  efforts: [],
                })),
          },
        ],
      };
    check(models.includes(p.model));
    return execute(s, g, p, revision);
  }
  const timer = globalThis.setInterval(() => {
    for (const s of slots.values()) {
      if (!valid(s)) {
        drop(s);
        continue;
      }
      void recheck(s.grant)
        .then(async () => {
          if (s.ready && valid(s)) await dispatch(s, s.grant, "models");
        })
        .catch(() => drop(s));
    }
  }, 60000);
  timer.unref();
  return {
    suiteOrigin,
    invoke,
    close() {
      closed = true;
      globalThis.clearInterval(timer);
      for (const s of slots.values()) drop(s);
      connection.host.close();
    },
  };
}
