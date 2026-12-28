// One foreground local account. The trusted application owns its protected
// registration store, transport and fixed review tasks. No browser payload
// is forwarded to the worker. Credentials never enter the registration store.
import { randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { createWorkConnection } from "./work-connection.mjs";
import { startLocalPlan } from "./plan-login.mjs";
import { localPlanPage } from "./plan-page.mjs";

export function localPlanReview(
  { hostId, prior, save, version, description, choose, serve, review, limit },
  adapters = {},
) {
  if (!Number.isInteger(limit) || limit < 1 || limit > 10)
    throw Error("invalid_limit");
  let active;
  function release() {
    const old = active;
    active = null;
    old?.connection?.host.close();
    old?.transport?.close();
  }
  async function connect(port, openBrowser, progress) {
    const seat = (active = {});
    const base = {
      company: "local",
      member: "owner",
      session: randomUUID(),
      app: "review",
      sessionExpires: Date.now() + 1800000,
      engine: "openai-app-server",
    };
    const alive = () => active === seat && base.sessionExpires > Date.now();
    let remembered;
    let count = 0,
      binding;
    const connection = (seat.connection = createWorkConnection(
      {
        hostId,
        version,
        prior,
        current: (_, generation, meta) =>
          alive() &&
          (!meta ||
            (binding?.registration === meta.registration &&
              binding.subject === meta.subject)),
        allowed: (g) =>
          alive() && Object.entries(base).every(([k, v]) => g[k] === v),
        openBrowser: (_, url) => openBrowser(url),
        async bind(owner, generation, meta) {
          if (
            !alive() ||
            (remembered
              ? remembered.registration !== meta.registration ||
                remembered.subject !== meta.subject
              : !(await save({ ...owner, ...meta }))) ||
            !alive()
          )
            return false;
          binding = meta;
          return true;
        },
        quota: () => [(100 * count++) / limit],
      },
      {
        start: (opts) =>
          (adapters.start ?? startLocalPlan)({
            ...opts,
            returnPort: port,
            progress,
            async remember(meta) {
              if (!alive() || !(await save(meta)) || !alive()) return false;
              remembered = meta;
              return true;
            },
          }),
        launch: adapters.launch,
      },
    ));
    const transport = await serve(connection.host);
    if (!alive()) {
      transport.close();
      throw Error("expired");
    }
    seat.transport = transport;
    let generation;
    async function send(op, more = {}) {
      const ticket = connection.issue({ ...base, op, generation, ...more });
      if (!alive() || !ticket) throw Error("expired");
      const out = await transport.send(ticket, {
        op,
        ...(generation ? { generation } : {}),
        ...(more.job ? { job: more.job } : {}),
      });
      if (!alive() || !out || out.error) throw Error("not_ready");
      return out;
    }
    const begin = await send("begin", { consent: true });
    generation = begin.generation;
    if (!generation || (await send("confirm")).state !== "ready")
      throw Error("login_failed");
    const { models, engine } = await send("models");
    progress("selection");
    const model = choose([...models]);
    if (engine !== base.engine || !model || !models.includes(model))
      throw Error("model_unavailable");
    const used = new Set();
    seat.route = {
      model,
      engine,
      alive,
      async execute(method, input) {
        if (
          !alive() ||
          used.size >= limit ||
          used.has(method) ||
          !/^[-\w]{1,80}$/.test(method)
        )
          throw Error("not_permitted");
        used.add(method);
        const job = {
          job: randomUUID(),
          project: "review",
          revision: "v1",
          method,
          model,
        };
        let out = await send("submit", { ...job, input });
        const until = Date.now() + 130000;
        while (
          ["running", "checking_quota", "queued"].includes(out.state) &&
          Date.now() < until
        ) {
          await delay(300);
          out = await send("read", job);
        }
        if (
          out.state !== "review_required" ||
          out.job !== job.job ||
          out.model !== model ||
          out.fallback_occurred !== false ||
          !out.answer
        )
          throw Error("incomplete");
        return {
          engine,
          model,
          requested_model: model,
          fallback_occurred: false,
          model_reported_by_engine: false,
          text: out.answer,
        };
      },
    };
    return model;
  }
  return localPlanPage({
    description,
    listenPort: adapters.listenPort,
    connect,
    release,
    run: () => review(active.route),
  });
}
