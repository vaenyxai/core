import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { expect, it } from "vitest";
import { buildApp } from "../src/app.js";

it("only the direct local owner can enter the desktop draft channel", async () => {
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

  try {
    const host = "localhost:3000";
    const url = "/v1/forge/local-owner";
    const headers = {
      host,
      "sec-fetch-site": "same-origin",
      "x-vaenyx-action": "1",
    };
    expect((await app.inject({ url, headers })).statusCode).toBe(403);
    const setup = await app.inject({
      method: "POST",
      url: "/v1/setup",
      payload: { name: "Owner", password: "synthetic-test-password" },
    });
    const cookie = String(setup.headers["set-cookie"]).split(";")[0]!;
    const auth = { ...headers, cookie };
    const policy = async (h: Record<string, string>, page = "/") =>
      String(
        (await app.inject({ url: page, headers: h })).headers[
          "content-security-policy"
        ],
      );
    for (const hostname of [host, "127.0.0.1:3000"]) {
      const h = { ...auth, host: hostname };
      const answer = await app.inject({ url, headers: h });
      expect(answer.statusCode).toBe(204);
      expect(answer.body).toBe("");
      expect(answer.headers["cache-control"]).toBe("no-store");
      expect(answer.headers["access-control-allow-origin"]).toBeUndefined();
      const csp = await policy(h);
      expect(csp.match(/http:\/\/127\.0\.0\.1:18889[^; ]*/g)).toEqual(
        ["pair", "status", "draft", "disconnect"].map(
          (p) => "http://127.0.0.1:18889/v1/" + p,
        ),
      );
    }
    for (const h of [
      { ...auth, host: "remote.example.test" },
      { ...auth, host: "localhost:3198" },
      { ...auth, "cf-ray": "test" },
      { ...auth, "tailscale-user-login": "test" },
      { ...auth, "x-forwarded-for": "127.0.0.1" },
      { ...auth, via: "proxy" },
    ]) {
      expect((await app.inject({ url, headers: h })).statusCode).toBe(403);
      expect(await policy(h)).not.toContain("18889");
    }
    expect(await policy(auth, "/?connect=invalid")).not.toContain("18889");
    expect(
      (
        await app.inject({
          url,
          headers: { ...auth, "sec-fetch-site": "cross-site" },
        })
      ).statusCode,
    ).toBe(403);
    expect(
      (await app.inject({ url, headers: auth, remoteAddress: "192.0.2.7" }))
        .statusCode,
    ).toBe(403);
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
    expect((await app.inject({ url, headers: auth })).statusCode).toBe(403);
  } finally {
    await app.close();
    rmSync(path, { recursive: true, force: true });
  }
});
