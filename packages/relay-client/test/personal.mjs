import test from "node:test";
import assert from "node:assert/strict";
import { createPersonalRelay, privateAddress } from "../personal.mjs";
import { personalReturnPage } from "../return.mjs";
import { finishPersonalReturn } from "../personal-ui.mjs";
import { computerNumber, computerAddress } from "../computer-number.mjs";

const origin = "https://app.example",
  one = "https://pc.abc.ts.net",
  two = "https://pc.xyz.ts.net";
const code = "X".repeat(43),
  engine = "openai-cli";
const body = { capability: "text_analysis", task: "summary", prompt: "test" };
function fixture(jobs) {
  const rows = new Map(),
    calls = [],
    connected = new Map();
  let user = "a",
    main = "alpha",
    additional = [],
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
      jobs,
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
        calls.push({ pc: target.origin, path, payload, query: target.search });
        if (inject) {
          const fn = inject;
          inject = null;
          return fn(init);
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
              ...additional,
            ],
          });
        if (path.endsWith("/test"))
          return globalThis.Response.json({
            status: "ok",
            requested_model: payload.model,
            effort: payload.effort,
            engine: payload.engine,
            capability: payload.capability,
            verified_at: "2026-12-01T01:02:03.000Z",
          });
        if (path.endsWith("/run"))
          return globalThis.Response.json({
            text: "result",
            engine: payload.engine,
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
    setAdditional: (v) => { additional = v; },
    setMain: (v) => {
      main = v;
    },
    next: (fn) => {
      inject = fn;
    },
  };
}
test("a saved access probe only checks the paired origin anonymously, and expires on account change", async () => {
  const f = fixture();
  const app = await f.pair(one);
  const probe = await app.accessProbe();
  const before = f.calls.length;
  f.next(init => {
    assert.equal(init.headers, undefined);
    assert.equal(init.method, "GET");
    assert.equal(init.referrerPolicy, "no-referrer");
    assert.equal(init.cache, "no-store");
    return globalThis.Response.json({ error: "RELAY_PROFILE_REQUIRED" }, { status: 401 });
  });
  assert.equal(await probe(), undefined);
  assert.deepEqual(f.calls.slice(before), [{ pc: one, path: "/v1/relay/profile", payload: null, query: "" }]);
  assert.equal((await app.status()).connected, true);
  f.next(() => {
    f.switchTo("b");
    return globalThis.Response.json({ error: "RELAY_PROFILE_REQUIRED" }, { status: 401 });
  });
  await assert.rejects(probe(), { code: "identity_changed" });
  const last = f.calls.length;
  await assert.rejects(probe(), { code: "identity_changed" });
  assert.equal(f.calls.length, last);
});

test("disconnect invalidates an in-memory VPN comparison", async () => {
  const f = fixture();
  const app = await f.pair(one);
  const probe = await app.accessProbe();
  await app.disconnect();
  const last = f.calls.length;
  await assert.rejects(probe(), { code: "connection_changed" });
  await assert.rejects(app.accessProbe(), { code: "unconfigured" });
  assert.equal(f.calls.length, last);
});

test("one existing connection refreshes provider choices and keeps the other task on its original model", async () => {
  const f = fixture([
    { id: "classify", label: "Classify", capability: "text_analysis" },
    { id: "draft", label: "Draft", capability: "structured_output" },
  ]);
  const app = await f.pair(one);
  await app.choose({ engine, model: "beta" }, "classify");
  assert.deepEqual((await app.models("draft")).map(x => x.model), ["beta"]);
  f.setAdditional([
    { engine: "api-anthropic", provider: "anthropic", provider_name: "Anthropic",
      connection_kind: "api", catalogue_status: "ok", capabilities: ["structured_output"],
      models: [{ id: "synthetic-sonnet", selectable: true }] },
    { engine: "api-local", provider: "local", provider_name: "Local Models",
      connection_kind: "local", catalogue_status: "ok", capabilities: ["text_analysis"],
      models: [{ id: "synthetic-local", selectable: true }] },
  ]);
  const menu = await app.models("draft");
  assert.equal(f.calls.filter(x => x.path.endsWith("/models")).at(-1).query,
    "?refresh=1&providers=all");
  const newChoice = menu.find(x => x.model === "synthetic-sonnet");
  assert.equal(newChoice.providerName, "Anthropic");
  assert.equal(menu.find(x => x.kind === "local").selectable, false);
  const tested = await app.test(newChoice, "draft");
  assert.equal((await app.status("draft")).model, "alpha");
  await tested.apply();
  assert.equal((await app.status("classify")).model, "beta");
  const draft = await app.run({ task: "draft", capability: "structured_output", prompt: "Synthetic draft" });
  assert.equal(draft.engine, "api-anthropic");
  assert.equal(draft.model, "synthetic-sonnet");
  assert.equal(f.calls.filter(x => x.path.endsWith("/exchange")).length, 1);
});

