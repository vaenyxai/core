import test from "node:test";
import assert from "node:assert/strict";
import { createPersonalRelay, privateAddress } from "../personal.mjs";
import { personalReturnPage } from "../return.mjs";
import { finishPersonalReturn } from "../personal-ui.mjs";

const origin = "https://app.example",
  one = "https://pc.abc.ts.net",
  two = "https://pc.xyz.ts.net";
const code = "X".repeat(43),
  engine = "openai-cli";
const body = { capability: "text_analysis", task: "summary", prompt: "test" };
function fixture() {
  const rows = new Map(),
    calls = [],
    connected = new Map();
  let user = "a",
    main = "alpha",
    inject = null;
  const storeFor = (scope) => ({
    async transact(change) {
      const result = change(
        globalThis.structuredClone(rows.get(scope) ?? null),
      );
      if (result.write !== undefined)
        rows.set(scope, globalThis.structuredClone(result.write));
      return result.result;
    },
  });
  const context = () => ({
    version: 1,
    client_origin: origin,
    return_uri: origin + "/callback",
    scope: user.repeat(64),
    session_binding: "f".repeat(64),
  });
  const client = () =>
    createPersonalRelay({
      clientName: "Fixture",
      returnPath: "/callback",
      origin,
      storeFor,
      authorize: async () => context(),
      fetcher: async (url, init) => {
        const target = new globalThis.URL(url),
          path = target.pathname,
          payload = init.body ? JSON.parse(init.body) : null;
        assert.equal(init.credentials, "omit");
        assert.equal(init.redirect, "error");
        calls.push({ pc: target.origin, path, payload });
        if (inject) {
          const fn = inject;
          inject = null;
          return fn();
        }
        const scope = context().scope;
        if (path.endsWith("/exchange")) {
          const token = "synthetic-grant-" + user;
          connected.set(scope, { address: target.origin, token });
          return globalThis.Response.json({
            version: 1,
            profile_id: "profile-" + user,
            profile_name: "Example",
            key_version: 1,
            token,
            account_scope: scope,
          });
        }
        assert.equal(init.headers["x-vaenyx-account"], scope);
        assert.equal(
          init.headers.authorization,
          "Bearer " + connected.get(scope).token,
        );
        assert.equal(target.origin, connected.get(scope).address);
        if (path.endsWith("/routing"))
          return globalThis.Response.json({
            revision: "rev-" + main,
            primary: main ? { model: main, engine } : null,
            app_engine: engine,
            follows_main: true,
          });
        if (path.endsWith("/models"))
          return globalThis.Response.json({
            engines: [
              {
                engine,
                catalogue_status: "ok",
                models: [
                  {
                    id: "beta",
                    selectable: true,
                    efforts: ["medium"],
                    default_effort: "medium",
                  },
                ],
              },
            ],
          });
        if (path.endsWith("/test"))
          return globalThis.Response.json({
            status: "ok",
            requested_model: payload.model,
            effort: payload.effort,
            engine,
            capability: "text_analysis",
          });
        if (path.endsWith("/run"))
          return globalThis.Response.json({
            text: "result",
            engine,
            requested_model: payload.model,
            model: payload.model,
            routing_revision: payload.routing_revision,
            selection_source:
              payload.selection === "app" ? "app" : "app_profile",
            fallback_occurred: false,
            contract_revision: "2.2",
          });
        throw Error("unexpected call");
      },
    });
  async function pair(pc) {
    const c = await client();
    const { action, fields } = await c.start(pc + "/");
    assert.equal(fields.account_scope, context().scope);
    assert.equal(action, pc + "/v1/relay/connect/start");
    const restored = await client();
    await restored.complete({ code, state: fields.state, relay_origin: pc });
    return restored;
  }
  return {
    calls,
    rows,
    client,
    pair,
    switchTo: (v) => {
      user = v;
    },
    setMain: (v) => {
      main = v;
    },
    next: (fn) => {
      inject = fn;
    },
  };
}
test("two Mini PCs and two app accounts never share a grant, selection or revocation", async () => {
  const f = fixture(),
    a = await f.pair(one);
  assert.equal(f.calls.length, 1);
  assert.equal((await a.status()).model, "alpha");
  f.setMain("gamma");
  assert.equal((await a.run(body)).requested_model, "gamma");
  const [pick] = await a.models();
  await a.choose(pick);
  f.switchTo("b");
  await assert.rejects(a.run(body), { code: "identity_changed" });
  const b = await f.pair(one);
  assert.equal((await b.run(body)).requested_model, "gamma");
  await b.choose(pick, "search");
  assert.equal((await b.run(body, "search")).requested_model, "beta");
  assert.equal((await b.run(body)).requested_model, "gamma");
  f.switchTo("c");
  const c = await f.pair(two);
  assert.equal((await c.run(body)).requested_model, "gamma");
  assert.equal(f.calls.at(-1).pc, two);
  f.switchTo("a");
  const restored = await f.client();
  assert.equal((await restored.run(body)).requested_model, "beta");
  assert.equal(f.calls.at(-1).pc, one);
  await restored.choose(null);
  assert.equal((await restored.run(body)).requested_model, "gamma");
  await restored.disconnect();
  assert.equal((await restored.status()).connected, false);
  f.switchTo("b");
  assert.equal((await b.status()).connected, true);
  assert.equal(f.rows.size, 3);
  for (const row of f.rows.values()) {
    assert.equal(row.key.extractable, false);
    assert.doesNotMatch(JSON.stringify(row), /synthetic-grant|pc\.abc|pc\.xyz/);
  }
});
test("pending authorization checks originating PC, state and account before touching exchange", async () => {
  const f = fixture(),
    a = await f.client();
  const { fields } = await a.start(one);
  f.switchTo("b");
  await assert.rejects(
    (await f.client()).complete({
      code,
      state: fields.state,
      relay_origin: one,
    }),
    { code: "return_mismatch" },
  );
  f.switchTo("a");
  await assert.rejects(
    a.complete({ code, state: fields.state, relay_origin: two }),
    { code: "return_mismatch" },
  );
  await assert.rejects(a.complete({ code, state: code, relay_origin: one }), {
    code: "return_mismatch",
  });
  assert.equal(f.calls.length, 0);
  const node = { dataset: { code, state: fields.state, origin: one } };
  assert.equal(
    (await finishPersonalReturn(a, { getElementById: () => node })).saved,
    true,
  );
  assert.deepEqual(node.dataset, {});
  await assert.rejects(
    a.complete({ code, state: fields.state, relay_origin: one }),
    { code: "return_mismatch" },
  );
  assert.equal(f.calls.length, 1);
});
test("invalid or stale selection never changes the account or retries a job", async () => {
  const f = fixture(),
    a = await f.pair(one);
  f.next(() => globalThis.Response.json({ status: "failed" }));
  await assert.rejects(a.choose({ engine, model: "other" }), {
    code: "RELAY_MODEL_TEST_REQUIRED",
  });
  assert.equal((await a.status()).follows, true);
  await assert.rejects(a.run({ ...body, model: "override" }), {
    code: "invalid_request",
  });
  f.setMain(null);
  await assert.rejects(a.run(body), { code: "RELAY_ROUTING_REQUIRED" });
  f.setMain("alpha");
  f.next(() => {
    f.switchTo("b");
    return globalThis.Response.json({});
  });
  await assert.rejects(a.run(body), { code: "connection_changed" });
  assert.equal(f.calls.filter((c) => c.path.endsWith("/run")).length, 0);
  f.switchTo("a");
  f.next(() => {
    f.next(() => globalThis.Response.json({ fallback_occurred: true }));
    return globalThis.Response.json({
      revision: "rev",
      primary: { model: "alpha", engine },
      app_engine: engine,
      follows_main: true,
    });
  });
  await assert.rejects(a.run(body), {
    code: "response_binding_mismatch",
    unknown: true,
  });
  assert.equal(f.calls.filter((c) => c.path.endsWith("/run")).length, 1);
});
test("callback page admits only private address shapes, POST and fixed same-origin assets", async () => {
  for (const value of [
    "http://pc.abc.ts.net",
    "https://app.example",
    one + "/?key=x",
    one + ".bad",
    one + ":3000",
  ])
    assert.throws(() => privateAddress(value));
  const request = (pc = one) =>
    new globalThis.Request(origin + "/callback", {
      method: "POST",
      headers: {
        origin: pc,
        "content-type": "application/x-www-form-urlencoded",
      },
      body: "code=" + code + "&state=" + code,
    });
  const opts = {
    origin,
    returnPath: "/callback",
    modulePath: "/ui/return.mjs",
  };
  const res = await personalReturnPage(request(), opts);
  assert.equal(res.headers.get("cache-control"), "no-store");
  assert.match(await res.text(), /data-origin="https:\/\/pc\.abc\.ts\.net"/);
  assert.equal((await personalReturnPage(request(origin), opts)).status, 400);
  assert.equal(
    (
      await personalReturnPage(request(), {
        ...opts,
        modulePath: "//evil.test/a.js",
      })
    ).status,
    400,
  );
});
