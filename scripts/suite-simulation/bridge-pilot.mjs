// Optional offline integration. Supply the local test driver from the calling
// project explicitly. Never import it from the server or the default test gate.
import { test } from "node:test";
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";
import { randomUUID } from "node:crypto";
import process from "node:process";
import { fixture, until } from "./fixture.mjs";

const [, , driver, count = "3"] = process.argv;
if (!driver) throw Error("Provide the path to a local offline pilot driver");
const { appIds, runPilot } = await import(pathToFileURL(resolve(driver)));
const members = Number(count);
assert(Number.isSafeInteger(members) && members >= 2);
assert(appIds.length > 0 && new Set(appIds).size === appIds.length);

for (const edition of ["core", "lite"]) {
  test(
    edition + " | browser bridge with isolated member processes",
    { timeout: 180000 },
    async (t) => {
      const task = "connection_check";
      const f = await fixture(
        t,
        edition,
        appIds.map((app) => [app, task]),
      );
      const bindings = new Map();
      const completed = new Set();
      // The pilot driver has already consumed a single-use grant. Only accept
      // its fixed, fictional connection check. No customer prompts or secrets.
      const host = async ({
        companyId,
        memberId,
        app,
        operation,
        requestId,
        payload,
      }) => {
        assert(appIds.includes(app));
        assert.equal(operation, "run");
        assert.deepEqual(payload, {
          engine: "openai-cli",
          model: "fictional-text",
          capability: "text_analysis",
          selection: "app",
          routing_revision: "pilot-v1",
          task,
          prompt: "Reply with the single word READY.",
        });
        const key = JSON.stringify([companyId, memberId]);
        if (!bindings.has(key)) {
          const u = {
            company: companyId,
            member: memberId,
            session: randomUUID(),
            app,
            method: task,
          };
          const worker = await f.begin(u);
          await f.confirm(u, worker);
          bindings.set(key, { u, worker });
        }
        const { u, worker } = bindings.get(key);
        const caller = { ...u, app };
        const before = worker.started;
        const sample = JSON.stringify([memberId, app, requestId]);
        const out = await f.request(caller, "submit", requestId, {
          model: payload.model,
          revision: payload.routing_revision,
          input: JSON.stringify({ sample, source: payload.prompt }),
        });
        assert.equal(out.state, "checking_quota");
        await until(() => worker.started === before + 1);
        await worker.signal("release");
        const answer = await until(async () => {
          const result = await f.request(caller, "read", requestId, {
            revision: payload.routing_revision,
          });
          return (
            result.state === "review_required" && JSON.parse(result.answer)
          );
        });
        assert.equal(answer.worker, worker.child.pid);
        assert.equal(answer.review, sample);
        assert.equal(answer.source, payload.prompt);
        completed.add(JSON.stringify([key, app]));
        return { text: answer.review };
      };
      const report = await runPilot({ members, host });
      assert.equal(report.runs, members * appIds.length);
      assert.equal(completed.size, report.runs);
      assert.equal(bindings.size, members);
      assert.equal(new Set(f.workers.map((w) => w.child.pid)).size, members);
      assert(report.revocation && report.offlineRecovery && report.signout);
      t.diagnostic(
        `${members} simulated members, ${appIds.length} apps, ${report.runs} deliveries`,
      );
    },
  );
}
