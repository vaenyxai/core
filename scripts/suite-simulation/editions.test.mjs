import { test } from "node:test";
import assert from "node:assert/strict";
import { fixture, member, until } from "./fixture.mjs";

for (const edition of ["core", "lite"]) {
  test(
    edition + " | isolated multi-member host, simulated provider only",
    { timeout: 60000 },
    async (t) => {
      const f = await fixture(t, edition);
      const { request, send, issue, workers, begin, confirm } = f;
      const people = Array.from({ length: 6 }, (_, i) => member(i));
      const [a, b, c, d, e, h] = people;
      const denied = async (result) =>
        assert.equal((await result).error, "denied");
      const ready = async (u) =>
        assert.equal((await request(u, "status")).state, "ready");
      const read = async (u, job) =>
        until(async () => {
          const out = await request(u, "read", job);
          return out.state === "review_required" && JSON.parse(out.answer);
        });
      const submit = async (u, job) =>
        assert.equal((await request(u, "submit", job)).state, "checking_quota");

      await t.test(
        "no employee, seat, consent, action or current ticket => zero workers",
        async () => {
          await denied(send("Bearer invalid", { op: "begin" }));
          await denied(request(a, "begin"));
          for (const change of [
            { active: false },
            { engine: "openai-cli" },
            { engine: "other" },
            { seat: false },
            { permission: false },
            { app: "log" },
            { app: "sign" },
            { method: "send" },
          ])
            await denied(
              request(a, "begin", undefined, { consent: true, ...change }),
            );
          await denied(send(issue(a, "status"), { op: "begin" }));
          await denied(
            send(issue(a, "begin", undefined, { consent: true }), {
              op: "begin",
              member: b.member,
            }),
          );
          const foreign = await send(
            issue(a, "begin", undefined, { consent: true }),
            { op: "begin" },
            "https://example.invalid",
          );
          assert.equal(foreign.error, "denied");
          await denied(
            send(
              issue(a, "begin", undefined, { consent: true }),
              { op: "begin" },
              f.url,
              { "X-Forwarded-Proto": "https" },
            ),
          );
          await denied(
            send(issue(a, "begin", undefined, { consent: true }), {
              op: "begin",
              engine: "openai-cli",
            }),
          );
          const wrong = await fetch(f.url + "/v1/ai/run", {
            method: "POST",
            headers: {
              origin: "https://example.invalid",
              authorization: issue(a, "begin", undefined, { consent: true }),
              "content-type": "application/json",
            },
            body: JSON.stringify({ op: "begin" }),
          });
          assert([400, 401, 403].includes(wrong.status), String(wrong.status));
          const stale = issue(a, "begin", undefined, { consent: true });
          f.advance(60000);
          await denied(send(stale, { op: "begin" }));
          assert.equal(workers.length, 0);
        },
      );

      await t.test(
        "two concurrent bindings, reverse login order and overlapping turns",
        async () => {
          const [wa, wb] = await Promise.all([begin(a), begin(b)]);
          workers.splice(0, 2, wa, wb);
          await confirm(b, wb);
          assert.equal((await request(a, "status")).state, "awaiting_user");
          await denied(request({ ...a, session: "different" }, "confirm"));
          await denied(
            request({ ...a, app: "mail", method: "draft" }, "confirm"),
          );
          await confirm(a, wa);
          assert.deepEqual(await request(a, "models"), {
            engine: "openai-app-server",
            models: ["fictional-text"],
          });
          await denied(request({ ...a, generation: b.generation }, "models"));
          await denied(request(a, "submit", "wrong", { model: "unlisted" }));
          await denied(
            request(
              { ...b, app: "chat", method: "summary" },
              "submit",
              "private",
            ),
          );
          await Promise.all([submit(a, "same"), submit(b, "same")]);
          await until(() => wa.started === 1 && wb.started === 1);
          await wb.signal("release");
          assert.equal((await read(b, "same")).review, "user1-estimate");
          assert.equal((await request(a, "read", "same")).state, "running");
          await wa.signal("release");
          assert.equal((await read(a, "same")).review, "user0-chat");
        },
      );

      await t.test(
        "six processes, same identifiers, repeat clicks, device reconnect and no cross-read",
        async () => {
          for (const u of people.slice(2)) await confirm(u, await begin(u));
          assert.equal(
            new Set(workers.map((w) => w.child.pid)).size,
            people.length,
          );
          assert.equal(new Set(workers.map((w) => w.cwd)).size, people.length);
          await Promise.all(people.map((u) => submit(u, "parallel")));
          await until(() =>
            workers.every((w, i) => w.started === (i < 2 ? 2 : 1)),
          );
          const second = { ...b, session: "new_device" };
          await ready(second);
          assert.equal(
            (await request(second, "submit", "parallel")).state,
            "running",
          );
          assert.equal(
            (await request(b, "submit", "parallel", { input: "changed" }))
              .error,
            "conflict",
          );

          await denied(request({ ...b, company: "other" }, "read", "parallel"));
          await denied(
            request({ ...b, generation: a.generation }, "read", "parallel"),
          );
          await denied(
            request({ ...b, app: "mail", method: "draft" }, "read", "parallel"),
          );
          await denied(
            request(b, "read", "parallel", { project: "elsewhere" }),
          );
          await denied(request(b, "read", "parallel", { revision: "v2" }));
          await denied(request(c, "read", "same"));
          for (const w of [...workers].reverse()) await w.signal("release");
          for (const [i, u] of people.entries()) {
            const out = await read(i === 1 ? second : u, "parallel");
            assert.equal(out.worker, workers[i].child.pid);
            assert.equal(out.review, u.member + "-" + u.app);
            assert.equal(out.source, "demo-v1");
            assert.equal(workers[i].started, i < 2 ? 2 : 1);
          }
          const once = issue(a, "read", "same");
          const body = { op: "read", job: "same", generation: a.generation };
          const replies = await Promise.all([
            send(once, body),
            send(once, body),
          ]);
          assert.equal(replies.filter((r) => r.answer).length, 1);
        },
      );

      await t.test(
        "same member queues across apps and a revoked queued task never starts",
        async () => {
          const mail = { ...c, app: "mail", method: "draft" };
          const estimate = { ...c, app: "estimate", method: "extract" };
          await submit(mail, "first");
          await until(() => workers[2].started === 2);
          assert.equal(
            (await request(estimate, "submit", "waiting")).state,
            "queued",
          );
          assert.equal(
            (await request(estimate, "submit", "last")).state,
            "queued",
          );
          f.blocked.add("company/user2/waiting");
          await workers[2].signal("release");
          await until(() => workers[2].started === 3);
          await workers[2].signal("release");
          assert.equal((await read(estimate, "last")).review, "user2-estimate");
          assert.equal((await read(mail, "first")).review, "user2-mail");
          await denied(request(estimate, "read", "waiting"));
          assert.equal(workers[2].started, 3);
        },
      );

      await t.test(
        "scope and quota checked again before returning results",
        async () => {
          const w = workers[2];
          for (const [job, value] of [
            ["unknown", null],
            ["limited", [3, 90]],
          ]) {
            await w.signal("quota", value);
            await submit(c, job);
            await until(
              async () =>
                (await request(c, "read", job)).state === "paused_quota",
            );
            assert.equal(w.started, 3);
          }
          await w.signal("quota", [15]);
          await submit(c, "revoked");
          await until(() => w.started === 4);
          f.blocked.add("company/user2/revoked");
          await w.signal("release");
          await denied(request(c, "read", "revoked"));
          await ready(d);
        },
      );

      await t.test(
        "disconnect while running ends just one worker and invalidates old requests",
        async () => {
          const old = { ...a };
          await Promise.all([submit(a, "leave"), submit(b, "stay")]);
          await until(
            () => workers[0].started === 3 && workers[1].started === 3,
          );
          assert.equal((await request(a, "disconnect")).state, "disconnected");
          await workers[0].exit;
          await denied(request(old, "read", "leave"));
          await workers[1].signal("release");
          assert.equal((await read(b, "stay")).review, "user1-estimate");
          await denied(request(old, "begin", undefined, { consent: true }));
          await confirm(a, await begin(a));
          assert.notEqual(a.generation, old.generation);
          await denied(request(old, "submit", "another"));
          await denied(request(a, "read", "leave"));
        },
      );

      await t.test(
        "deactivation, lost response and expired authorization cannot trigger fallback",
        async () => {
          f.blocked.add("company/user3");
          f.sweep();
          await workers[3].exit;
          await denied(request(d, "status"));
          await denied(request(d, "submit", "hidden"));
          await submit(e, "unknown");
          await until(() => workers[4].started === 2);
          workers[4].child.send({ action: "crash" });
          await workers[4].exit;
          assert.equal(
            (await request(e, "read", "unknown")).state,
            "interrupted",
          );
          assert.equal(
            (await request(e, "submit", "unknown")).state,
            "interrupted",
          );
          assert.equal(workers[4].started, 2);
          await ready(h);
          await submit(
            { ...h, app: "estimate", method: "extract" },
            "second_app",
          );
          await until(() => workers[5].started === 2);
          await workers[5].signal("release");
          assert.equal(
            (
              await read(
                { ...h, app: "estimate", method: "extract" },
                "second_app",
              )
            ).review,
            "user5-estimate",
          );
          await denied(request(h, "read", "second_app"));
        },
      );

      await t.test(
        "identical member and job IDs in separate companies stay independent",
        async () => {
          const other = { ...member(1), company: "other" };
          const w = await begin(other);
          await confirm(other, w);
          await denied(request(other, "read", "parallel"));
          await submit(other, "parallel");
          await until(() => w.started === 1);
          await w.signal("release");
          assert.equal((await read(other, "parallel")).worker, w.child.pid);
          assert.equal(
            (await read(b, "parallel")).worker,
            workers[1].child.pid,
          );
          await denied(
            request({ ...other, generation: b.generation }, "disconnect"),
          );
          assert.equal(
            (await request(other, "disconnect")).state,
            "disconnected",
          );
          await w.exit;
          await ready(b);
        },
      );

      await t.test(
        "twelve simultaneous members, one service and separate worker lifetimes",
        async () => {
          const extra = Array.from({ length: 8 }, (_, i) => member(6 + i));
          const fresh = await Promise.all(extra.map((u) => begin(u)));
          await Promise.all(extra.map((u, i) => confirm(u, fresh[i])));
          const cohort = [a, b, c, h, ...extra];
          const running = cohort.map((u) =>
            workers.find((w) => w.generation === u.generation),
          );
          const before = running.map((w) => w.started);
          assert.equal(new Set(running.map((w) => w.child.pid)).size, 12);
          await Promise.all(cohort.map((u) => submit(u, "burst")));
          await until(() =>
            running.every((w, i) => w.started === before[i] + 1),
          );
          await Promise.all(running.map((w) => w.signal("release")));
          const replies = await Promise.all(
            cohort.map((u) => read(u, "burst")),
          );
          for (const [i, result] of replies.entries()) {
            assert.equal(result.worker, running[i].child.pid);
            assert.equal(result.review, cohort[i].member + "-" + cohort[i].app);
          }
          f.advance(500000);
          await Promise.all(workers.map((w) => w.exit));
          await denied(request(h, "status"));
        },
      );
    },
  );
}