test("the picker reads the older catalogue when Core has no multi-provider opt-in", async () => {
  const f = fixture();
  const app = await f.pair(one);
  f.next(() => globalThis.Response.json({error: "Unsupported query"}, {status: 400}));
  assert.deepEqual((await app.models()).map(row => row.model), ["beta"]);
  assert.deepEqual(f.calls.filter(x => x.path.endsWith("/models")).map(x => x.query),
    ["?refresh=1&providers=all", "?refresh=1"]);
});

test("numbers are checked locally, never credentials or online lookups", async () => {
  const pc = "https://pc.tail001abc.ts.net";
  assert.equal(computerNumber(pc), "40281745223");
  for (const name of [
    one,
    two,
    pc,
    "https://vaenyx-home.tail00001.ts.net",
    "https://desk-4.cat-fox.ts.net",
    "https://" + "a".repeat(63) + "." + "x".repeat(63) + ".ts.net",
  ]) {
    for (const port of ["", ":8443", ":10000"]) {
      const address = name + port,
        key = computerNumber(address);
      assert.match(key, /^[0-9]+$/);
      assert.equal(computerAddress(key.match(/.{1,4}/g).join(" ")), address);
      assert.equal(
        computerAddress(key.slice(0, -1) + (key.endsWith("0") ? "1" : "0")),
        null,
      );
    }
  }
  for (const bad of [
    pc + "#x",
    pc + ":3000",
    pc + ".invalid",
    "http://pc.a.ts.net",
    origin,
  ])
    assert.equal(computerNumber(bad), null);
  const f = fixture(),
    c = await f.client();
  for (const bad of ["4028 1745 224", "0", "1".repeat(400)])
    assert.throws(() => c.start(bad), { code: "invalid_computer_number" });
  const initial = await c.start("4028 1745 223");
  assert.equal(initial.action, pc + "/v1/relay/connect/start");
  assert.equal((await c.status()).connected, false);
  assert.equal(f.calls.length, 0);
  await c.cancel();
});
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
test("two text jobs have separate choices, independent of the App and PC defaults", async () => {
  const f = fixture([
    { id: "draft", label: "Draft" },
    { id: "sort", label: "Sort" },
    { id: "read", label: "Read", capability: "document_analysis" },
  ]);
  const a = await f.pair(one),
    [beta] = await a.models();
  const probe = await a.test(beta, "draft");
  assert.equal((await a.status("draft")).model, "alpha");
  await probe.apply();
  assert.equal(
    (await a.run({ ...body, task: "draft" })).requested_model,
    "beta",
  );
  await assert.rejects(a.run({ ...body, task: "drat" }), {
    code: "invalid_job",
  });
  assert.equal((await a.run(body, "draft")).requested_model, "beta");
  assert.equal((await a.run(body, "sort")).requested_model, "alpha");
  await a.choose({ ...beta, model: "delta" });
  f.setMain("gamma");
  const reload = await f.client();
  assert.deepEqual(
    (await reload.status()).jobs.map((row) => [row.id, row.model, row.source]),
    [
      ["default", "delta", "choice"],
      ["draft", "beta", "choice"],
      ["sort", "delta", "app"],
      ["read", "delta", "app"],
    ],
  );
  await reload.choose(null, "draft");
  assert.equal((await reload.status("draft")).model, "delta");
  await reload.choose(null);
  assert.equal((await reload.status("draft")).model, "gamma");
  await reload.choose(beta, "read");
  assert.equal(f.calls.at(-1).payload.capability, "document_analysis");
  await assert.rejects(reload.run(body, "read"), {
    code: "job_capability_mismatch",
  });
  await assert.rejects(reload.run(body, "typo"), { code: "invalid_job" });
  const current = await reload.test(beta, "sort");
  await reload.choose(null, "read");
  await assert.rejects(current.apply(), { code: "connection_changed" });
  assert.equal((await reload.status("sort")).model, "gamma");
});
test("testing an inherited job preserves following, errors, and session binding", async () => {
  const f = fixture([{ id: "read", label: "Read", capability: "reading" }]);
  const c = await f.pair(one);
  const [beta] = await c.models();
  await c.choose(beta);
  const original = await c.status("read");
  assert.equal(original.lastTest, null);
  await c.test(original, "read");
  const restored = await f.client();
  assert.equal((await restored.status("read")).lastTest.ok, true);
  assert.equal((await restored.status("read")).source, "app");
  f.next(() =>
    globalThis.Response.json({
      status: "failed",
      engine,
      requested_model: "beta",
      capability: "document_analysis",
      unavailable_reason: "DOCUMENT_PROBE_FAILED",
      verified_at: "2026-12-01T00:00:00Z",
    }),
  );
  await assert.rejects(restored.test(original, "read"), {
    code: "RELAY_MODEL_TEST_REQUIRED",
  });
  assert.equal(
    (await c.status("read")).lastTest.reason,
    "DOCUMENT_PROBE_FAILED",
  );
  await c.choose(null);
  assert.equal((await c.status("read")).lastTest, null);
  assert.equal((await c.status("read")).model, "alpha");
  const proof = await c.test(beta, "read");
  f.switchTo("b");
  await assert.rejects(proof.apply(), { code: "identity_changed" });
});
test("job IDs and cross-capability proof mismatches fail closed", async () => {
  await assert.rejects(
    fixture([{ id: "default", label: "Override" }]).client(),
    { code: "invalid_job" },
  );
  await assert.rejects(
    fixture([
      { id: "x", label: "One" },
      { id: "x", label: "Two" },
    ]).client(),
    { code: "invalid_job" },
  );
  const f = fixture([{ id: "web", label: "Web", capability: "web_search" }]),
    c = await f.pair(one);
  const [pick] = await c.models();
  f.next(() =>
    globalThis.Response.json({
      engine,
      requested_model: "beta",
      status: "ok",
      effort: "medium",
      capability: "text_analysis",
    }),
  );
  await assert.rejects(c.choose(pick, "web"), {
    code: "RELAY_MODEL_TEST_REQUIRED",
  });
  assert.equal((await c.status("web")).model, "alpha");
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

test("a single-use code binds the right site and account without navigation", async () => {
  const f = fixture(), c = await f.client();
  const { digest } = await import("../protocol.mjs");
  const pairCode = ["VX2",globalThis.btoa(one).replace(/=+$/, "").replaceAll("+","-").replaceAll("/","_"),(await digest(origin)).slice(0,16),code].join(".");
  await assert.rejects(c.pair(pairCode.replace(pairCode.split(".")[2],"f".repeat(16))),{code:"wrong_pair_app"});
  await assert.rejects(c.pair("invalid"),{code:"invalid_pair_code"});
  assert.equal(f.calls.length,0);
  const reply = () => globalThis.Response.json({version:1, profile_id:"new",profile_name:"Example",key_version:1,account_scope:"a".repeat(64),token:"vaenyx_app_"+"x".repeat(43)});
  f.next(reply);
  await c.pair(pairCode.replace(pairCode.split(".")[2],"0".repeat(16)));
  assert.deepEqual(f.calls,[{pc:one,path:"/v1/relay/pair",query:"",payload:{version:2,code,account_scope:"a".repeat(64)}}]);
  f.next(()=>{f.switchTo("b");return reply();});
  await assert.rejects(c.pair(pairCode),{code:"identity_changed"});
});
