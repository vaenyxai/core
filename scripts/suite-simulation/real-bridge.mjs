// Run the browser driver against actual local App Server processes. Only
// the upstream model and member identities are synthetic. Keep this opt-in.
import { test } from "node:test";
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";
import { randomUUID } from "node:crypto";
import process from "node:process";
import { offline } from "./app-server.mjs";
import { until } from "./fixture.mjs";

const [, , driver, count = "3"] = process.argv;
const { appIds, runPilot } = await import(pathToFileURL(resolve(driver)));
const members = Number(count);
assert(Number.isSafeInteger(members) && members >= 2 && members <= 12);
for (const edition of ["core", "lite"])
  test(
    edition + " | browser, real App Server processes, offline upstream",
    { timeout: 180000 },
    async (t) => {
      const task = "connection_check";
      const { f, seen } = await offline(
        t,
        edition,
        members,
        appIds.map((app) => [app, task]),
      );
      const sessions = new Map();
      const host = async ({
        companyId,
        memberId,
        app,
        operation,
        requestId,
        payload,
      }) => {
        assert(
          appIds.includes(app) &&
            operation === "run" &&
            payload.model === "fictional-text" &&
            payload.task === task,
        );
        assert.equal(payload.prompt, "Reply with the single word READY.");
        const key = JSON.stringify([companyId, memberId]);
        if (!sessions.has(key)) {
          const u = {
            company: companyId,
            member: memberId,
            app,
            session: randomUUID(),
            method: task,
          };
          await f.begin(u);
          assert.equal((await f.request(u, "confirm")).state, "ready");
          const w = f.workers.find((w) => w.generation === u.generation);
          sessions.set(key, { w, u });
        }
        const { w, u } = sessions.get(key);
        const sample = "Synthetic check " + randomUUID();
        w.sample = sample;
        const user = { ...u, app };
        const result = await f.request(user, "submit", requestId, {
          input: sample,
        });
        assert.equal(result.state, "checking_quota");
        const answer = await until(async () => {
          const job = await f.request(user, "read", requestId);
          assert.notEqual(job.state, "interrupted");
          return job.state === "review_required" && job.answer;
        });
        assert.equal(answer, "ACK " + sample);
        return { text: answer };
      };
      const report = await runPilot({ members, host });
      assert.equal(report.runs, members * appIds.length);
      assert.equal(seen.size, report.runs);
      assert.equal(new Set(f.workers.map((w) => w.child.pid)).size, members);
      assert(report.revocation && report.offlineRecovery && report.signout);
      t.diagnostic(
        report.runs +
          " offline deliveries across " +
          appIds.length +
          " origins",
      );
    },
  );
