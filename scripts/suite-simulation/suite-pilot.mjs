import { randomUUID } from "node:crypto";
import { pathToFileURL } from "node:url";
import process from "node:process";
import assert from "node:assert/strict";
import { rehearsal } from "./issuer.mjs";
import { fixture } from "./fixture.mjs";
import { planSettings } from "../../lite/codex-pipe.mjs";
import { setTimeout as sleep } from "node:timers/promises";

function mockLaunch() {
  const c = {
    features: { code_mode: { enabled: false } },
    permissions: {
      "vaenyx-isolated": {
        network: { enabled: false },
        filesystem: { ":workspace_roots": "read" },
      },
    },
  };
  for (const f of planSettings()) {
    const [k, v] = f.split("=");
    if (k.startsWith("features.") && !k.includes("code_mode"))
      c.features[k.slice(9)] = false;
    if (!k.includes(".") && k !== "mcp_servers") c[k] = JSON.parse(v);
  }
  let listener;
  return {
    close() {},
    notify() {},
    listen(fn) {
      listener = fn;
    },
    async call(m, p) {
      if (m === "initialize") return {};
      if (m === "config/read") return { config: c };
      if (m === "mcpServerStatus/list") return { data: [] };
      if (m === "thread/start")
        return {
          ...p,
          activePermissionProfile: { id: p.permissions },
          thread: { id: randomUUID(), ephemeral: true },
          sandbox: { type: "readOnly", networkAccess: false },
        };
      if (m === "turn/start") {
        const turnId = randomUUID(),
          threadId = p.threadId;
        const output = p.input[0].text.includes("MAIL_DATA_JSON")
          ? [
              {
                id: "selected-mail",
                text: "Sample",
                intent: "ack",
                mailType: "request",
                recommendedAction: "review",
                risk: "unknown",
                confidence: 0.9,
                needsFollowUp: false,
                replyExpected: true,
              },
            ]
          : { kind: "request", risk: "low", reply: "Test only" };
        listener({
          method: "item/completed",
          params: {
            turnId,
            threadId,
            item: {
              type: "agentMessage",
              text: p.input[0].text.startsWith("Reply with exactly ")
                ? p.input[0].text.slice(19)
                : p.input[0].text.includes('"ready"')
                  ? '{"ready":true}'
                  : JSON.stringify(output),
            },
          },
        });
        listener({
          method: "turn/completed",
          params: { threadId, turn: { id: turnId, status: "completed" } },
        });
        return { turn: { id: turnId } };
      }
      throw Error("unexpected");
    },
  };
}

export async function createHost(opts) {
  const fetch=globalThis.fetch;
  const base = opts.edition === "core" ? "../../" : "../../lite/dist/";
  const { createSuiteHost } = await import(
    base + "packages/suite-host/suite.mjs"
  );
  const { startLocalPlan } = await import(
    base + "packages/suite-host/plan-login.mjs"
  );
  const attempts = new Map(),
    after = [];
  const suite = createSuiteHost({
    ...opts,
    version: "test",
    store: {
      hostId: "urn:uuid:" + randomUUID(),
      bind: () => true,
      prior: () => undefined,
    },
    launch: mockLaunch,
    start: async (o) => {
      const a = await rehearsal(startLocalPlan, {
        ...o, change: { catalogue: opts.catalogue },
      });
      attempts.set(a.url, a);
      return a;
    },
  });
  const { url } = await fixture(
    { after: (f) => after.push(f) },
    opts.edition,
    null,
    () => ({ host: { close() {} }, suite }),
  );
  const endpoint = url + "/v1/work/plan";
  const headers = {
    origin: opts.suiteOrigin,
    "content-type": "application/json",
  };
  const check = await fetch(endpoint, {
    method: "OPTIONS",
    headers: {
      origin: opts.suiteOrigin,
      "access-control-request-method": "POST",
      "access-control-request-headers": "content-type",
    },
  });
  assert.equal(check.status, 204);
  assert.equal(
    check.headers.get("access-control-allow-origin"),
    opts.suiteOrigin,
  );
  for (const extra of [
    { origin: "https://other.invalid" },
    { cookie: "x=y" },
    { "x-forwarded-for": "127.0.0.1" },
    { authorization: "Bearer invalid" },
  ]) {
    const res = await fetch(endpoint, {
      method: "POST",
      headers: { ...headers, ...extra },
      body: "{}",
    });
    assert.equal(res.status, 403);
    assert(!res.headers.get("access-control-allow-origin"));
  }
  return {
    async invoke(msg) {
      const res = await fetch(endpoint, {
        method: "POST",
        headers,
        body: JSON.stringify(msg),
      });
      if (!res.ok) throw Error("Rejected " + msg.operation);
      const data = await res.json();
      assert(
        !/access_token|Bearer |lease|subject|registration/.test(
          JSON.stringify(data),
        ),
      );
      return data;
    },
    async approve(url) {
      const origin = new URL(url).origin;
      const get = () => fetch(url, { redirect: "manual" });
      assert.equal((await fetch(origin)).status, 403);
      const first = await get();
      assert.equal(first.status, 303);
      assert.equal((await get()).status, 403);
      const res = await fetch(origin + "/connect", {
        method: "POST",
        headers: {
          origin,
          cookie: first.headers.get("set-cookie").split(";")[0],
        },
        redirect: "manual",
      });
      assert.equal(res.status, 303);
      const a = attempts.get(res.headers.get("location"));
      assert(a);
      assert.equal(
        (await fetch(a.callback, { redirect: "manual" })).status,
        303,
      );
      await sleep(30);
    },
    async close() {
      suite.close();
      for (const f of after) await f();
    },
  };
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const { runWorkPilot } = await import(pathToFileURL(process.argv[2]));
  for (const edition of ["core", "lite"])
    globalThis.console.log(
      await runWorkPilot({ members: 3, edition, createHost }),
    );
}
