import { test } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { startLite } from "./server.mjs";
import { sessions } from "./sessions.mjs";
import { requestLite } from "./client.mjs";
import { connect, SEARCH, TEXT } from "./adapters.mjs";

test("work page visible only to the paired local Lite owner", async (t) => {
  let code;
  const suite = { suiteOrigin: "https://team.invalid", invoke: assert.fail, close() {} };
  const { server } = startLite({ port: 0, suite, showCode: value => { code = value; } });
  t.after(() => server.close());
  await once(server, "listening");
  const origin = "http://127.0.0.1:" + server.address().port;
  const post = async (path, body, extra) => {
    const res = await globalThis.fetch(origin + path, {
      method: "POST",
      headers: { origin, "content-type": "application/json", ...extra },
      body: JSON.stringify(body),
    });
    assert.equal(res.headers.get("cache-control"), "no-store");
    return res.json();
  };
  const list = { action: "list" };
  assert.equal((await post("/manage", list)).error, "unauthorized");
  await post("/pair", { action: "ready" });
  const { token } = await post("/pair", { code });
  const auth = { authorization: "Bearer " + token };
  const result = await post("/manage", list, auth);
  assert.deepEqual(result.work, { site: suite.suiteOrigin + "/#ai" });
  assert.equal((await post("/manage", list, { ...auth, via: "proxy" })).work, null);
  assert.equal((await post("/manage", list, { ...auth, origin: suite.suiteOrigin })).error, "unauthorized");
});

