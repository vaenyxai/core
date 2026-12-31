import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { expect, it, vi } from "vitest";
import { localForgePost } from "../src/modules/gateway/forge-post.js";
vi.mock("../src/modules/gateway/forge-post.js", () => ({
  localForgePost: vi.fn(),
}));
import { buildApp } from "../src/app.js";

it("gates live Forge by owner session, trusted projects and per-action approvals", async () => {
  const path = mkdtempSync(join(tmpdir(), "vaenyx-forge-local-test-"));
  for (const dir of ["db", "backups", "library", "routines", "secrets", "web"])
    mkdirSync(join(path, dir));
  writeFileSync(
    join(path, "web", "index.html"),
    "<!doctype html><title>Forge</title>",
  );
  const app = await buildApp({
    catalogueBaseUrl: "https://example.invalid",
    corsOrigins: [],
    dataDirectory: join(path, "db"),
    databasePath: join(path, "db", "vaenyx.db"),
    backupsDirectory: join(path, "backups"),
    repositoryRoot: path,
    host: "127.0.0.1",
    libraryDirectory: join(path, "library"),
    routinesDirectory: join(path, "routines"),
    docsDirectory: join(path, "docs"),
    logLevel: "silent",
    migrationsDirectory: resolve("migrations"),
    mode: "test",
    port: 3000,
    updateProbe: false,
    instanceLockPath: join(path, "lock"),
    version: "test",
    webDistDirectory: join(path, "web"),
    secretsDirectory: join(path, "secrets"),
    publish: null,
    googleOAuth: null,
    publishServiceUrl: null,
  });

  const pid = "a".repeat(32),
    tid = "b".repeat(32),
    job = "c".repeat(32),
    token = "d".repeat(32);
  const list = {
    version: "1.31.1",
    busy: false,
    projects: [
      {
        id: pid,
        name: "Garden",
        threads: [{ id: tid, title: "Design", archived: false }],
      },
    ],
    job: null as object | null,
    approval: null as object | null,
  };
  const calls: Array<{
    local: boolean;
    client: string;
    request: Record<string, unknown>;
  }> = [];
  let mock: Response | undefined;

  vi.mocked(localForgePost).mockImplementation(async (json, signal) => {
    expect(signal.aborted).toBe(false);
    const body = JSON.parse(json);
    expect(Object.keys(body).sort()).toEqual([
      "client",
      "local",
      "request",
      "version",
    ]);
    expect(body.version).toBe(1);
    expect(body.client).toMatch(/^[a-f0-9]{32}$/);
    calls.push(body);
    if (mock) return mock;
    if (body.request.op === "list") {
      return Response.json(list);
    }
    if (body.request.op === "page")
      return Response.json({ items: [], older: false });
    if (body.request.op === "start") return Response.json({ job });
    return Response.json({ ok: true });
  });

  try {
    const url = "/v1/forge/workspace";
    const local = {
      host: "localhost:3000",
      origin: "http://localhost:3000",
      "sec-fetch-site": "same-origin",
      "x-vaenyx-action": "1",
    };
    const setup = await app.inject({
      method: "POST",
      url: "/v1/setup",
      payload: { name: "Owner", password: "synthetic-test-password" },
    });
    const cookie = String(setup.headers["set-cookie"]).split(";")[0]!;
    const owner = { ...local, cookie };
    const phone = {
      ...owner,
      host: "mini.example.ts.net",
      origin: "https://mini.example.ts.net",
      "x-forwarded-proto": "https",
      "x-forwarded-for": "192.0.2.8",
    };
    const post = (
      payload: Record<string, unknown>,
      headers: Record<string, string> = owner,
    ) => app.inject({ method: "POST", url, headers, payload });
    const query = { op: "list" };
    for (const headers of [
      local,
      { ...owner, origin: "null" },
      { ...owner, origin: "https://untrusted.example" },
      { ...owner, "x-vaenyx-action": "" },
      { ...owner, authorization: "Bearer example" },
      { ...owner, "sec-fetch-site": "cross-site" },
      { ...owner, "x-forwarded-for": "127.0.0.1" },
      { ...phone, origin: "https://other.example.ts.net" },
      { ...owner, cookie: cookie + "; " + cookie },
    ])
      expect((await post(query, headers)).statusCode).toBe(403);
    const start = {
      op: "start",
      pid,
      tid: "",
      mode: "code",
      text: "synthetic",
      requestId: crypto.randomUUID(),
    };
    for (const payload of [
      { ...query, local: true },
      { ...query, client: "chosen" },
      { ...query, url: "http://example.invalid" },
      { op: "exec" },
      { ...start, text: " " },
      { ...start, text: "a".repeat(20001) },
      { ...start, pid: "../app" },
      { ...start, requestId: "bad" },
    ])
      expect((await post(payload)).statusCode).toBe(400);
    expect(
      (await post({ ...start, text: "a".repeat(150000) })).statusCode,
    ).toBe(413);
    expect(calls).toHaveLength(0);
    const result = await post(query);
    expect(result.statusCode).toBe(200);
    expect(result.json()).toEqual(list);
    expect(result.headers["cache-control"]).toBe("no-store");
    expect(result.headers["x-vaenyx-forge-local"]).toBe("1");
    expect(result.headers["access-control-allow-origin"]).toBeUndefined();
    expect(calls[0]?.local).toBe(true);
    const mobile = await post(query, phone);
    expect(mobile.headers["x-vaenyx-forge-local"]).toBe("0");
    expect(calls.at(-1)?.local).toBe(false);
    await post(query, {
      ...owner,
      cookie: cookie + "; other=test",
      "user-agent": "VaenyxWorkspace/2",
    });
    expect(calls.at(-1)?.local).toBe(false);
    expect(calls.at(-1)?.client).toBe(calls[0]?.client);
    const login = await app.inject({
      method: "POST",
      url: "/v1/auth/login",
      payload: { password: "synthetic-test-password" },
    });
    const another = String(login.headers["set-cookie"]).split(";")[0]!;
    expect((await post(query, { ...owner, cookie: another })).statusCode).toBe(
      200,
    );
    expect(calls.at(-1)?.client).not.toBe(calls[0]?.client);
    expect((await post({ ...start, pid: "0".repeat(32) })).statusCode).toBe(
      404,
    );
    expect(
      (await post({ op: "page", pid, tid: "0".repeat(32) })).statusCode,
    ).toBe(404);
    expect(
      (await post({ op: "page", pid, tid, before: "1".repeat(32) })).json(),
    ).toEqual({ items: [], older: false });
    expect((await post(start, phone)).json()).toEqual({ job });
    list.busy = true;
    list.job = {
      id: job,
      pid,
      tid,
      busy: true,
      step: "Test",
      seconds: 1,
      failed: false,
    };
    expect((await post(start)).statusCode).toBe(409);
    expect((await post({ op: "stop", job: "2".repeat(32) })).statusCode).toBe(
      409,
    );
    expect((await post({ op: "steer", job, text: "Review" })).statusCode).toBe(
      200,
    );
    expect((await post({ op: "stop", job })).statusCode).toBe(200);
    const a = {
      pid,
      tid,
      token,
      kind: "projectFiles",
      title: "Review",
      detail: "private",
      files: ["example.ts"],
      desktopOnly: true,
    };
    list.approval = a;
    const approve = { op: "approve", pid, tid, token, allow: true };
    const hidden = (await post(query, phone)).body;
    expect(hidden).not.toContain(token);
    expect(hidden).not.toContain("example.ts");
    expect((await post(approve, phone)).statusCode).toBe(403);
    expect((await post({ ...approve, tid: "3".repeat(32) })).statusCode).toBe(
      409,
    );
    expect((await post({ ...approve, token: "4".repeat(32) })).statusCode).toBe(
      409,
    );
    expect((await post(approve)).statusCode).toBe(200);
    a.desktopOnly = false;
    expect((await post({ ...approve, allow: false }, phone)).statusCode).toBe(
      200,
    );
    expect(calls.filter((c) => c.request.op === "approve")).toHaveLength(2);
    expect(calls.filter((c) => c.request.op === "start")).toHaveLength(1);
    mock = Response.json({ error: "busy", private: "omit" }, { status: 409 });
    expect((await post(query)).json()).toEqual({ error: "busy" });
    for (const bad of [
      Response.json({ ...list, leaked: true }),
      Response.redirect("https://example.invalid"),
      Response.json({ error: "sensitive" }, { status: 500 }),
    ]) {
      mock = bad;
      expect((await post(query)).json()).toEqual({ error: "offline" });
    }
    mock = undefined;
    const mode = await app.inject({
      method: "POST",
      url: "/v1/modes",
      headers: { cookie },
      payload: { name: "Guest", rules: "Brief." },
    });
    expect(
      (
        await app.inject({
          method: "POST",
          url: "/v1/mode/switch",
          headers: { cookie },
          payload: { modeId: mode.json().id },
        })
      ).statusCode,
    ).toBe(200);
    expect((await post(query)).statusCode).toBe(403);
    expect((await post(query, { ...owner, cookie: another })).statusCode).toBe(
      200,
    );
    // A session revoked during the engine preflight cannot approve a change.
    vi.mocked(localForgePost).mockImplementationOnce(async () => {
      await app.inject({
        method: "POST",
        url: "/v1/auth/logout",
        headers: { cookie: another },
      });
      return Response.json(list);
    });
    expect(
      (await post(approve, { ...owner, cookie: another })).statusCode,
    ).toBe(403);
    expect(calls.filter((c) => c.request.op === "approve")).toHaveLength(2);
  } finally {
    vi.resetAllMocks();
    await app.close();
    rmSync(path, { recursive: true, force: true });
  }
});
