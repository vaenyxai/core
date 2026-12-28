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
