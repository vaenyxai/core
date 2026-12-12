import { test } from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { phoneAccess } from "./phone.mjs";
import { preflight, exactRoute } from "./phone-network.mjs";
import { read } from "./server.mjs";
import { sessions } from "./sessions.mjs";
import { phoneSession } from "../app/src/phone.mjs";

const dns = "desktop.sample.ts.net",
  host = dns + ":8443",
  ip = "100.101.102.103";
const login = "owner@example.invalid";
const route = {
  TCP: { 8443: { HTTPS: true } },
  Web: { [host]: { Handlers: { "/": { Proxy: "http://127.0.0.1:3195" } } } },
};
const foreground = { Foreground: { one: route } };
const headers = {
  "content-type": "application/json",
  "x-forwarded-for": ip,
  "x-forwarded-proto": "https",
  "x-forwarded-host": host,
  "tailscale-user-login": login,
  "x-vaenyx-companion": "1",
};
const info = { product: "Vaenyx", edition: "lite", version: "0.0.0.0-dev" };
function fixture() {
  const child = new EventEmitter();
  child.kill = () => {
    child.killed = true;
  };
  const calls = [];
  const self = {
    Self: { DNSName: dns + ".", UserID: 57, Online: true },
    BackendState: "Running",
    User: { 57: { LoginName: login } },
    CertDomains: [dns],
  };
  const phone = {
    Node: {
      ID: 33,
      User: 57,
      Addresses: [ip + "/32"],
      Name: "phone.sample.ts.net.",
    },
    UserProfile: { ID: 57, LoginName: login },
  };
  const agent = {
    config: {
      TCP: { 443: { HTTPS: true } },
      AllowFunnel: { "desktop.sample.ts.net:443": true },
    },
    json: async (args) => {
      calls.push(args);
      if (args[0] === "status") return self;
      if (args[0] === "whois") {
        assert.equal(args[2], ip);
        return phone;
      }
      assert.deepEqual(args, ["serve", "status", "--json"]);
      return agent.config;
    },
    serve(args) {
      assert.deepEqual(args, [
        "serve",
        "--https=8443",
        "http://127.0.0.1:3195",
      ]);
      calls.push(args);
      agent.config = { ...agent.config, ...foreground };
      return child;
    },
  };
  const fetcher = async (url) => {
    assert.ok(url.startsWith("http://127.0.0.1:11434/v1/"));
    if (url.endsWith("models"))
      return globalThis.Response.json({ data: [{ id: "test-model" }] });
    return globalThis.Response.json({
      model: "test-model",
      choices: [{ finish_reason: "stop", message: { content: "OK" } }],
    });
  };
  const registry = sessions({ fetcher, hasCodex: () => false });
  const phones = phoneAccess({ registry, read, info, agent, port: 0 });
  const manage = (action, body) =>
    phones.manage({ action, ...body }, () => true);
  async function enable() {
    const checked = await manage("phone-check");
    const state = await manage("phone-enable", {
      id: checked.id,
      confirmed: true,
    });
    assert.equal(state.url, "https://" + host);
    assert.equal(phones.address().address, "127.0.0.1");
  }
  const send = async (path, body, extra = {}) => {
    const reply = await globalThis.fetch(
      "http://127.0.0.1:" + phones.address().port + path,
      {
        method: body ? "POST" : "GET",
        headers: { ...headers, ...extra },
        body: body ? JSON.stringify(body) : undefined,
      },
    );
    assert.equal(reply.headers.get("access-control-allow-origin"), null);
    return [reply.status, await reply.json()];
  };
  return {
    child,
    self,
    phone,
    agent,
    phones,
    calls,
    registry,
    manage,
    enable,
    send,
  };
}

test("The shipped phone client and Lite exchange a real loopback request with a tested local route", async (t) => {
  const f = fixture();
  t.after(f.phones.stop);
  await f.enable();
  const origin = "https://" + host;
  const client = phoneSession(origin, "text_analysis", async (opts) => {
    assert.ok(opts.url.startsWith(origin + "/v1/phone/"));
    assert.equal(opts.disableRedirects, true);
    assert.equal(opts.headers["X-Vaenyx-Companion"], "1");
    const [status, data] = await f.send(
      opts.url.slice(origin.length),
      opts.data,
      opts.headers.Authorization
        ? { authorization: opts.headers.Authorization }
        : {},
    );
    return { url: opts.url, status, data };
  });
  const { code } = await client.start();
  const { id } = f.registry.list().items[0];
  assert.equal(code, id.slice(0, 8));
  assert.equal(await client.claim(), null);
  const model = "test-model";
  await f.registry.manage({
    id,
    action: "connect",
    kind: "local",
    port: 11434,
    key: "",
  });
  await f.registry.manage({ id, action: "test", model });
  const { at, proof } = f.registry.list().items[0].test;
  await f.registry.manage({
    id,
    action: "approve",
    model,
    proof,
    testedAt: at,
  });
  assert.equal((await client.claim()).model, model);
  assert.deepEqual(await client.send("Hello"), { text: "OK", remaining: 9 });
  f.phone.Node.ID++;
  await assert.rejects(client.send("Wrong device"), /rejected/);
  client.close();
});

