import { test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes, randomUUID, createHash } from "node:crypto";
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import {
  registrationStore,
  installedSuite,
} from "../../packages/suite-host/installed.mjs";
import { rehearsal } from "./issuer.mjs";
import { startLocalPlan } from "../../packages/suite-host/plan-login.mjs";
import { createHost } from "./suite-pilot.mjs";
import { workSettings } from "../../packages/suite-host/suite-route.mjs";

const suiteOrigin = "https://workspace.invalid";
test("local settings expose only the configured HTTPS work page", () => {
  const local = { host: "127.0.0.1:3000" };
  const req = {
    headers: local,
    socket: { remoteAddress: "127.0.0.1", localPort: 3000 },
  };
  const host = { suiteOrigin, member: "never disclose", invoke: assert.fail };
  assert.deepEqual(workSettings(host, req), { site: suiteOrigin + "/#ai" });
  assert.deepEqual(workSettings(undefined, req), { site: null });
  for (const extra of [
    { "x-forwarded-for": "127.0.0.1" },
    { "tailscale-user-login": "someone" },
    { "cf-ray": "proxy" },
    { "sec-fetch-site": "cross-site" },
    { host: "localhost:3196" },
    { origin: suiteOrigin },
  ]) assert.equal(workSettings(host, { ...req, headers: { ...local, ...extra } }), null);
  assert.equal(workSettings(host, {
    ...req, socket: { ...req.socket, remoteAddress: "192.0.2.1" },
  }), null);
  for (const origin of ["http://site.invalid", "https://bad@site.invalid", suiteOrigin + "/?bad"])
    assert.equal(workSettings({ suiteOrigin: origin }, req), null);
});
test("local registration binds on first verification, survives restart, excludes tokens and rejects another account", async (t) => {
  const dir = mkdtempSync(resolve(tmpdir(), "work-identity-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const hostId = "urn:uuid:" + randomUUID(),
    owner = { company: "company", member: "someone" };
  const open = () => registrationStore(dir, hostId, suiteOrigin);
  assert.equal(installedSuite("core", "test", dir), undefined);
  const store = open();
  const attempt = await rehearsal(startLocalPlan, {
    owner,
    hostId,
    remember: (v) => store.bind(owner, v),
  });
  const grant = await attempt.approve();
  const prior = open().prior(owner);
  assert.equal(prior.registration, grant.registration);
  const record = readFileSync(resolve(dir, readdirSync(dir)[0]), "utf8");
  for (const field of [
    grant.access,
    grant.subject,
    owner.company,
    owner.member,
  ])
    assert(!record.includes(field));
  assert.equal(open().prior({ ...owner, company: "other" }), undefined);
  const second = await rehearsal(startLocalPlan, { owner, hostId, prior });
  assert.equal((await second.approve()).registration, grant.registration);
  const swapped = await rehearsal(startLocalPlan, {
    owner,
    hostId,
    prior,
    subject: "other",
  });
  assert.equal(await swapped.approve(), null);
});
for (const edition of ["core", "lite"])
  test(
    edition + " | one use, task binding, proof, disconnect and no CLI fallback",
    async (t) => {
      const tickets = new Map(),
        leases = new Map(),
        engine = "openai-app-server";
      const token = () => randomBytes(32).toString("base64url");
      const host = await createHost({
        edition,
        suiteOrigin,
        request: async (url, options) => {
          const body = JSON.parse(options.body);
          assert.equal(body.edition, edition);
          if (url === suiteOrigin + "/api/integration/work/check")
            return Response.json(leases.get(body.lease) || { ok: false });
          assert.equal(url, suiteOrigin + "/api/integration/work/consume");
          const g = tickets.get(body.ticket);
          tickets.delete(body.ticket);
          if (!g) return Response.json({ ok: false });
          leases.set(g.lease, g);
          return Response.json(g);
        },
      });
      t.after(() => host.close());
      function issue(operation, payload, extra = {}) {
        const ticket = token(),
          expiresAt = Date.now() + 90000;
        tickets.set(ticket, {
          ok: true,
          engine,
          edition,
          app: ["connect", "disconnect", "profile"].includes(operation)
            ? "suite"
            : "app",
          operation,
          method: payload?.task || "connection",
          project: "workspace",
          revision: "r1",
          member: "one",
          company: "company",
          session: "current",
          workspace: "private",
          requestId: randomUUID(),
          expiresAt,
          sessionExpires: expiresAt,
          lease: token(),
          payloadHash: createHash("sha256")
            .update(JSON.stringify(payload ?? null))
            .digest("hex"),
          ...extra,
        });
        return { ticket, operation, ...(payload ? { payload } : {}) };
      }
      const msg = issue("connect");
      await host.approve((await host.invoke(msg)).url);
      await assert.rejects(host.invoke(msg));
      assert.equal((await host.invoke(issue("profile"))).connected, true);
      assert.equal(
        (await host.invoke(issue("profile", undefined, { session: "other" })))
          .connected,
        false,
      );
      const { revision } = await host.invoke(issue("routing"));
      const choice = {
        task: "draft",
        engine,
        model: "fictional-text",
        capability: "text_analysis",
      };
      const run = {
        ...choice,
        prompt: "Reply with exactly ACK",
        selection: "app",
        routing_revision: revision,
      };
      await assert.rejects(host.invoke(issue("run", run)));
      assert.equal((await host.invoke(issue("test", choice))).status, "ok");
      await assert.rejects(
        host.invoke(issue("run", { ...run, task: "other" })),
      );
      await assert.rejects(host.invoke(issue("run", run, { method: "other" })));
      const altered = issue("run", run);
      await assert.rejects(
        host.invoke({ ...altered, payload: { ...run, prompt: "changed" } }),
      );
      assert.equal((await host.invoke(issue("run", run))).text, "ACK");
      // Even matching task, model and revision labels in a second application
      // cannot carry over a proof. Both apps keep working once tested separately.
      const second = { app: "other-app" };
      const other = await host.invoke(issue("routing", undefined, second));
      assert.notEqual(other.revision, revision);
      const next = { ...run, routing_revision: other.revision };
      await assert.rejects(host.invoke(issue("run", next, second)));
      assert.equal((await host.invoke(issue("test", choice, second))).status, "ok");
      await assert.rejects(host.invoke(issue("run", run, second)));
      assert.equal((await host.invoke(issue("run", next, second))).text, "ACK");
      for (const change of [
        { member: "other" }, { company: "other" }, { project: "other" },
        { workspace: "other" }, { revision: "changed" },
      ]) await assert.rejects(host.invoke(issue("run", run, change)));
      assert.equal((await host.invoke(issue("run", run))).text, "ACK");
      await host.invoke(issue("disconnect"));
      await assert.rejects(host.invoke(issue("run", run)));
      await assert.rejects(host.invoke(issue("run", next, second)));
    },
  );
