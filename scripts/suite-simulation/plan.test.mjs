import { test } from "node:test";
import assert from "node:assert/strict";
import { startLocalPlan } from "../../packages/suite-host/plan-login.mjs";
import { planWorker } from "../../packages/suite-host/plan.mjs";
import { rehearsal } from "./issuer.mjs";

test("local plan callback binds account, registration, host and one pending state", async (t) => {
  const a = await rehearsal(startLocalPlan),
    b = await rehearsal(startLocalPlan);
  t.after(() => {
    a.cancel();
    b.cancel();
  });
  const wrong = new URL(b.callback);
  wrong.search = a.callback.search;
  assert.equal((await fetch(wrong)).status, 400);
  assert.equal(b.exchanges(), 0);
  const [first, second] = await Promise.all([a.approve(), b.approve()]);
  assert.deepEqual(first.models, ["fictional-text"]);
  assert.notEqual(first.registration, second.registration);
  assert.notEqual(first.access, second.access);
  await assert.rejects(fetch(a.callback));
  assert.equal(a.exchanges(), 1);
  const { hostId } = first;
  const next = await rehearsal(startLocalPlan, { hostId, prior: first });
  next.callback.searchParams.delete("client_id");
  assert.equal((await next.approve()).registration, first.registration);
  const switched = await rehearsal(startLocalPlan, {
    hostId,
    prior: first,
    subject: "another",
  });
  assert.equal(await switched.approve(), null);
  await assert.rejects(
    rehearsal(startLocalPlan, {
      hostId,
      prior: first,
      owner: { company: "a", member: "c" },
    }),
  );
});
test("cancel, stale membership, provider denial and invalid claims never activate a worker", async () => {
  const c = await rehearsal(startLocalPlan);
  c.cancel();
  assert.equal(await c.result, null);
  const deny = await rehearsal(startLocalPlan);
  deny.callback.searchParams.set("error", "access_denied");
  assert.equal(await deny.approve(), null);
  assert.equal(deny.exchanges(), 0);
  let active = true;
  const gone = await rehearsal(startLocalPlan, { current: () => active });
  active = false;
  assert.equal(await gone.approve(), null);
  assert.equal(gone.exchanges(), 0);
  for (const change of [
    { claims: { iss: "unknown" } },
    { claims: { aud: "other" } },
    { claims: { exp: 0 } },
    { claims: { nonce: "other" } },
    { token: { id_token: "invalid" } },
    { token: { scope: "openid profile email" } },
  ]) {
    const login = await rehearsal(startLocalPlan, { change });
    assert.equal(await login.approve(), null);
  }
  const grant = await (await rehearsal(startLocalPlan)).approve();
  let launched = false;
  for (const mismatch of [
    { member: "other" },
    { company: "other" },
    { expires: 0 },
    { scopes: [] },
  ]) {
    const worker = planWorker(
      {
        owner: { company: "a", member: "b" },
        authorize: () => ({ ...grant, ...mismatch }),
        current: () => true,
      },
      () => {
        launched = true;
      },
    );
    await assert.rejects(worker.connect(), /plan_unavailable/);
  }
  assert.equal(launched, false);
});
test("only a valid pending callback returns to the fixed device port, never carrying OAuth parameters", async () => {
  for (const returnPort of [0, 300.4, 65536, "8080@elsewhere.invalid"])
    await assert.rejects(rehearsal(startLocalPlan, { returnPort }));
  for (const deny of [false, true]) {
    const attempt = await rehearsal(startLocalPlan, { returnPort: 8350 });
    try {
      const wrong = new URL(attempt.callback);
      wrong.searchParams.set("state", "unrelated");
      const blocked = await fetch(wrong, { redirect: "manual" });
      assert.equal(blocked.status, 400);
      assert.equal(blocked.headers.get("location"), null);
      if (deny) attempt.callback.searchParams.set("error", "access_denied");
      const r = await fetch(attempt.callback, { redirect: "manual" });
      assert.equal(r.status, 303);
      assert.equal(r.headers.get("location"), "http://127.0.0.1:8350/");
      assert.equal(r.headers.get("referrer-policy"), "no-referrer");
      assert.equal(!!(await attempt.result), !deny);
    } finally {
      attempt.cancel();
    }
  }
});