test("Phone access is off until confirmed and cannot replace another listener or Funnel", async (t) => {
  const f = fixture();
  t.after(f.phones.stop);
  assert.deepEqual(await f.manage("phone-status"), {});
  assert.equal(f.calls.length, 0);
  await assert.rejects(
    f.manage("phone-enable", { confirmed: true }),
    /phone_confirm_required/,
  );
  assert.equal(f.phones.address(), undefined);
  for (const conflict of [
    foreground,
    route,
    { AllowFunnel: { [host]: true } },
    { Services: { other: route } },
  ]) {
    f.agent.config = conflict;
    await assert.rejects(preflight(f.agent), /phone_port_busy/);
  }
  assert.equal(exactRoute(route, host), false);
  assert.equal(
    exactRoute({ ...foreground, AllowFunnel: { [host]: true } }, host),
    false,
  );
  assert.equal(
    exactRoute(
      { Foreground: { key: { ...route, AllowFunnel: { [host]: true } } } },
      host,
    ),
    false,
  );
  assert.equal(exactRoute(foreground, host), true);
  f.self.Self.Tags = ["tag:shared"];
  await assert.rejects(preflight(f.agent), /tailscale_sign_in/);
  f.self.Self.Tags = [];
  f.self.CertDomains = [];
  await assert.rejects(preflight(f.agent), /tailscale_https_required/);
  assert.equal(
    f.calls.some((args) => args.includes("--https=8443")),
    false,
  );
});

test("Phone API allows no admin paths, websites, tagged nodes, different owners or non-native runs", async (t) => {
  const f = fixture();
  t.after(f.phones.stop);
  await f.enable();
  assert.deepEqual(await f.send("/v1/companion"), [200, info]);
  for (const path of [
    "/manage",
    "/pair",
    "/v1/ai/run",
    "/",
    "/app.mjs",
    "/v1/companion?x=1",
  ])
    assert.equal((await f.send(path))[0], 404);
  for (const extra of [
    { "tailscale-user-login": "other@example.invalid" },
    { "x-forwarded-for": "127.0.0.1" },
    { "x-forwarded-proto": "http" },
    { "x-forwarded-host": "other.sample.ts.net:8443" },
  ])
    assert.equal((await f.send("/v1/companion", null, extra))[0], 403);
  for (const extra of [
    { origin: "https://example.invalid" },
    { "x-vaenyx-companion": "0" },
    { cookie: "irrelevant" },
  ])
    assert.equal(
      (
        await f.send("/v1/phone/start", { capability: "text_analysis" }, extra)
      )[0],
      403,
    );
  f.phone.Node.User = 4;
  assert.equal((await f.send("/v1/companion"))[0], 403);
  f.phone.Node.User = 57;
  f.phone.Node.Tags = ["tag:other"];
  assert.equal((await f.send("/v1/companion"))[0], 403);
  f.child.emit("exit", 1);
  assert.equal(f.phones.address(), undefined);
});

test("Native phone loopback start, local test and approval, one-time device claim and scoped run", async (t) => {
  const f = fixture();
  t.after(f.phones.stop);
  await f.enable();
  const capability = "text_analysis",
    model = "test-model";
  const [ok, req] = await f.send("/v1/phone/start", { capability });
  assert.equal(ok, 200);
  const { id } = req;
  const claim = { id, claim: req.claim };
  assert.deepEqual(await f.send("/v1/phone/claim", claim), [
    200,
    { pending: true },
  ]);
  assert.equal((await f.send("/v1/phone/start", { capability }))[0], 409);
  for (const attempt of [
    { action: "personal-login", personalUse: true },
    { action: "connect", kind: "relay" },
  ])
    await assert.rejects(
      f.registry.manage({ id, ...attempt }),
      /personal_local_only/,
    );
  await f.registry.manage({
    id,
    action: "connect",
    kind: "local",
    port: 11434,
    key: "",
  });
  await f.registry.manage({ id, action: "test", model });
  const { at, proof } = f.registry.list().items[0].test;
  await f.registry.manage({
    id,
    action: "approve",
    model,
    proof,
    testedAt: at,
  });
  f.phone.Node.ID = 34;
  assert.equal((await f.send("/v1/phone/claim", claim))[0], 401);
  f.phone.Node.ID = 33;
  const [status, grant] = await f.send("/v1/phone/claim", claim);
  assert.equal(status, 200);
  assert.equal((await f.send("/v1/phone/claim", claim))[0], 401);
  const auth = { authorization: "Bearer " + grant.token };
  const body = {
    capability,
    selection: "configured",
    prompt: "Test",
    routing_revision: grant.routing_revision,
  };
  const run = "/v1/phone/run";
  assert.deepEqual(await f.send(run, body, auth), [
    200,
    { text: "OK", results: [], model, engine: "local" },
  ]);
  assert.equal(
    (await f.send(run, { ...body, capability: "web_search" }, auth))[0],
    400,
  );
  assert.equal(
    (await f.send(run, { ...body, files: ["unapproved"] }, auth))[0],
    400,
  );
  f.phone.Node.ID = 34;
  assert.equal((await f.send(run, body, auth))[0], 401);
  await assert.rejects(
    f.registry.request(
      "https://other.example",
      grant.token,
      "/v1/ai/run",
      body,
    ),
    /unauthorized/,
  );
  f.registry.start("https://other.example", { capability });
  await f.manage("phone-stop");
  assert.equal(f.phones.address(), undefined);
  assert.ok(f.child.killed);
  assert.equal(f.registry.list().items.length, 1);
  assert.equal(f.registry.list().saved.length, 0);
  assert.equal(f.registry.list().items[0].origin, "https://other.example");
});

test("An account change or stale manager between phone check and enable prevents startup", async (t) => {
  const f = fixture();
  t.after(f.phones.stop);
  const { id } = await f.manage("phone-check");
  f.self.User[57].LoginName = "other@example.invalid";
  await assert.rejects(
    f.manage("phone-enable", { id, confirmed: true }),
    /phone_confirm_required/,
  );
  await assert.rejects(
    f.phones.manage({ action: "phone-check" }, () => false),
    /unauthorized/,
  );
  assert.equal(f.phones.address(), undefined);
  assert.equal(
    f.calls.some((args) => args.includes("--https=8443")),
    false,
  );
});
