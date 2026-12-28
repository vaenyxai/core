// Test adapter for UI drivers. Run in a separate Node process so a browser
// harness cannot accidentally intercept the local callback or host requests.
import { fork } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { fileURLToPath } from "node:url";
import process from "node:process";
import assert from "node:assert/strict";

let batch = [];
const size = Number(process.env.VAENYX_OFFLINE_GROUP_SIZE || 1);
export async function probe({ company, member, mobile, model }) {
  assert(
    [company, member].every(
      (id) => typeof id === "string" && /^[\w-]{1,96}$/.test(id),
    ),
  );
  assert(typeof mobile === "boolean" && model === "fictional-text");
  assert(Number.isSafeInteger(size) && size >= 1 && size <= 12);
  return new Promise((resolve, reject) => {
    const record = {
      person: { company, member, mobile, model },
      resolve,
      reject,
    };
    record.timer = setTimeout(() => {
      batch = batch.filter((b) => b !== record);
      reject(Error("Incomplete UI cohort"));
    }, 20000);
    batch.push(record);
    if (batch.length !== size) return;
    const ready = batch;
    batch = [];
    for (const item of ready) clearTimeout(item.timer);
    run(ready.map((b) => b.person)).then(
      () => ready.forEach((b) => b.resolve(true)),
      (err) => ready.forEach((b) => b.reject(err)),
    );
  });
}
async function run(cohort) {
  assert.equal(new Set(cohort.map((x) => x.company)).size, 1);
  assert.equal(new Set(cohort.map((x) => x.member)).size, size);
  const child = fork(fileURLToPath(import.meta.url), [], {
    execArgv: [],
    windowsHide: true,
    timeout: 45000,
    env: {
      SystemRoot: process.env.SystemRoot,
      TEMP: process.env.TEMP,
      TMP: process.env.TMP,
      VAENYX_TEST_CODEX_EXE: process.env.VAENYX_TEST_CODEX_EXE,
      NODE_ENV: "test",
    },
  });
  const closed = once(child, "close");
  child.send(cohort);
  const [code] = await closed;
  assert.equal(code, 0);
  return true;
}

if (import.meta.main && process.send && process.env.NODE_ENV === "test") {
  const [people] = await once(process, "message");
  process.disconnect();
  const { test } = await import("node:test");
  const { offline } = await import("./app-server.mjs");
  const { until } = await import("./fixture.mjs");
  for (const edition of ["core", "lite"])
    test(
      edition +
        " | " +
        people.map((p) => (p.mobile ? "mobile" : "desktop")).join("+") +
        " UI, real App Server, synthetic identity and model",
      async (t) => {
        const { f, seen } = await offline(t, edition, people.length, [
          ["mail", "reply"],
        ]);
        await Promise.all(
          people.map(async ({ company, member, model }) => {
            const user = {
              company,
              member,
              session: randomUUID(),
              app: "mail",
              method: "reply",
            };
            await f.begin(user);
            assert.equal(
              (await f.request(user, "confirm", undefined, { model })).state,
              "ready",
            );
            const w = f.workers.find((w) => w.generation === user.generation);
            const job = randomUUID();
            w.sample = "Synthetic reply check " + job;
            assert.equal(
              (await f.request(user, "submit", job, { model, input: w.sample }))
                .state,
              "checking_quota",
            );
            const result = await until(async () => {
              const r = await f.request(user, "read", job);
              assert.notEqual(r.state, "interrupted");
              return r.state === "review_required" && r.answer;
            });
            assert.equal(result, "ACK " + w.sample);
            assert.equal(seen.size, people.length);
            assert.equal(
              (await f.request(user, "disconnect")).state,
              "disconnected",
            );
          }),
        );
        assert.equal(
          new Set(f.workers.map((w) => w.child.pid)).size,
          people.length,
        );
      },
    );
}
