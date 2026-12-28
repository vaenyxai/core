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

const suiteOrigin = "https://workspace.invalid";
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
      await host.invoke(issue("disconnect"));
      await assert.rejects(host.invoke(issue("run", run)));
    },
  );
