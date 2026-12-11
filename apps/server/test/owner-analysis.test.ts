import Fastify from "fastify";
import { afterEach, describe, it, expect, vi } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import type { AppConfig } from "../src/config.js";
import { createDatabase } from "../src/db/database.js";
import { createOwner, createSession } from "../src/modules/guard/auth.js";
import { registerOwnerAnalysis } from "../src/modules/gateway/owner-analysis.js";

const mock = vi.hoisted(() => ({
  revision: "route1",
  connected: true,
  run: vi.fn(),
}));
vi.mock("../src/modules/core/relay-routing.js", () => ({
  resolveAppRoute: () => ({
    request: { engine: "openai-cli", model: "test-model", effort: "high" },
    binding: { revision: mock.revision },
  }),
}));
vi.mock("../src/modules/core/relay.js", async (imported) => ({
  ...(await imported<typeof import("../src/modules/core/relay.js")>()),
  runRelay: mock.run,
  readRelayConfig: () => ({ enabled: true }),
  relayProfileEngineStatus: () => ({
    engines: [{ id: "openai-cli", connected: mock.connected }],
  }),
}));
const origin = "https://app.example.test";
const cleanup: Array<() => Promise<void>> = [];
afterEach(async () => {
  for (const close of cleanup.splice(0)) await close();
  vi.useRealTimers();
  mock.run.mockReset();
  mock.revision = "route1";
  mock.connected = true;
});
async function fixture() {
  const root = mkdtempSync(join(tmpdir(), "vaenyx-owner-window-"));
  const config = {
    port: 3000,
    dataDirectory: root,
    databasePath: join(root, "test.db"),
    migrationsDirectory: resolve("migrations"),
    backupsDirectory: join(root, "backups"),
    secretsDirectory: join(root, "secrets"),
  } as AppConfig;
  const database = createDatabase(config);
  const owner = createOwner(database, "Test owner", "fixture-password");
  database.sqlite
    .prepare(
      "INSERT INTO app_profiles (id,name,token_hash,token_prefix,kind) VALUES (?,?,?,?,?)",
    )
    .run("one", "Demo", "fixture", "fake", "relay");
  const app = Fastify();
  cleanup.push(async () => {
    await app.close();
    database.close();
    rmSync(root, { recursive: true, force: true });
  });
  app.get("/session", async (req, reply) => {
    createSession(database, owner.id, req, reply);
    return { ok: true };
  });
  registerOwnerAnalysis(app, { database, config });
  const session = async () =>
    String((await app.inject("/session")).headers["set-cookie"]).split(";")[0]!;
  const headers = {
    cookie: await session(),
    host: "localhost:3000",
    origin: "http://localhost:3000",
    "sec-fetch-site": "same-origin",
    "x-owner-window": "1",
  };
  function post(
    path: string,
    payload: object,
    extra: Record<string, string> = {},
    ip = "127.0.0.1",
  ) {
    return app.inject({
      method: "POST",
      url: "/v1/owner-analysis/" + path,
      payload,
      headers: { ...headers, ...extra },
      remoteAddress: ip,
    });
  }
  async function prepare() {
    const r = await post("prepare", { origin });
    expect(r.statusCode).toBe(200);
    expect(r.body).not.toContain("fake");
    expect(r.headers["cache-control"]).toBe("no-store");
    return { id: r.json().id, origin, profile: "one", prompt: "sample" };
  }
  return { post, prepare, session, database };
}
describe("local Owner review", () => {
  it("refuses a proxy, rebinding, remote requests, other sites, missing sessions and disconnected profiles", async () => {
    const { post } = await fixture();
    for (const [key, value] of [
      ["cf-ray", "a"],
      ["x-forwarded-for", ""],
      ["host", "wrong.test"],
      ["origin", origin],
      ["sec-fetch-site", "cross-site"],
      ["x-owner-window", ""],
      ["tailscale-user-login", "example"],
    ] as const)
      expect(
        (await post("prepare", { origin }, { [key]: value })).statusCode,
      ).toBe(403);
    expect(
      (await post("prepare", { origin }, {}, "192.0.2.1")).statusCode,
    ).toBe(403);
    expect((await post("prepare", { origin }, { cookie: "" })).statusCode).toBe(
      401,
    );
    expect(
      (await post("prepare", { origin: "http://site.example" })).statusCode,
    ).toBe(400);
    mock.connected = false;
    expect((await post("prepare", { origin })).statusCode).toBe(409);
    expect(mock.run).not.toHaveBeenCalled();
  });
  it("binds the window to its session and origin and burns it before a single tool-free call", async () => {
    const { post, prepare, session } = await fixture();
    const input = await prepare();
    expect(
      (await post("run", input, { cookie: await session() })).statusCode,
    ).toBe(403);
    expect(
      (await post("run", { ...input, origin: "https://wrong.example" }))
        .statusCode,
    ).toBe(403);
    expect((await post("run", { ...input, tools: ["web"] })).statusCode).toBe(
      400,
    );
    mock.run.mockResolvedValue({
      engine: "openai-cli",
      requested_model: "test-model",
      model: "test-model",
      effort: "high",
      structured: { checked: true },
      fallback_occurred: false,
      ms: 10,
    });
    const results = await Promise.all([post("run", input), post("run", input)]);
    expect(results.map((r) => r.statusCode).sort()).toEqual([200, 403]);
    expect(mock.run).toHaveBeenCalledOnce();
    expect(mock.run.mock.calls[0]?.[2]).toMatchObject({
      engine: "openai-cli",
      appProfileId: "one",
      capability: "structured_output",
      model: "test-model",
      effort: "high",
      files: [],
      prompt: "sample",
    });
  });
  it("refuses expiry, configuration changes, disablement and a lost model response without replay", async () => {
    const { post, prepare, database } = await fixture();
    const input = await prepare();
    mock.revision = "route2";
    expect((await post("run", input)).statusCode).toBe(409);
    const expired = await prepare();
    vi.spyOn(Date, "now").mockReturnValueOnce(Date.now() + 240000);
    expect((await post("run", expired)).statusCode).toBe(403);
    vi.restoreAllMocks();
    const failure = await prepare();
    mock.run.mockRejectedValueOnce(Error("private provider text"));
    const failed = await post("run", failure);
    expect(failed.statusCode).toBe(502);
    expect(failed.body).not.toContain("private");
    expect((await post("run", failure)).statusCode).toBe(403);
    const revoked = await prepare();
    database.sqlite.exec("UPDATE app_profiles SET enabled=0");
    expect((await post("run", revoked)).statusCode).toBe(409);
    expect(mock.run).toHaveBeenCalledOnce();
  });
});
