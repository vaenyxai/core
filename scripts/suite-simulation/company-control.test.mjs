import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import { createCipheriv, createHash, publicEncrypt, randomBytes } from "node:crypto";
import { request } from "node:http";
import { test } from "node:test";
import { companyWorker } from "../../packages/suite-host/company-api.mjs";
import { createCompanyHost } from "../../packages/suite-host/company-control.mjs";
import { listenCompany, path } from "../../packages/suite-host/company-route.mjs";

const ticket = () => randomBytes(32).toString("base64url");
const origin = "https://suite.example.test";
const binding = { origin, token: ticket(), company: "example" };
const ok = { ok: true };
function control(operation, provider = "local") {
  return { operation, provider, ticket: ticket() };
}
function withKey(publicKey, req, value) {
  const key = randomBytes(32), iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(Buffer.from(JSON.stringify([req.ticket, req.operation, req.provider])));
  const data = Buffer.concat([cipher.update(value), cipher.final(), cipher.getAuthTag()]);
  const wrapped = publicEncrypt({ key: Buffer.from(publicKey, "base64"), format: "der",
    type: "spki", oaepHash: "sha256" }, key);
  return { ...req, apiKey: { key: wrapped.toString("base64"), iv: iv.toString("base64"),
    data: data.toString("base64") } };
}

async function fixture() {
  const f = { calls: [], traffic: [], time: 100000, models: ["gpt-6.2-sol", "gpt-5.4", "tts-1"] };
  const claimed = new Set();
  const store = { read: () => f.record ?? null, write(value) {
    if (f.noWrite) throw Error("disk");
    f.record = structuredClone(value);
  }};
  async function transport(url, init) {
    assert.equal(url, origin + "/api/integration/company-ai");
    assert.equal(init.headers.Authorization, "Bearer " + binding.token);
    assert(!init.body.includes("fictional-") && !init.body.includes("apiKey"));
    const b = JSON.parse(init.body);
    assert.equal(b.company, binding.company);
    f.calls.push(b.action);
    if (b.action === "take") {
      f.registration = b;
      f.versions ??= b.versions;
      if (f.wait) await f.wait;
      return Response.json({ job: null });
    }
    if (b.action === "inspect") return Response.json({ ...ok, versions: f.versions, lastControl: f.last });
    if (b.action === "control") {
      if (claimed.has(b.ticket)) return new Response(null, { status: 403 });
      claimed.add(b.ticket);
    }
    if (b.action === f.refuse) return new Response(null, { status: 403 });
    if (b.action === "controlFinish") {
      if (f.loss === "before") throw Error("offline");
      f.versions = b.versions;
      f.catalogue = b.catalogue;
      f.last = createHash("sha256").update(b.ticket).digest("hex");
      if (f.loss === "after") throw Error("offline");
    }
    return Response.json({ ...ok, expiresAt: f.time + (f.expired ? -1 : 60000) });
  }
  const providers = async (url, init) => {
    f.traffic.push([url, init.method, init.headers.authorization]);
    assert.equal(url, "https://api.openai.com/v1/models");
    assert.equal(init.method, "GET");
    assert.equal(init.redirect, "manual");
    if (f.redirect) return Response.redirect("https://other.example.test", 307);
    if (init.headers.authorization.endsWith("fictional-bad")) return new Response(null, { status: 401 });
    return Response.json({ data: f.models.map(id => ({ id })) });
  };
  f.make = (cfg = binding) => createCompanyHost({ binding: cfg, store, transport, providers, now: () => f.time,
    local: { baseUrl: "http://127.0.0.1:18473/v1", model: "example", ready: async () => !f.offline } });
  f.host = f.make();
  await f.host.next();
  f.encrypted = (op, value = "fictional-key") =>
    withKey(f.registration.publicKey, control(op, "openai"), value);
  return f;
}