test("local connection requires same-site action and explicit use, never auto-runs on login or reload", async (t) => {
  const { localPlanPage } =
    await import("../../packages/suite-host/plan-page.mjs");
  let calls = 0,
    unlock;
  const page = await localPlanPage({
    description: "demo",
    release() {},
    async connect(port, open) {
      open("https://auth.openai.com/api/accounts/authorize?example=synthetic");
      return "demo-1";
    },
    async run() {
      calls++;
      return new Promise((resolve) => {
        unlock = resolve;
      });
    },
  });
  t.after(page.stop);
  const root = page.url,
    origin = new URL(root).origin;
  const visit = async () => {
    const res = await fetch(root);
    // no-referrer makes Chrome send Origin: null on an otherwise valid form POST.
    assert.equal(res.headers.get("referrer-policy"), "same-origin");
    return res.headers.get("set-cookie").split(";")[0];
  };
  const cookie = await visit(),
    foreign = await visit();
  const post = (op, patch = {}) =>
    fetch(root + op, {
      method: "POST",
      redirect: "manual",
      headers: { cookie, origin, ...patch },
    });
  assert.equal((await post("run")).status, 409);
  assert.equal(
    (await post("connect", { origin: "https://example.invalid" })).status,
    403,
  );
  assert.equal(
    (await post("connect", { "x-forwarded-host": "other" })).status,
    403,
  );
  assert.equal((await post("connect", { cookie: "" })).status, 403);
  assert.equal((await post("connect")).status, 303);
  assert.equal((await post("connect")).status, 409);
  assert.equal((await post("run", { cookie: foreign })).status, 403);
  assert.equal((await fetch(root)).status, 403);
  assert.equal(page.status(), "ready");
  assert.equal(calls, 0);
  assert.equal((await post("run")).status, 303);
  assert.equal((await post("run")).status, 409);
  unlock("<script>bad</script>");
  const html = await (await fetch(root, { headers: { cookie } })).text();
  assert.match(html, /&lt;script&gt;/);
  assert.doesNotMatch(html, /synthetic|<script>/);
  assert.equal((await post("run")).status, 409);
  assert.equal(calls, 1);
});

test("single audience in either form; save only a verified registration even when catalogue fails", async () => {
  const setup = await rehearsal(startLocalPlan, {
    change: { stringAudience: true },
  });
  const prior = await setup.approve();
  assert.ok(prior);
  const events = [];
  for (const claims of [
    { aud: [prior.registration, "other"] },
    { aud: [] },
    { aud: [[prior.registration]] },
    { azp: "wrong" },
    { azp: null },
  ]) {
    const bad = await rehearsal(startLocalPlan, {
      hostId: prior.hostId,
      prior,
      change: { claims },
      progress: (event) => events.push(event),
    });
    assert.equal(await bad.approve(), null);
    assert.equal(events.at(-1), "identity");
  }
  let saved;
  const remember = (meta) => {
    saved = meta;
    return true;
  };
  const wrong = await rehearsal(startLocalPlan, {
    remember,
    change: { claims: { nonce: "bad" } },
  });
  assert.equal(await wrong.approve(), null);
  assert.equal(saved, undefined);
  const denied = await rehearsal(startLocalPlan, {
    remember,
    change: { noModels: true },
    progress: (event) => events.push(event),
  });
  assert.equal(await denied.approve(), null);
  assert.equal(events.at(-1), "catalogue");
  assert.deepEqual(Object.keys(saved).sort(), [
    "company",
    "hostId",
    "member",
    "registration",
    "subject",
  ]);
  const back = await rehearsal(startLocalPlan, {
    hostId: saved.hostId,
    prior: saved,
  });
  assert.equal((await back.approve()).registration, saved.registration);
});
