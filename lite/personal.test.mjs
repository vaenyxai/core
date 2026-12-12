import { test } from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import { sessions } from "./sessions.mjs";
import { openPersonal } from "./personal.mjs";
import { settings, transport } from "./codex-pipe.mjs";
import { TEXT, SEARCH } from "./adapters.mjs";

function fixture(capability, change = {}) {
  const child = new EventEmitter();
  child.stdin = new PassThrough();
  child.stdout = new PassThrough();
  child.kill = () => {
    child.stopped = true;
  };
  const calls = [];
  const send = (msg) => child.stdout.write(JSON.stringify(msg) + "\n");
  const config = { features: {} };
  for (const setting of settings(capability === SEARCH)) {
    const [key, value] = setting.split("=");
    if (key === "features.code_mode.enabled")
      config.features.code_mode = { enabled: false };
    else if (key.startsWith("features."))
      config.features[key.slice(9)] = JSON.parse(value);
    else config[key] = JSON.parse(value);
  }
  let signedIn = false;
  child.stdin.setEncoding("utf8").on("data", (chunk) => {
    const request = JSON.parse(chunk);
    calls.push(request);
    const { method, id } = request;
    if (!id) return;
    const responses = {
      initialize: {},
      "config/read": { config: { ...config, ...change.config } },
      "mcpServerStatus/list": { data: change.mcp || [] },
      "account/read": {
        account: signedIn
          ? { type: change.auth || "chatgpt", email: "owner@example.invalid" }
          : null,
      },
      "account/login/start": {
        type: "chatgptDeviceCode",
        loginId: "test",
        verificationUrl: change.url || "https://auth.openai.com/codex/device",
        userCode: "TEST-1234",
      },
      "model/list": {
        data: [{ model: "confirmed" }, { model: "old-model", hidden: true }],
      },
      "thread/start": {
        thread: { id: "private", ephemeral: true },
        approvalPolicy: "never",
        sandbox: { type: "readOnly", networkAccess: false },
        model: change.model || "confirmed",
        modelProvider: "openai",
      },
      "turn/start": { turn: { id: "t" } },
    };
    send({ id, result: responses[method] });
    if (method === "turn/start") {
      const item = (value) =>
        send({
          method: "item/completed",
          params: { threadId: "private", turnId: "t", item: value },
        });
      if (change.tool) item(change.tool);
      if (change.request) send({ method: "item/tool/call", id: 900 });
      item({
        type: "agentMessage",
        text: capability === SEARCH ? "See https://example.org" : "OK",
      });
      send({
        method: "turn/completed",
        params: { threadId: "private", turn: { id: "t", status: "completed" } },
      });
    }
  });
  const open = (args) => openPersonal(args, () => transport(child, "empty"));
  return {
    open,
    calls,
    child,
    signIn() {
      signedIn = true;
      send({
        method: "account/login/completed",
        params: { loginId: "test", success: true },
      });
    },
  };
}
const login = { action: "personal-login", personalUse: true };
const local = "http://127.0.0.1:4321";
const model = "confirmed";
const registry = (f) => sessions({ personal: f.open, hasCodex: () => true });

test("Owner can sign in and search independently without sharing a token or reusing login", async () => {
  const f = fixture(SEARCH, {
    tool: {
      type: "webSearch",
      action: { type: "openPage", url: "https://www.w3.org/" },
    },
  });
  const s = registry(f);
  const { selected: id } = await s.manage({
    action: "own-start",
    capability: SEARCH,
  });
  await s.manage({ ...login, id });
  assert.equal(s.list().items[0].login.userCode, "TEST-1234");
  await assert.rejects(
    s.manage({ action: "personal-models", id }),
    /codex_sign_in_pending/,
  );
  f.signIn();
  await s.manage({ action: "personal-models", id });
  assert.deepEqual(s.list().items[0].models, [model]);
  assert.equal(s.list().items[0].login, undefined);
  await s.manage({ action: "test", id, model });
  const { proof, at } = s.list().items[0].test;
  await s.manage({ action: "approve", id, model, proof, testedAt: at });
  const { answer } = await s.manage({
    action: "own-run",
    id,
    input: "Find W3C",
  });
  assert.deepEqual(answer.citations, ["https://www.w3.org/"]);
  assert.equal(answer.fallback_occurred, false);
  assert.equal(
    f.calls.filter((c) => c.method === "thread/start" && c.params.ephemeral)
      .length,
    2,
  );
  const turn = f.calls.find((c) => c.method === "turn/start");
  assert.deepEqual(turn.params.sandboxPolicy.access, {
    type: "restricted",
    includePlatformDefaults: false,
    readableRoots: ["empty"],
  });
  assert.equal(turn.params.sandboxPolicy.networkAccess, false);
  assert.equal(
    JSON.stringify(s.list()).includes("owner@example.invalid"),
    false,
  );
  await s.manage({ id, action: "revoke" });
  assert.ok(f.child.stopped);
  assert.deepEqual(s.list().saved, []);
});