test("local Lite HTTP, one-time approval, scope and expiry", async (t) => {
  let now = Date.now(),
    invoked = 0;
  const local = async (url, init) => {
    assert.equal(init.redirect, "error");
    if (url === "http://127.0.0.1:11434/v1/models")
      return globalThis.Response.json({ data: [{ id: "small" }] });
    assert.equal(url, "http://127.0.0.1:11434/v1/chat/completions");
    invoked++;
    return globalThis.Response.json({
      model: "small",
      choices: [{ finish_reason: "stop", message: { content: "OK" } }],
    });
  };
  let shownCode;
  const { server } = startLite({
    showCode: (value) => {
      shownCode = value;
    },
    port: 0,
    version: "0.4.14.18-dev",
    now: () => now,
    fetcher: local,
  });
  t.after(() => server.close());
  await once(server, "listening");
  const addr = "http://127.0.0.1:" + server.address().port;
  const a = "https://alpha.example",
    b = "https://beta.example";
  const json = async (path, origin, token, body) => {
    const res = await globalThis.fetch(addr + path, {
      method: body ? "POST" : "GET",
      headers: {
        "content-type": "application/json",
        origin,
        authorization: "Bearer " + token,
      },
      body: JSON.stringify(body),
    });
    return res.json();
  };
  const pair = (body) => json("/pair", addr, "", body);
  assert.equal(
    (await json("/pair", a, "", { action: "ready" })).error,
    "local_only",
  );
  assert.equal(shownCode, undefined);
  assert.deepEqual(await pair({ action: "ready" }), { expires: now + 180000 });
  const original = shownCode;
  assert.match(original, /^\d{8}$/);
  assert.equal(
    (await json("/manage", addr, original, { action: "list" })).error,
    "unauthorized",
  );
  const first = (await pair({ code: original })).token;
  assert.match(first, /^[A-Za-z0-9_-]{43}$/);
  assert.equal((await pair({ code: original })).error, "new_code");
  assert.notEqual(shownCode, original);
  for (let i = 1; i <= 4; i++) {
    assert.equal((await pair({ code: original })).error, "incorrect_code");
    await pair({ action: "ready" });
  }
  assert.deepEqual(await pair({ code: original }), { retryAfter: 60 });
  assert.deepEqual(await pair({ code: shownCode }), { retryAfter: 60 });
  now += 60000;
  await pair({ action: "ready" });
  const expired = shownCode;
  now += 180000;
  assert.equal((await pair({ code: expired })).error, "new_code");
  const admin = (await pair({ code: shownCode })).token;
  assert.notEqual(admin, first);
  assert.equal(
    (await json("/manage", addr, first, { action: "list" })).error,
    "unauthorized",
  );
  assert.deepEqual(await json("/health", a), { status: "ok" });
  assert.deepEqual(await json("/v1/companion", a), {
    product: "Vaenyx",
    edition: "lite",
    version: "0.4.14.18-dev",
  });
  assert.equal(
    (await json("/manage", b, admin, { action: "list" })).error,
    "unauthorized",
  );
  let claim, grant;
  const pending = await requestLite(TEXT, {
    fetcher: async (url, init) => {
      const response = await globalThis.fetch(
        url.replace("http://127.0.0.1:3196", addr),
        { ...init, headers: { ...init.headers, origin: a } },
      );
      if (url.endsWith("/start")) claim = await response.clone().json();
      if (url.endsWith("/claim")) grant = await response.clone().json();
      return response;
    },
  });
  const manage = (body) =>
    json("/manage", addr, admin, { id: pending.id, ...body });
  assert.equal(await pending.claim(), null);
  const source = { action: "connect", kind: "local", port: 11434, key: "" };
  assert.equal(
    (await manage({ ...source, port: 80 })).error,
    "invalid_request",
  );
  assert.deepEqual((await manage(source)).items[0].models, ["small"]);
  assert.equal(
    (await manage({ action: "approve", model: "small" })).error,
    "test_required",
  );
  const probe = (await manage({ action: "test", model: "small" })).items[0]
    .test;
  assert.equal(probe.ok, true);
  assert.equal(
    (
      await manage({
        action: "approve",
        model: "small",
        proof: probe.proof,
        testedAt: probe.at,
      })
    ).items[0].connected,
    true,
  );
  assert.equal(
    (await json("/v1/lite/claim", b, "", claim)).error,
    "unauthorized",
  );
  const client = await pending.waitForApproval();
  assert.equal(
    (await json("/v1/lite/claim", a, "", claim)).error,
    "unauthorized",
  );
  assert.equal(
    (await json("/v1/ai/health", b, grant.token)).error,
    "unauthorized",
  );
  assert.equal(
    (
      await json("/v1/ai/run", a, grant.token, {
        capability: SEARCH,
        selection: "configured",
      })
    ).error,
    "RELAY_CAPABILITY_NOT_GRANTED",
  );
  assert.equal((await client.run("Hello")).text, "OK");
  assert.equal((await client.health()).remaining, 9);
  now += 600001;
  await assert.rejects(client.run("Hello"), /unauthorized/);
  assert.equal(invoked, 2);
  const saved = await manage({ action: "list" });
  assert.equal(saved.saved.length, 1);
  assert.equal(saved.saved[0].model, "small");
  assert.equal(saved.saved[0].origin, a);
  const other = await json("/v1/lite/start", b, "", { capability: TEXT });
  const web = await json("/v1/lite/start", a, "", { capability: SEARCH });
  const renew = await json("/v1/lite/start", a, "", { capability: TEXT });
  const items = (await manage({ action: "list" })).items;
  assert.equal(items.find((item) => item.id === other.id).models, undefined);
  assert.equal(items.find((item) => item.id === web.id).models, undefined);
  assert.deepEqual(items.find((item) => item.id === renew.id).models, [
    "small",
  ]);
  assert.deepEqual(await json("/v1/lite/claim", a, "", renew), {
    pending: true,
  });
  await manage({
    id: renew.id,
    action: "approve",
    model: "small",
    proof: probe.proof,
    testedAt: probe.at,
  });
  const refreshed = await json("/v1/lite/claim", a, "", renew);
  assert.notEqual(refreshed.token, grant.token);
  assert.equal((await json("/v1/ai/health", a, refreshed.token)).remaining, 10);
  await manage({ id: renew.id, action: "revoke" });
  assert.equal(
    (await json("/v1/ai/health", a, refreshed.token)).error,
    "unauthorized",
  );
  const empty = await json("/v1/lite/start", a, "", { capability: TEXT });
  assert.equal(
    (await manage({ action: "list" })).items.find(
      (item) => item.id === empty.id,
    ).models,
    undefined,
  );
  now += 1800000;
  assert.equal((await manage({ action: "list" })).error, "unauthorized");
});

