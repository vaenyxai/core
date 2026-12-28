import { createHash, randomUUID } from "node:crypto";

// Authority is injected by the host, never by a request. A verified ticket
// identifies one operation. The authority must consume it exactly once.
// No access to personal defaults, credentials, a network or a provider here.
const digest = (input) => createHash("sha256").update(input).digest("hex");
const scope = (grant) => JSON.stringify([grant.company, grant.member]);
const deny = (error = "denied") => ({ error });
const id = (value) =>
  typeof value === "string" && /^[A-Za-z0-9_-]{1,96}$/.test(value);

export function createHost({ consume, allowed, open, now = Date.now }) {
  const bindings = new Map();
  const active = (b) => bindings.get(b.key) === b;
  const valid = (b, grant) =>
    active(b) &&
    b.worker?.valid?.() !== false &&
    now() < b.expires &&
    now() < grant.sessionExpires &&
    allowed(b.owner) === true &&
    allowed(grant) === true;

  function retire(b) {
    if (!active(b)) return;
    bindings.delete(b.key);
    b.jobs.clear();
    b.queue.length = 0;
    b.worker?.close();
  }

  function sweep() {
    for (const b of bindings.values()) {
      if (!valid(b, b.owner)) retire(b);
    }
  }
  const timer = globalThis.setInterval(sweep, 1000);
  timer.unref();
  let closed = false;

  async function begin(g) {
    const key = scope(g);
    if (bindings.has(key)) return deny("already_connected");
    const b = {
      key,
      owner: g,
      generation: randomUUID(),
      jobs: new Map(),
      queue: [],
      expires: g.sessionExpires,
      state: "starting",
      busy: false,
    };
    bindings.set(key, b);
    try {
      const worker = await open(b.generation, {
        company: g.company,
        member: g.member,
      });
      if (!valid(b, g)) {
        worker.close();
        retire(b);
        return deny();
      }
      b.worker = worker;
      b.state = "awaiting_user";
      return { state: b.state, generation: b.generation };
    } catch {
      retire(b);
      return deny("worker_unavailable");
    }
  }

  async function confirm(b, g) {
    if (
      g.session !== b.owner.session ||
      g.app !== b.owner.app ||
      b.state !== "awaiting_user"
    )
      return deny();
    b.state = "checking";
    try {
      const route = await b.worker.connect();
      if (
        !valid(b, g) ||
        !route.models.length ||
        (g.model != null && !route.models.includes(g.model))
      ) {
        retire(b);
        return deny();
      }
      b.route = route;
      b.state = "ready";
      return { state: b.state, generation: b.generation };
    } catch {
      retire(b);
      return deny("login_failed");
    }
  }

  function snapshot(job) {
    return {
      job: job.id,
      state: job.state,
      ...(job.answer
        ? { answer: job.answer, model: job.model, fallback_occurred: false }
        : {}),
    };
  }

  function next(b) {
    if (b.busy || !active(b)) return;
    while (b.queue.length) {
      const { g, job } = b.queue.shift();
      if (b.state !== "ready" || !valid(b, g)) {
        job.state = "revoked";
        continue;
      }
      b.busy = true;
      job.state = "checking_quota";
      void run(b, g, job);
      return;
    }
  }
  async function run(b, g, job) {
    try {
      const quota = await b.worker.quota();
      if (!valid(b, g)) {
        job.state = "revoked";
        return;
      }
      if (
        !Array.isArray(quota) ||
        !quota.length ||
        quota.some((n) => !Number.isFinite(n) || n < 0 || n >= 90)
      ) {
        job.state = "paused_quota";
        return;
      }
      job.state = "running";
      const answer = await b.route.execute(g.model, g.input);
      if (!valid(b, g)) {
        job.state = "revoked";
        return;
      }
      if (
        answer.model !== g.model ||
        answer.fallback_occurred !== false ||
        typeof answer.text !== "string" ||
        !answer.text.trim()
      )
        throw Error();
      job.answer = answer.text;
      job.state = "review_required";
    } catch {
      job.state = "interrupted";
      b.state = "unavailable";
      b.worker.close();
    } finally {
      b.busy = false;
      next(b);
    }
  }

  async function dispatch(ticket, request) {
    if (
      closed ||
      !request ||
      typeof request !== "object" ||
      Array.isArray(request)
    )
      return deny();
    const { op, generation, job } = request;
    if (
      !id(op) ||
      Object.keys(request).some((k) => !["op", "generation", "job"].includes(k))
    )
      return deny();
    const g = await consume(ticket);
    if (
      closed ||
      !g ||
      g.engine !== "openai-app-server" ||
      g.op !== op ||
      ![g.company, g.member, g.app, g.session].every(id) ||
      !Number.isFinite(g.sessionExpires) ||
      now() >= g.sessionExpires ||
      allowed(g) !== true
    )
      return deny();
    sweep();
    if (op === "begin")
      return g.consent === true && !job && !generation ? begin(g) : deny();
    const b = bindings.get(scope(g));
    if (!b || !valid(b, g)) return deny();
    if (op === "status") return { state: b.state, generation: b.generation };
    if (generation !== b.generation || g.generation !== generation)
      return deny();
    if (op === "models") {
      if (b.state !== "ready" || job) return deny();
      // Only a fresh Suite control grant can change the active catalogue.
      // Routine app reads and health checks use the current snapshot.
      if (g.refresh) {
        if (
          g.app !== "suite" ||
          g.operation !== "models" ||
          g.method !== "connection" ||
          g.project !== "workspace" ||
          g.session !== b.owner.session ||
          b.busy ||
          typeof g.refresh !== "function"
        )
          return deny();
        await b.route.refreshModels(async () => {
          await g.refresh();
          if (!valid(b, g) || b.busy) throw Error("unavailable");
        });
        if (!valid(b, g)) return deny();
      }
      return { engine: g.engine, models: [...b.route.models] };
    }
    if (op === "disconnect") {
      retire(b);
      return { state: "disconnected" };
    }
    if (op === "confirm") return confirm(b, g);
    if (
      !id(job) ||
      job !== g.job ||
      !id(g.project) ||
      !id(g.method) ||
      !id(g.revision)
    )
      return deny();
    const key = JSON.stringify([g.app, job]);
    const existing = b.jobs.get(key);
    if (existing) {
      if (
        existing.project !== g.project ||
        existing.method !== g.method ||
        existing.revision !== g.revision
      )
        return deny();
      if (op === "read") return snapshot(existing);
      if (op === "submit")
        return typeof g.input === "string" &&
          existing.digest === digest(g.input) &&
          existing.model === g.model
          ? snapshot(existing)
          : deny("conflict");
      return deny();
    }
    if (
      op !== "submit" ||
      b.state !== "ready" ||
      !b.route.models.includes(g.model) ||
      typeof g.input !== "string" ||
      !g.input.length ||
      g.input.length > 16000
    )
      return deny();
    if (b.queue.length >= 8) return deny("busy");
    if (b.jobs.size >= 100) return deny("capacity");
    const entry = {
      id: job,
      state: "queued",
      project: g.project,
      method: g.method,
      revision: g.revision,
      model: g.model,
      digest: digest(g.input),
    };
    b.jobs.set(key, entry);
    b.queue.push({ g, job: entry });
    next(b);
    return snapshot(entry);
  }
  return {
    dispatch,
    sweep,
    close() {
      closed = true;
      globalThis.clearInterval(timer);
      for (const b of bindings.values()) retire(b);
    },
  };
}