test("Owner-only encrypted catalogue control retains selections and changes versions only on replacement", async () => {
  const f = await fixture(), { host } = f;
  const req = f.encrypted("connect");
  assert.deepEqual(await host.control(req), ok);
  assert.deepEqual(f.calls, ["inspect", "take", "control", "controlCheck", "controlFinish"]);
  assert.deepEqual(f.catalogue.slice(0, 4).map(m => m.effort), [undefined, "low", "medium", "high"]);
  assert(!f.catalogue.some(m => m.model === "tts-1"));
  assert.equal((await host.control(req)).error, "denied");
  const old = f.versions;
  f.models = ["test-next"];
  assert.deepEqual(await host.control(control("test", "openai")), ok);
  assert(!f.catalogue.some(m => m.model === "test-next"));
  assert.deepEqual(await host.control(control("refresh", "openai")), ok);
  assert(f.catalogue.some(m => m.model === "test-next"));
  assert.deepEqual(f.versions, old);
  assert.equal((await host.control(f.encrypted("change", "fictional-bad"))).error, "invalid_key");
  assert.equal(f.record.current.openai.key, "fictional-key");
  assert.deepEqual(await host.control(f.encrypted("change", "fictional-new")), ok);
  assert.notEqual(f.versions.openai, old.openai);
  assert.equal(f.versions.local, old.local);
  assert.deepEqual(await host.control(control("disconnect", "openai")), ok);
  assert(!f.record.current.openai && !f.versions.openai);
  assert.deepEqual(await host.control(control("disconnect")), ok);
  await host.next();
  assert.deepEqual(f.registration.catalogue, []);
  f.offline = true;
  assert.equal((await host.control(control("connect"))).error, "local_unavailable");
  f.offline = false;
  assert.deepEqual(await host.control(control("connect")), ok);
  assert.notEqual(f.versions.local, old.local);
});

test("invalid, expired, cross-scope and previous-process envelopes cannot change a connection", async () => {
  const f = await fixture();
  const req = f.encrypted("connect");
  const before = structuredClone(f.record);
  for (const payload of [{ ...req, apiKey: "raw" }, { ...req, key: "raw" },
    { ...req, ticket: ticket() }, { ...req, provider: "other" }, f.encrypted("connect", "a\nb")]) {
    assert.equal((await f.host.control(payload)).ok, false);
  }
  f.expired = true;
  assert.equal((await f.host.control(f.encrypted("connect"))).error, "denied");
  f.expired = false;
  assert.equal((await f.make().control(req)).error, "invalid_key");
  await assert.rejects(f.make({ ...binding, company: "other" }).next());
  await assert.rejects(f.make({ ...binding, token: ticket() }).next());
  assert.deepEqual(f.traffic, []);
  assert.deepEqual(f.record, before);
});

test("recheck, catalogue size, staging and commit refusals leave the old credential intact", async () => {
  const f = await fixture();
  assert.deepEqual(await f.host.control(f.encrypted("connect")), ok);
  const before = structuredClone(f.record);
  f.redirect = true;
  assert.equal((await f.host.control(f.encrypted("change"))).error, "catalogue_unavailable");
  assert.equal(f.traffic.length, 2);
  assert(f.traffic.every(([url]) => url === "https://api.openai.com/v1/models"));
  f.redirect = false;
  f.models = Array.from({ length: 256 }, (_, i) => "item-" + i);
  assert.equal((await f.host.control(f.encrypted("change"))).error, "catalogue_limit");
  f.models = ["demo"];
  for (const fail of ["controlCheck", "controlFinish", "disk"]) {
    f.refuse = fail;
    f.noWrite = fail === "disk";
    const result = await f.host.control(f.encrypted("change", "fictional-new"));
    assert.equal(result.error, f.noWrite ? "storage_unavailable" : "denied");
    assert.deepEqual(f.record, before);
  }
});

test("lost response reconciles by accepted ticket only, waits on unknown and never resubmits", async () => {
  const f = await fixture();
  f.loss = "after";
  assert.deepEqual(await f.host.control(f.encrypted("connect")), ok);
  f.loss = "before";
  assert.equal((await f.host.control(f.encrypted("change", "fictional-next"))).error, "outcome_unknown");
  const restarted = f.make();
  await assert.rejects(restarted.next());
  f.time += 66000;
  await restarted.next();
  assert.equal(f.record.current.openai.key, "fictional-key");
  assert(!f.record.pending);
  assert.equal(f.calls.filter(v => v === "controlFinish").length, 2);
  assert.equal(f.traffic.length, 2);
});

test("a short heartbeat may finish, but control and polling never overlap", async () => {
  const f = await fixture(), gate = Promise.withResolvers();
  f.wait = gate.promise;
  const beat = f.host.next();
  const pending = f.host.control(control("test"));
  assert.equal((await f.host.control(control("disconnect"))).error, "busy");
  assert.equal(await f.host.next(), false);
  gate.resolve();
  await beat;
  assert.deepEqual(await pending, ok);
});