test("subscription route cannot silently select paid API or a different model", async () => {
  const draft = {
    kind: "relay",
    key: "not-a-real-secret",
    address: "https://my-home.me.ts.net",
    capability: TEXT,
  };
  let engine = "api-openai";
  const fetcher = async (url) =>
    globalThis.Response.json(
      url.endsWith("/profile")
        ? {
            configured_selection: true,
            mode: "dedicated",
            engines: [{ id: engine, connected: true }],
          }
        : url.endsWith("/routing")
          ? { primary: { model: "m", engine }, revision: "r" }
          : {
              text: "wrong",
              model: "other",
              requested_model: "m",
              engine,
              fallback_occurred: false,
              routing_revision: "r",
              selection_source: "app_profile",
              contract_revision: "2.3",
            },
    );
  await assert.rejects(connect(draft, fetcher), /subscription_required/);
  engine = "openai-cli";
  const route = await connect(draft, fetcher);
  await assert.rejects(
    route.execute("m", "Hello"),
    /response_binding_mismatch/,
  );
  await assert.rejects(
    connect({ ...draft, address: "https://unrelated.example" }, fetcher),
  );
});
test("search needs actual structured sources from the approved provider", async () => {
  let evidence = false;
  const route = await connect(
    {
      kind: "api",
      provider: "openai",
      key: "not-a-real-secret",
      capability: SEARCH,
    },
    async (url) =>
      globalThis.Response.json(
        url.endsWith("/models")
          ? { data: [{ id: "demo" }] }
          : {
              model: "demo",
              output: [
                {
                  content: [
                    { type: "output_text", text: "https://www.w3.org/" },
                  ],
                },
                ...(evidence
                  ? [
                      {
                        type: "web_search_call",
                        action: { sources: [{ url: "https://www.w3.org/" }] },
                      },
                    ]
                  : []),
              ],
            },
      ),
  );
  await assert.rejects(
    route.execute("demo", "W3C"),
    /RELAY_VERIFIABLE_SOURCES_REQUIRED/,
  );
  evidence = true;
  assert.deepEqual((await route.execute("demo", "W3C")).citations, [
    "https://www.w3.org/",
  ]);
});
function scenario() {
  let now = 1000,
    reply = "OK",
    model = "mini";
  const app = "https://app.example";
  const api = sessions({
    now: () => now,
    fetcher: async (url) =>
      globalThis.Response.json(
        url.endsWith("/models")
          ? { data: [{ id: "mini" }] }
          : {
              model,
              choices: [{ finish_reason: "stop", message: { content: reply } }],
            },
      ),
  });
  const start = () => api.start(app, { capability: TEXT });
  const pending = start();
  const manage = (body) => api.manage({ id: pending.id, ...body });
  const refresh = (port = 11434) =>
    manage({ action: "connect", kind: "local", port, key: "" });
  const probe = async () => {
    await manage({ action: "test", model: "mini" });
    const { proof, at } = api.list().items[0].test;
    return { action: "approve", model: "mini", proof, testedAt: at };
  };
  return {
    api,
    app,
    pending,
    start,
    manage,
    refresh,
    probe,
    tick: (ms) => {
      now += ms;
    },
    fail: () => {
      reply = "unverified";
    },
    switchModel: () => {
      model = "different";
    },
  };
}
test("failed reconnect and failed re-test both remove the previous proof", async () => {
  const s = scenario();
  await s.refresh();
  const first = await s.probe();
  await assert.rejects(s.refresh(80), /invalid_request/);
  assert.equal(s.api.list().items[0].test, null);
  await assert.rejects(s.manage(first), /model_required/);
  await s.refresh();
  const second = await s.probe();
  assert.equal(second.testedAt, first.testedAt);
  assert.notEqual(first.proof, second.proof);
  await assert.rejects(s.manage(first), /test_required/);
  s.fail();
  await assert.rejects(s.probe(), /test_failed/);
  await assert.rejects(s.manage(second), /test_required/);
});
test("unclaimed approvals do not remember credentials", async () => {
  const s = scenario();
  await s.refresh();
  await s.manage(await s.probe());
  s.tick(60001);
  assert.throws(() => s.api.claim(s.app, s.pending), /expired/);
  assert.equal(s.api.list().saved.length, 0);
  s.start();
  assert.equal(s.api.list().items[0].models, undefined);
});
test("model mismatch removes both live access and the saved connection", async () => {
  const s = scenario();
  await s.refresh();
  await s.manage(await s.probe());
  const grant = s.api.claim(s.app, s.pending);
  s.switchModel();
  await assert.rejects(
    s.api.request(s.app, grant.token, "/v1/ai/run", {
      selection: "configured",
      capability: TEXT,
      routing_revision: grant.routing_revision,
      prompt: "Test",
    }),
    /response_binding_mismatch/,
  );
  await assert.rejects(
    s.api.request(s.app, grant.token, "/v1/ai/health"),
    /unauthorized/,
  );
  assert.equal(s.api.list().saved.length, 0);
  s.start();
  assert.equal(s.api.list().items[0].test, undefined);
});