test("Direct login requires personal consent and denies remote or hosted apps", async () => {
  const f = fixture(TEXT);
  const s = registry(f);
  for (const origin of [
    "https://host.example",
    "https://app.test.ts.net",
    "http://127.0.0.1:8080.other",
    local,
  ]) {
    const { id } = s.start(origin, { capability: TEXT });
    await assert.rejects(
      s.manage({ ...login, id, personalUse: origin !== local }),
      /personal_local_only/,
    );
  }
  assert.equal(f.calls.length, 0);
});
test("App gets only a short-lived grant and loses it on expiry", async () => {
  let now = 0;
  const f = fixture(TEXT);
  const s = sessions({
    personal: f.open,
    hasCodex: () => true,
    now: () => now,
  });
  const req = s.start(local, { capability: TEXT });
  const { id } = req;
  await s.manage({ ...login, id });
  f.signIn();
  await s.manage({ action: "personal-models", id });
  await s.manage({ action: "test", id, model });
  const { proof, at } = s.list().items[0].test;
  await assert.rejects(
    s.manage({ action: "approve", model, id }),
    /test_required/,
  );
  await s.manage({ action: "approve", id, model, proof, testedAt: at });
  const grant = s.claim(local, req);
  assert.equal(grant.engine, "openai-cli");
  assert.equal(JSON.stringify(grant).includes("TEST-1234"), false);
  await assert.rejects(
    s.manage({ action: "own-run", id, input: "test" }),
    /unauthorized/,
  );
  const response = await s.request(local, grant.token, "/v1/ai/run", {
    selection: "configured",
    capability: TEXT,
    prompt: "Hello",
    routing_revision: grant.routing_revision,
  });
  assert.equal(response.text, "OK");
  now = 600001;
  s.cleanup();
  assert.ok(f.child.stopped);
  assert.deepEqual(s.list().saved, []);
  await assert.rejects(
    s.request(local, grant.token, "/v1/ai/health"),
    /unauthorized/,
  );
});
test("Refuse uncertain isolation, insecure device link, extra tools and changed models", async () => {
  for (const change of [
    { config: { cli_auth_credentials_store: "file" } },
    { config: { features: { shell_tool: true } } },
    { mcp: [{ name: "external" }] },
    { url: "https://other.example/" },
  ]) {
    const f = fixture(TEXT, change);
    await assert.rejects(f.open({ capability: TEXT }), /codex_incompatible/);
    assert.ok(f.child.stopped);
  }
  for (const change of [
    { request: true },
    { tool: { type: "fileChange" } },
    { tool: { type: "webSearch" } },
    { model: "other" },
  ]) {
    const f = fixture(TEXT, change);
    const session = await f.open({ capability: TEXT });
    f.signIn();
    const route = await session.connect();
    await assert.rejects(
      route.execute(model, "Hello"),
      /codex_tool_blocked|response_binding_mismatch/,
    );
    assert.ok(f.child.stopped);
  }
});
test("Search cannot use generated URLs or plain search queries for evidence", async () => {
  const f = fixture(SEARCH, {
    tool: {
      type: "webSearch",
      action: { type: "search", query: "https://www.w3.org/" },
    },
  });
  const session = await f.open({ capability: SEARCH });
  f.signIn();
  const route = await session.connect();
  await assert.rejects(
    route.execute(model, "Find W3C"),
    /RELAY_VERIFIABLE_SOURCES_REQUIRED/,
  );
  session.close();
});

test("Structured tool results are distinct from generated links", async () => {
  const f = fixture(SEARCH, {
    tool: {
      type: "webSearch",
      action: { type: "search", query: "W3C" },
      results: [
        { url: "https://www.w3.org/" },
        { url: "https://person:secret@example.invalid/" },
      ],
    },
  });
  const session = await f.open({ capability: SEARCH });
  f.signIn();
  const route = await session.connect();
  const result = await route.execute(model, "Find W3C");
  assert.deepEqual(result.citations, ["https://www.w3.org/"]);
  session.close();
});
test("An API login cannot silently replace the ChatGPT device flow", async () => {
  const f = fixture(TEXT, { auth: "apiKey" });
  const session = await f.open({ capability: TEXT });
  f.signIn();
  await assert.rejects(session.connect(), /codex_account_required/);
  assert.equal(
    f.calls.some((c) => c.method === "thread/start"),
    false,
  );
  session.close();
});
