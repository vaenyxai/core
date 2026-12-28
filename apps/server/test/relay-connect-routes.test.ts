import { DatabaseSync } from "node:sqlite";
import * as phone from "../src/modules/core/phone-access.js";
import { networkUser } from "../src/modules/core/relay-binding.js";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as codex from "../src/modules/harness/codex.js";
import { CodexProvider } from "../src/modules/models/codex-provider.js";
import {
  privateRelayAddress,
  unusedServeConfig,
} from "../src/modules/core/phone-access.js";
import { writeEngineChoice } from "../src/modules/models/engine-slots.js";
import { buildApp } from "../src/app.js";
import type { AppConfig } from "../src/config.js";

const origin = "https://app.example",
  returnUri = origin + "/connect/return",
  verifier = "v".repeat(43);
const fields = {
  version: "1",
  client_name: "Example App",
  client_origin: origin,
  return_uri: returnUri,
  state: "s".repeat(43),
  code_challenge_method: "S256",
  code_challenge: createHash("sha256").update(verifier).digest("base64url"),
};
const tailnet = { "tailscale-user-login": "synthetic-owner@example.test" };
describe("relay connection HTTP boundary", () => {
  let app: Awaited<ReturnType<typeof buildApp>>,
    config: AppConfig,
    cookie: string,
    profileId: string,
    token: string;
  beforeEach(async () => {
    const root = mkdtempSync(join(tmpdir(), "vaenyx-connect-test-"));
    for (const dir of ["db", "backups", "library", "routines", "secrets"])
      mkdirSync(join(root, dir));
    config = {
      catalogueBaseUrl: "https://example.invalid",
      corsOrigins: [origin],
      dataDirectory: join(root, "db"),
      databasePath: join(root, "db", "vaenyx.db"),
      backupsDirectory: join(root, "backups"),
      repositoryRoot: root,
      host: "127.0.0.1",
      libraryDirectory: join(root, "library"),
      routinesDirectory: join(root, "routines"),
      docsDirectory: join(root, "docs"),
      logLevel: "silent",
      migrationsDirectory: resolve("migrations"),
      mode: "test",
      port: 0,
      version: "test",
      webDistDirectory: join(root, "missing-dist"),
      secretsDirectory: join(root, "secrets"),
      publish: null,
      googleOAuth: null,
      publishServiceUrl: null,
    };
    mkdirSync(config.webDistDirectory);
    writeFileSync(
      join(config.webDistDirectory, "index.html"),
      "<!doctype html><title>Synthetic App</title>",
    );
    process.env.VAENYX_DATA_DIR = config.dataDirectory;
    app = await buildApp(config);
    const setup = await app.inject({
      method: "POST",
      url: "/v1/setup",
      payload: { name: "Owner", password: "synthetic-test-password" },
    });
    cookie = String(setup.headers["set-cookie"]).split(";")[0]!;
    const created = await app.inject({
      method: "POST",
      url: "/v1/app-profiles",
      headers: { cookie },
      payload: { name: "Example App", kind: "relay" },
    });
    const result = created.json();
    profileId = result.profile.id;
    token = result.token;
  });
  afterEach(async () => {
    await app.close();
    vi.restoreAllMocks();
    delete process.env.VAENYX_DATA_DIR;
    rmSync(config.repositoryRoot, { recursive: true, force: true });
  });
  it("keeps labels private to the Owner and preserves the registered name and key", async () => {
    const url = "/v1/app-profiles/" + profileId + "/display-name";
    const headers = { cookie, "x-vaenyx-action": "1" };
    const put = (displayName: string | null, h: Record<string, string> = headers) =>
      app.inject({ method: "PUT", url, headers: h, payload: { displayName } });
    const read = async () => (await app.inject({ url: "/v1/app-profiles", headers: { cookie } })).json()[0];
    const original = await read();
    expect((await put("Test", {})).statusCode).toBe(401);
    expect((await put("Test", { authorization: "Bearer " + token })).statusCode).toBe(401);
    expect((await put("Test", { cookie })).statusCode).toBe(403);
    expect((await put("Test", { ...headers, "sec-fetch-site": "cross-site" })).statusCode).toBe(403);
    for (const value of [" ", "a\nb", "a".repeat(81), "a\u202eb"]) {
      expect((await put(value)).statusCode).toBe(400);
    }
    expect((await put("  工作邮箱  ")).json()).toEqual({ displayName: "工作邮箱" });
    expect(await read()).toEqual({ ...original, displayName: "工作邮箱" });
    const key = await app.inject({ url: "/v1/app-profiles/" + profileId + "/token", headers: { cookie } });
    expect(key.json().token).toBe(token);
    expect((await put(null)).statusCode).toBe(200);
    expect(await read()).toEqual(original);
  });

  it("preserves Origin only on the bounded handover HTML document", async () => {
    const response = await app.inject("/?connect=" + "r".repeat(43));
    expect(response.statusCode).toBe(200);
    expect(response.headers["content-type"]).toContain("text/html");
    expect(response.headers["referrer-policy"]).toBe("strict-origin");
    expect(response.headers["cache-control"]).toBe("no-store");
    for (const url of [
      "/",
      "/?view=settings",
      "/?connect=invalid",
      "/?connect=" + "r".repeat(43) + "&connect=" + "s".repeat(43),
      "/?connect=" + "r".repeat(43) + "&view=settings",
      "/v1/system/status?connect=" + "r".repeat(43),
    ]) {
      const ordinary = await app.inject(url);
      expect(ordinary.headers["referrer-policy"]).toBe("no-referrer");
    }
  });
  async function start(extra = "") {
    return app.inject({
      method: "POST",
      url: "/v1/relay/connect/start",
      headers: {
        ...tailnet,
        origin,
        "content-type": "application/x-www-form-urlencoded",
      },
      payload: new URLSearchParams(fields).toString() + extra,
    });
  }
  async function approve() {
    const begun = await start();
    expect(begun.statusCode).toBe(303);
    const id = new URL(
      String(begun.headers.location),
      "https://core.example",
    ).searchParams.get("connect")!;
    const response = await app.inject({
      method: "POST",
      url: "/v1/app-profiles/connect/" + id + "/approve",
      headers: { cookie },
      payload: { profile_id: profileId, confirmed_origin: origin },
    });
    expect(response.statusCode).toBe(200);
    return { id, ...response.json() } as {
      id: string;
      code: string;
      state: string;
      return_uri: string;
    };
  }
  const exchange = (code: string, extra = {}) =>
    app.inject({
      method: "POST",
      url: "/v1/relay/connect/exchange",
      headers: { ...tailnet, origin },
      payload: {
        version: 1,
        code,
        code_verifier: verifier,
        client_origin: origin,
        return_uri: returnUri,
        ...extra,
      },
    });
  function configureSubscription() {
    vi.spyOn(codex, "getCodexStatus").mockReturnValue({
      installed: true,
      loggedIn: true,
      authMethod: "chatgpt",
      version: null,
    });
    vi.spyOn(codex, "codexProfileSignedIn").mockReturnValue(true);
    vi.spyOn(codex, "codexLoginConnectedAt").mockReturnValue(
      "2026-01-01T00:00:00Z",
    );
    vi.spyOn(codex, "grantCodexLoginToProfile").mockImplementation(() => {});
    vi.spyOn(codex, "disconnectCodexProfile").mockImplementation(() => {});
    vi.spyOn(codex, "listCodexRelayModels").mockResolvedValue(
      ["alpha", "beta", "gpt-6.2-sol", "gpt-6.3-astra"].map((id) => ({
        id,
        displayName: id,
        isDefault: id === "alpha",
        hidden: false,
        upgradeTo: null,
        efforts: ["medium"],
        defaultEffort: "medium",
        inputModalities: ["text"],
      })),
    );
    vi.spyOn(codex, "runCodexRelay").mockImplementation(
      async (prompt, _files, _profile, _web, effort, model) => ({
        text: prompt.includes("PONG") ? "PONG" : "answer",
        model: model!,
        provider: "openai",
        modelReportedByEngine: false,
        reasoningEffort: effort ?? "medium",
        searchEvidence: [],
      }),
    );
    writeEngineChoice(config.secretsDirectory, "relaySubscription", "primary", {
      provider: "codex",
      model: "alpha",
    });
  }
  async function enable() {
    const res = await app.inject({
      method: "PUT",
      url: "/v1/relay/settings",
      headers: { cookie },
      payload: { enabled: true },
    });
    expect(res.statusCode).toBe(200);
  }
  it("exchanges one app-specific code once and requires proof before retirement",async()=>{
    configureSubscription();
    await enable();
    vi.spyOn(phone,"privateRelayIdentity").mockResolvedValue(networkUser(tailnet["tailscale-user-login"]));
    vi.spyOn(phone,"privateRelayStatus").mockResolvedValue({state:"ready",address:"https://pc.abc.ts.net"});
    const owner={cookie,host:"127.0.0.1:3000",origin:"http://127.0.0.1:3000","sec-fetch-site":"same-origin","x-vaenyx-action":"1"};
    const issue=(headers:Record<string,string>)=>app.inject({method:"POST",url:"/v1/app-profiles/pair",headers,payload:{origin}});
    expect((await issue({...owner,cookie:""})).statusCode).toBe(401);
    expect((await issue({...owner,"sec-fetch-site":"cross-site"})).statusCode).toBe(403);
    const first=await issue(owner);
    expect(first.statusCode).toBe(200);
    const r=await issue(owner);
    const parts=r.json().code.split(".");
    expect(parts[0]).toBe("VX2");
    expect(parts[2]).toBe(createHash("sha256").update(origin).digest("hex").slice(0,16));
    const scope="a".repeat(64);
    const pair=(headers:Record<string,string>,code=parts[3])=>app.inject({
      method:"POST",url:"/v1/relay/pair",headers,payload:{version:2,code,account_scope:scope}});
    expect((await pair({origin})).statusCode).toBe(403);
    expect((await pair({origin,...tailnet},first.json().code.split(".")[3])).statusCode).toBe(410);
    expect((await pair({origin:"https://wrong.example",...tailnet})).statusCode).toBe(410);
    expect((await pair({origin,"tailscale-user-login":"different"})).statusCode).toBe(403);
    const direct=await app.inject({method:"POST",url:"/v1/app-profiles/pair",headers:owner,payload:{}});
    expect(direct.statusCode).toBe(200);
    const [, , marker, secret]=direct.json().code.split(".");
    expect(marker).toBe("0".repeat(16));
    expect((await pair({origin:"http://unsafe.example",...tailnet},secret)).statusCode).toBe(403);
    expect((await pair({origin,"tailscale-user-login":"different"},secret)).statusCode).toBe(403);
    const [ok,replay]=await Promise.all([pair({origin,...tailnet},secret),pair({origin:"https://other.example",...tailnet},secret)]);
    expect(replay.statusCode).toBe(410);
    expect((await pair({origin,...tailnet},secret)).statusCode).toBe(410);
    expect((await app.inject({url:"/v1/relay/profile",headers:{origin:"https://other.example",...tailnet,
      "x-vaenyx-account":scope,authorization:"Bearer "+ok.json().token}})).statusCode).not.toBe(200);
    expect(ok.statusCode).toBe(200);
    expect(ok.headers["access-control-allow-origin"]).toBe(origin);
    expect(ok.headers["cache-control"]).toBe("no-store");
    const grant=ok.json();
    expect(grant.account_scope).toBe(scope);
    expect((await pair({origin,...tailnet},secret)).statusCode).toBe(410);
    const profile=(account:string)=>app.inject({url:"/v1/relay/profile",headers:{origin,...tailnet,
      "x-vaenyx-account":account,authorization:"Bearer "+grant.token}});
    expect((await profile(scope)).statusCode).toBe(200);
    expect((await profile("b".repeat(64))).statusCode).not.toBe(200);
    const remove=(legacy:string[])=>app.inject({method:"POST",url:"/v1/app-profiles/pair/retire",headers:owner,
      payload:{tested:grant.profile_id,legacy}});
    expect((await remove([profileId])).statusCode).toBe(409);
    const db=new DatabaseSync(config.databasePath);
    try {
      db.prepare("INSERT INTO relay_calls (id,task,engine,capability,ms,ok,app_id) VALUES ('proof','summary','openai-cli','text_analysis',1,1,?)").run(grant.profile_id);
    } finally {db.close();}
    expect((await remove([grant.profile_id])).statusCode).toBe(409);
    expect((await remove([profileId])).json()).toEqual({removed:1});
    expect((await profile(scope)).statusCode).toBe(200);
    expect((await app.inject({url:"/v1/relay/profile",headers:{origin,...tailnet,authorization:"Bearer "+token}})).statusCode).not.toBe(200);
    expect((await start("")).statusCode).toBe(410);
  });
  async function beginPersonal(scope: string, phone = false) {
    const r = await start(
      "&account_scope=" + scope + (phone ? "&approval=phone" : ""),
    );
    expect(r.statusCode).toBe(303);
    const id = new URL(
      String(r.headers.location),
      "https://core.example",
    ).searchParams.get("connect");
    const path = "/v1/app-profiles/connect/" + id;
    const view = await app.inject({
      method: "GET",
      url: path,
      headers: { cookie, ...tailnet },
    });
    expect(view.statusCode).toBe(200);
    const offer = view.json().personal;
    return {
      path,
      offer,
      response: r,
      entry: view.json(),
      approveNew: async (profile = "new") =>
        app.inject({
          method: "POST",
          url: path + "/approve",
          headers: { cookie, ...tailnet },
          payload: {
            profile_id: profile,
            confirmed_origin: origin,
            confirmation: offer.confirmation,
          },
        }),
    };
  }
  it("binds phone approval to the original browser, private login and single use", async () => {
    configureSubscription();
    await enable();
    expect((await start("&approval=phone")).statusCode).toBe(403);
    const scope = "a".repeat(64);
    const { response, entry, approveNew } = await beginPersonal(scope, true);
    const id = entry.request_id;
    expect(response.headers.location).toBe("/?connect=" + id + "#phone");
    const receipt = String(response.headers["set-cookie"]);
    expect(receipt).toContain(
      "Secure; HttpOnly; Path=/; SameSite=Strict; Max-Age=360",
    );
    expect(entry.phone_approval).toBe(true);
    expect(entry).not.toHaveProperty("code");
    const poll = (headers = {}) =>
      app.inject({
        method: "POST",
        url: "/v1/relay/connect/" + id + "/phone",
        headers: {
          ...tailnet,
          cookie: receipt.split(";")[0]!,
          "x-vaenyx-action": "1",
          "sec-fetch-site": "same-origin",
          ...headers,
        },
        payload: {},
      });
    const pending = await poll();
    expect(pending.headers["cache-control"]).toBe("no-store");
    expect(pending.headers["access-control-allow-origin"]).toBeUndefined();
    expect(pending.json()).toMatchObject({
      status: "pending",
      client_origin: origin,
    });
    expect(pending.json()).not.toHaveProperty("state");
    const decision = await approveNew();
    expect(decision.json()).toEqual({ approved: true });
    expect((await poll({ "sec-fetch-site": "cross-site" })).statusCode).toBe(
      403,
    );
    expect((await poll({ "tailscale-user-login": "" })).statusCode).toBe(403);
    expect(
      (await poll({ "tailscale-user-login": "another@example.test" }))
        .statusCode,
    ).toBe(404);
    expect((await poll({ cookie })).statusCode).toBe(404);
    const ready = await poll();
    expect(ready.json()).toMatchObject({
      status: "approved",
      state: fields.state,
      return_uri: returnUri,
    });
    expect(ready.json()).not.toHaveProperty("token");
    expect((await poll()).statusCode).toBe(410);
    const grant = await exchange(ready.json().code);
    expect(grant.json()).toMatchObject({ account_scope: scope });
    expect((await exchange(ready.json().code)).statusCode).not.toBe(200);
  });
  it("reads private Serve addresses without a public tunnel or a loopback address", () => {
    const parse = (host: string, proxy: string) =>
      privateRelayAddress(
        JSON.stringify({
          Web: { [host]: { Handlers: { "/": { Proxy: proxy } } } },
        }),
      );
    expect(parse("desk.home.ts.net:443", "http://127.0.0.1:3000")).toBe(
      "https://desk.home.ts.net",
    );
    expect(parse("desk.home.ts.net:8443", "http://127.0.0.1:3000/")).toBe(
      "https://desk.home.ts.net:8443",
    );
    expect(parse("desk.home.ts.net:443", "http://127.0.0.1:3010")).toBeNull();
    expect(parse("example.com:443", "http://127.0.0.1:3000")).toBeNull();
    expect(privateRelayAddress("broken")).toBeNull();
    expect(unusedServeConfig("{}")).toBe(true);
    expect(unusedServeConfig("broken")).toBe(false);
    expect(unusedServeConfig('{"Web":{}}')).toBe(false);
    expect(unusedServeConfig('{"AllowFunnel":{"example":true}}')).toBe(false);
  });
  it("only allows setup from an explicit local Owner action", async () => {
    const url = "/v1/app-profiles/relay-address";
    expect((await app.inject({ method: "GET", url })).statusCode).toBe(401);
    const headers = {
      cookie,
      origin: "http://localhost:3000",
      host: "localhost:3000",
      "x-vaenyx-action": "1",
      "sec-fetch-site": "same-origin",
    };
    for (const blocked of [
      { ...headers, ...tailnet },
      { ...headers, "x-forwarded-for": "127.0.0.1" },
      { ...headers, "x-vaenyx-action": "" },
      { ...headers, origin },
    ]) {
      expect(
        (await app.inject({ method: "POST", url, headers: blocked }))
          .statusCode,
      ).toBe(403);
    }
    expect(
      (await app.inject({ method: "POST", url, headers })).json(),
    ).toMatchObject({ state: "install", address: null });
  });
  it("requires an unchanged subscription, private network and separate Owner confirmation", async () => {
    configureSubscription();
    const scope = "a".repeat(64);
    expect((await start("&account_scope=x")).statusCode).toBe(400);
    const closed = await beginPersonal(scope);
    expect(closed.offer.blocked).toBe("relay_off");
    expect((await closed.approveNew()).statusCode).toBe(409);
    await enable();
    const pending = await beginPersonal(scope);
    expect(
      (
        await app.inject({
          method: "GET",
          url: pending.path,
          headers: { cookie },
        })
      ).statusCode,
    ).toBe(403);
    expect(
      (
        await app.inject({
          method: "GET",
          url: pending.path,
          headers: { cookie, "tailscale-user-login": "other@example.test" },
        })
      ).statusCode,
    ).toBe(403);
    expect((await pending.approveNew(profileId)).statusCode).toBe(409);
    writeEngineChoice(config.secretsDirectory, "relaySubscription", "primary", {
      provider: "codex",
      model: "beta",
    });
    expect((await pending.approveNew()).statusCode).toBe(409);
    const approved = await (await beginPersonal(scope)).approveNew();
    expect(approved.statusCode).toBe(200);
    writeEngineChoice(config.secretsDirectory, "relaySubscription", "primary", {
      provider: "other",
      model: "api-only",
    });
    expect((await exchange(approved.json().code)).statusCode).toBe(409);
    expect((await beginPersonal(scope)).offer.blocked).toBe(
      "subscription_required",
    );
    expect(codex.grantCodexLoginToProfile).not.toHaveBeenCalled();
    expect(codex.runCodexRelay).not.toHaveBeenCalled();
  });
  it("isolates two accounts from start through actual routing, selection, reversion and revoke", async () => {
    configureSubscription();
    await enable();
    async function pair(scope: string) {
      const { approveNew } = await beginPersonal(scope);
      const approval = await approveNew();
      expect(approval.statusCode).toBe(200);
      const code = approval.json().code;
      const result = await exchange(code);
      expect(result.statusCode).toBe(200);
      expect((await exchange(code)).statusCode).toBe(403);
      const grant = result.json();
      expect(grant.account_scope).toBe(scope);
      const headers = {
        authorization: "Bearer " + grant.token,
        origin,
        ...tailnet,
        "x-vaenyx-account": scope,
      };
      return { id: grant.profile_id, headers };
    }
    const a = await pair("a".repeat(64)),
      b = await pair("b".repeat(64));
    expect(a.id).not.toBe(b.id);
    expect(a.headers.authorization).not.toBe(b.headers.authorization);
    expect(codex.runCodexRelay).not.toHaveBeenCalled();
    const route = (headers: Record<string, string>) =>
      app.inject({ method: "GET", url: "/v1/relay/routing", headers });
    const legacy = await start();
    const path =
      "/v1/app-profiles/connect/" +
      String(legacy.headers.location).split("=")[1] +
      "/approve";
    expect(
      (
        await app.inject({
          method: "POST",
          url: path,
          headers: { cookie },
          payload: { profile_id: a.id, confirmed_origin: origin },
        })
      ).statusCode,
    ).toBe(409);
    expect(
      (
        await route({
          ...a.headers,
          "x-vaenyx-account": b.headers["x-vaenyx-account"],
        })
      ).statusCode,
    ).toBe(401);
    expect(
      (await route({ ...a.headers, origin: "https://other.example" }))
        .statusCode,
    ).toBe(401);
    expect(
      (await route({ ...a.headers, "tailscale-user-login": "" })).statusCode,
    ).toBe(403);
    expect(
      (
        await route({
          ...a.headers,
          "tailscale-user-login": "other@example.test",
        })
      ).statusCode,
    ).toBe(401);
    expect(
      (
        await app.inject({
          method: "GET",
          url: "/v1/relay/providers",
          headers: a.headers,
        })
      ).statusCode,
    ).toBe(401);
    const before = (await route(a.headers)).json();
    expect(before.primary.model).toBe("alpha");
    const label = await app.inject({
      method: "PUT", url: "/v1/app-profiles/" + a.id + "/display-name",
      headers: { cookie, "x-vaenyx-action": "1" }, payload: { displayName: "Personal Mail" },
    });
    expect(label.statusCode).toBe(200);
    const listed = (await app.inject({ url: "/v1/app-profiles", headers: { cookie } })).json();
    expect(listed.find((p: { id: string }) => p.id === a.id).displayName).toBe("Personal Mail");
    expect(listed.find((p: { id: string }) => p.id === b.id)).not.toHaveProperty("displayName");
    expect((await route(a.headers)).json()).toEqual(before);

    // The Owner can add a model by exact ID before the CLI catalogue
    // catches up. Neither model discovery nor archive can change the grant.
    const admission = vi.spyOn(CodexProvider.prototype, "sendChat").mockResolvedValue({
      answer: "PONG", model: "gamma",
    });
    const ownerModel = (action: string, model: string, extra = {}) => app.inject({
      method: "POST",
      url: "/v1/models/providers/codex/models/" + action,
      headers: { cookie },
      payload: { model, ...extra },
    });
    const models = async () => {
      const list = await app.inject({ url: "/v1/relay/models?refresh=1", headers: a.headers });
      expect(list.statusCode).toBe(200);
      return list.json().engines[0].models.map((row: { id: string }) => row.id);
    };
    expect(await models()).toEqual(["gpt-6.3-astra", "gpt-6.2-sol", "alpha", "beta"]);
    const menu = await app.inject({ url: "/v1/relay/models?providers=all", headers: a.headers });
    expect(menu.json().engines[0].default_model).toBe("alpha");
    const status = await app.inject({ url: "/v1/relay/profile", headers: a.headers });
    expect(status.statusCode).toBe(200);
    const subscription = status.json().engines.find(
      (entry: { id: string }) => entry.id === "openai-cli",
    );
    expect(subscription.capabilities).toContain("text_analysis");
    expect(subscription.capabilities).toContain("structured_output");
    for (const path of ["/v1/relay/models", "/v1/relay/models?providers=all"]) {
      const result = await app.inject({ url: path, headers: a.headers });
      expect(result.json().engines[0]).toMatchObject({
        engine: subscription.id,
        capabilities: subscription.capabilities,
      });
    }
    expect(await models()).not.toContain("gamma");
    admission.mockResolvedValueOnce({ answer: "PONG", model: "alpha" });
    expect((await ownerModel("test", "gamma", { join: true })).json().status).toBe("failed");
    expect(await models()).not.toContain("gamma");
    expect((await ownerModel("test", "gamma", { join: true })).json().status).toBe("ok");
    expect(await models()).toContain("gamma");
    expect((await route(a.headers)).json()).toEqual(before);
    const gammaTest = await app.inject({
      method: "POST", url: "/v1/relay/models/test", headers: a.headers,
      payload: { engine: "openai-cli", model: "gamma", capability: "text_analysis" },
    });
    expect(gammaTest.json()).toMatchObject({ status: "ok", requested_model: "gamma" });
    expect((await ownerModel("unadopt", "alpha")).statusCode).toBe(409);
    expect((await ownerModel("unadopt", "gamma")).json().archived.codex).toContain("gamma");
    expect(await models()).not.toContain("gamma");
    expect((await ownerModel("test", "gamma", { join: true })).json().status).toBe("ok");
    expect(await models()).toContain("gamma");
    expect((await route(a.headers)).json()).toEqual(before);

    const run = (payload: Record<string, unknown>, headers = a.headers) =>
      app.inject({
        method: "POST",
        url: "/v1/ai/run",
        headers,
        payload: {
          task: "text",
          prompt: "hello",
          capability: "text_analysis",
          engine: "openai-cli",
          selection: "configured",
          model: "alpha",
          routing_revision: before.revision,
          ...payload,
        },
      });
    const first = await run({});
    expect(first.json()).toMatchObject({
      requested_model: "alpha",
      selection_source: "app_profile",
      fallback_occurred: false,
    });
    expect((await run({ model: "beta" })).json().error).toBe(
      "RELAY_SELECTION_MANAGED",
    );
    const chosen = { selection: "app", model: "beta", effort: "medium" };
    expect((await run(chosen)).json().error).toBe("RELAY_MODEL_TEST_REQUIRED");
    const test = await app.inject({
      method: "POST",
      url: "/v1/relay/models/test",
      headers: a.headers,
      payload: {
        engine: "openai-cli",
        model: "beta",
        effort: "medium",
        capability: "text_analysis",
      },
    });
    expect(test.json().status).toBe("ok");
    for (const capability of [
      "vision",
      "reading",
      "structured_output",
      "web",
    ]) {
      expect((await run({ ...chosen, capability })).json().error).toBe(
        "RELAY_MODEL_TEST_REQUIRED",
      );
    }
    const prove = (capability: string) =>
      app.inject({
        method: "POST",
        url: "/v1/relay/models/test",
        headers: a.headers,
        payload: {
          engine: "openai-cli",
          model: "beta",
          effort: "medium",
          capability,
        },
      });
    const structured = {
      provider: "openai",
      model: "beta",
      modelReportedByEngine: false,
      reasoningEffort: "medium",
      searchEvidence: [],
      text: '{"vaenyx_probe":"ok"}',
    };
    vi.mocked(codex.runCodexRelay).mockResolvedValueOnce(structured);
    expect((await prove("structured_output")).json()).toMatchObject({
      status: "ok",
      capability: "structured_output",
    });
    vi.mocked(codex.runCodexRelay).mockResolvedValueOnce(structured);
    expect(
      (await run({ ...chosen, capability: "structured_output" })).json(),
    ).toMatchObject({
      selection_source: "app",
      requested_model: "beta",
      structured: { vaenyx_probe: "ok" },
    });
    vi.mocked(codex.runCodexRelay).mockResolvedValueOnce({
      ...structured,
      text: '{"url":"https://www.w3.org/"}',
    });
    expect((await prove("web_search")).json()).toMatchObject({
      status: "failed",
      capability: "web_search",
    });
    vi.mocked(codex.runCodexRelay).mockResolvedValueOnce({
      ...structured,
      searchEvidence: [{ url: "https://www.w3.org/" }],
    });
    expect((await prove("web_search")).json()).toMatchObject({
      status: "ok",
      capability: "web_search",
    });
    expect(vi.mocked(codex.runCodexRelay).mock.calls.at(-1)?.[3]).toBe(true);
    expect((await prove("document_analysis")).json()).toMatchObject({
      status: "failed",
      capability: "document_analysis",
    });
    expect(vi.mocked(codex.runCodexRelay).mock.calls.at(-1)?.[1]).toHaveLength(
      1,
    );
    expect((await run(chosen)).json()).toMatchObject({
      selection_source: "app",
      requested_model: "beta",
    });
    expect((await run({})).json().requested_model).toBe("alpha");
    const other = (await route(b.headers)).json();
    expect(
      (
        await run({ ...chosen, routing_revision: other.revision }, b.headers)
      ).json().error,
    ).toBe("RELAY_MODEL_TEST_REQUIRED");
    expect(
      (
        await run(chosen, { ...a.headers, authorization: "Bearer " + token })
      ).json().error,
    ).toBe("RELAY_SELECTION_MANAGED");
    writeEngineChoice(config.secretsDirectory, "relaySubscription", "primary", {
      provider: "codex",
      model: "beta",
    });
    expect((await run({})).json().error).toBe("RELAY_ROUTING_CHANGED");
    expect((await route(b.headers)).json().primary.model).toBe("beta");
    writeEngineChoice(config.secretsDirectory, "relaySubscription", "primary", {
      provider: "codex",
    });
    expect((await route(b.headers)).json().primary.model).toBe("alpha");
    writeEngineChoice(config.secretsDirectory, "relaySubscription", "primary", {
      provider: "other",
      model: "fee",
    });
    expect((await route(b.headers)).json().primary).toBeNull();
    expect(
      (
        await app.inject({
          method: "DELETE",
          url: "/v1/app-profiles/" + a.id,
          headers: { cookie },
        })
      ).statusCode,
    ).toBeLessThan(300);
    expect(codex.disconnectCodexProfile).toHaveBeenCalledWith(a.id);
    expect((await route(a.headers)).statusCode).toBe(401);
    expect((await route(b.headers)).statusCode).toBe(200);
  });
  it("denies unapproved CORS even when general application CORS permits that origin", async () => {
    const preflight = await app.inject({
      method: "OPTIONS",
      url: "/v1/relay/connect/exchange",
      headers: { origin, "access-control-request-method": "POST" },
    });
    expect(preflight.statusCode).toBe(403);
    expect(preflight.headers["access-control-allow-origin"]).toBeUndefined();
    const began = await start();
    expect(began.statusCode).toBe(303);
    expect(began.headers["access-control-allow-origin"]).toBeUndefined();
    expect(began.headers["cache-control"]).toBe("no-store");
    expect(began.body).not.toContain(token);
    expect(String(began.headers.location)).not.toContain(fields.state);
    const afterStart = await app.inject({
      method: "OPTIONS",
      url: "/v1/relay/connect/exchange",
      headers: { origin, "access-control-request-method": "POST" },
    });
    expect(afterStart.statusCode).toBe(403);
  });
  it("requires Tailnet and a unique, bounded form payload", async () => {
    const outside = await app.inject({
      method: "POST",
      url: "/v1/relay/connect/start",
      headers: { origin, "content-type": "application/x-www-form-urlencoded" },
      payload: new URLSearchParams(fields).toString(),
    });
    expect(outside.statusCode).toBe(403);
    expect(outside.json().error).toBe("RELAY_TAILNET_REQUIRED");
    expect((await start("&state=duplicate")).statusCode).toBe(400);
    expect((await start("&unexpected=value")).statusCode).toBe(400);
    const json = await app.inject({
      method: "POST",
      url: "/v1/relay/connect/start",
      headers: { ...tailnet, origin },
      payload: fields,
    });
    expect(json.statusCode).toBe(400);
  });
  it("requires Owner authentication and rejects cross-site approval", async () => {
    const begun = await start(),
      id = new URL(
        String(begun.headers.location),
        "https://core.example",
      ).searchParams.get("connect")!;
    const url = "/v1/app-profiles/connect/" + id;
    expect((await app.inject({ method: "GET", url })).statusCode).toBe(401);
    const before = await app.inject({
      method: "GET",
      url,
      headers: { cookie },
    });
    expect(before.json().status).toBe("pending");
    expect(before.body).not.toContain(token);
    const hostile = await app.inject({
      method: "POST",
      url: url + "/approve",
      headers: { cookie, "sec-fetch-site": "cross-site" },
      payload: { profile_id: profileId, confirmed_origin: origin },
    });
    expect(hostile.statusCode).toBe(403);
    const denied = await app.inject({
      method: "POST",
      url: url + "/deny",
      headers: { cookie },
      payload: {},
    });
    expect(denied.json().status).toBe("denied");
  });
  it("enables only the approved origin and atomically exchanges the existing key once", async () => {
    const grant = await approve();
    expect(grant.return_uri).toBe(returnUri);
    expect(grant.state).toBe(fields.state);
    const allowed = await app.inject({
      method: "OPTIONS",
      url: "/v1/relay/connect/exchange",
      headers: { origin, "access-control-request-method": "POST" },
    });
    expect(allowed.statusCode).toBe(204);
    expect(allowed.headers["access-control-allow-origin"]).toBe(origin);
    expect(allowed.headers["access-control-allow-credentials"]).toBeUndefined();
    const hostile = await app.inject({
      method: "OPTIONS",
      url: "/v1/relay/connect/exchange",
      headers: {
        origin: "https://other.example",
        "access-control-request-method": "POST",
      },
    });
    expect(hostile.statusCode).toBe(403);
    expect(hostile.headers["access-control-allow-origin"]).toBeUndefined();
    expect(
      (await exchange(grant.code, { code_verifier: "x".repeat(43) }))
        .statusCode,
    ).toBe(403);
    const both = await Promise.all([
      exchange(grant.code),
      exchange(grant.code),
    ]);
    expect(both.filter((r) => r.statusCode === 200)).toHaveLength(1);
    const success = both.find((r) => r.statusCode === 200)!;
    expect(success.json()).toMatchObject({
      version: 1,
      token,
      profile_id: profileId,
      key_version: 1,
    });
    expect(success.headers["cache-control"]).toBe("no-store");
    const current = await app.inject({
      method: "GET",
      url: "/v1/relay/profile",
      headers: { ...tailnet, authorization: "Bearer " + token },
    });
    expect(current.statusCode).toBe(200);
  });
  it("does not let a Custom Mode approve or inspect a connection", async () => {
    const begun = await start(),
      id = new URL(
        String(begun.headers.location),
        "https://core.example",
      ).searchParams.get("connect")!;
    const mode = await app.inject({
      method: "POST",
      url: "/v1/modes",
      headers: { cookie },
      payload: { name: "Restricted" },
    });
    const entered = await app.inject({
      method: "POST",
      url: "/v1/mode/switch",
      headers: { cookie },
      payload: { modeId: mode.json().id },
    });
    expect(entered.statusCode).toBe(200);
    expect((await app.inject({
      method: "PUT", url: "/v1/app-profiles/" + profileId + "/display-name",
      headers: { cookie, "x-vaenyx-action": "1" }, payload: { displayName: "Blocked" },
    })).statusCode).toBe(403);
    const path = "/v1/app-profiles/connect/" + id;
    expect(
      (await app.inject({ method: "GET", url: path, headers: { cookie } }))
        .statusCode,
    ).toBe(403);
    expect(
      (
        await app.inject({
          method: "POST",
          url: path + "/approve",
          headers: { cookie },
          payload: { profile_id: profileId, confirmed_origin: origin },
        })
      ).statusCode,
    ).toBe(403);
  });
});