test("only a successful Suite poll gives a fresh heartbeat and a missing registered vault stays offline", async () => {
  const f = await fixture();
  assert(f.host.online());
  f.time += 30000;
  assert(!f.host.online());
  await f.host.next();
  assert(f.host.online());
  f.record = null;
  const fresh = f.make();
  assert(!fresh.online());
  await assert.rejects(fresh.next());
  assert(!fresh.online() && !f.record);
});

test("loopback accepts only the exact origin, path and JSON request, including preflight", async t => {
  const calls = [];
  let ready = false;
  const server = await listenCompany(origin, body => { calls.push(body); return ok; }, 0, () => ready);
  t.after(() => { server.close(); server.closeAllConnections(); });
  const { address, port } = server.address();
  assert.equal(address, "127.0.0.1");
  const body = control("test");
  const post = (extra = {}, data = body, pathName = path, method = "POST") => new Promise((resolve, reject) => {
    const req = request({ hostname: address, port, path: pathName, method,
      headers: { Origin: origin, "Content-Type": "application/json", ...extra } }, response => {
      response.resume();
      resolve(response);
    });
    req.on("error", reject);
    req.end(method === "POST" ? JSON.stringify(data) : undefined);
  });
  assert.equal((await post({}, null, path, "HEAD")).statusCode, 503);
  ready = true;
  assert.equal((await post({}, null, path, "HEAD")).statusCode, 204);
  assert.equal((await post({ Origin: "https://other.example.test" }, null, path, "HEAD")).statusCode, 403);
  const pre = await post({ "Access-Control-Request-Method": "POST",
    "Access-Control-Request-Headers": "content-type" }, null, path, "OPTIONS");
  assert.equal(pre.statusCode, 204);
  assert.equal(pre.headers["access-control-allow-private-network"], "true");
  for (const header of [{ Origin: "https://other.example.test" }, { Host: "localhost:" + port },
    { Cookie: "a=b" }, { "X-Forwarded-For": "127.0.0.1" }, { Authorization: "Bearer example" },
    { "Content-Type": "text/plain" }]) assert.equal((await post(header)).statusCode, 403);
  assert.equal((await post({}, body, path + "?wrong")).statusCode, 403);
  assert.equal((await post({}, { ...body, apiKey: "secret" })).statusCode, 403);
  assert.equal((await post({}, { ...body, ticket: "x".repeat(8200) })).statusCode, 403);
  const resp = await post();
  assert.equal(resp.statusCode, 200);
  assert.equal(resp.headers["cache-control"], "no-store");
  assert.equal(resp.headers["access-control-allow-origin"], origin);
  assert.deepEqual(calls, [body]);
});

for (const [app, task] of [["files", "document-type"], ["flow", "voice-rules"], ["flow", "todo-task-match"]]) {
  test(app + "/" + task + " only accepts explicit foreground JSON work", async () => {
    const job = { id: "sample", company: binding.company, provider: "local", model: "example",
      app, task, capability: "structured_output", prompt: "Synthetic text", trigger: "manual" };
    const seen = [], prompts = [];
    let current;
    const run = companyWorker({ ...binding, models: { local: ["example"] },
      localBaseUrl: "http://127.0.0.1:18473/v1" }, async (_, init) => {
      const b = JSON.parse(init.body);
      if (b.action === "take") return Response.json({ job: current });
      seen.push(b);
      return Response.json({ allowed: true });
    }, async (_, init) => {
      const payload = JSON.parse(init.body);
      assert.equal(payload.tools, undefined);
      prompts.push(payload.messages[0].content);
      return Response.json({ model: "example", choices: [{ finish_reason: "stop", message: { content: "{}" } }] });
    });
    for (const change of [{ trigger: undefined }, { trigger: "auto" }, { prompt: "a".repeat(64001) },
      { files: [] }, { tools: [] }, { app: "mail" }, { company: "other" }, { capability: "vision" }]) {
      current = { ...job, ...change };
      await assert.rejects(run());
    }
    assert.equal(seen.length, 0);
    current = { ...job, prompt: "a".repeat(64000) };
    assert.equal(await run(), true);
    assert.deepEqual(seen.map(b => b.action), ["start", "finish"]);
    assert.equal(seen[1].text, "{}");
    assert.equal(prompts.length, 1);
    assert(prompts[0].startsWith(current.prompt));
    if (app === "files") assert.equal(prompts[0], current.prompt);
    else assert(prompts[0].includes(task === "voice-rules" ? "exact action identifier" : "under 40 characters"));
  });
}
