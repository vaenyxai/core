import { randomUUID } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import { resetLoginThrottle } from "../src/modules/guard/rate-limit.js";

describe("Owner-approved app action routes", () => {
  let app: Awaited<ReturnType<typeof buildApp>>;
  let path: string;
  let cookie: string;
  let token: string;
  let profileId: string;
  const actions = [{ id: "item.set", kind: "write", label: "Set item" }];
  const tailnet = { "tailscale-user-login": "synthetic@example.test" };
  const owner = () => ({ cookie, "x-vaenyx-action": "1" });
  const relay = () => ({ ...tailnet, authorization: "Bearer " + token });
  const post = (
    url: string,
    headers: Record<string, string>,
    payload: object,
  ) => app.inject({ method: "POST", url, headers, payload });
  const register = "/v1/relay/actions/register";
  const claim = "/v1/relay/actions/claim";
  const complete = "/v1/relay/actions/complete";
  const list = "/v1/app-actions";
  const approve = list + "/approve";
  const cancel = list + "/cancel";
  const approval = (revision: string) => ({
    profileId,
    revision,
    actionId: "item.set",
    kind: "write",
    input: "Set count to 5",
    requestId: randomUUID(),
    approved: true,
  });

  beforeEach(async () => {
    path = mkdtempSync(join(tmpdir(), "vaenyx-action-http-test-"));
    for (const dir of ["db", "backups", "library", "routines", "secrets"])
      mkdirSync(join(path, dir));
    app = await buildApp({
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
      port: 0,
      version: "test",
      webDistDirectory: join(path, "missing-dist"),
      secretsDirectory: join(path, "secrets"),
      publish: null,
      googleOAuth: null,
      publishServiceUrl: null,
    });
    const setup = await post(
      "/v1/setup",
      {},
      { name: "Owner", password: "synthetic-test-password" },
    );
    cookie = String(setup.headers["set-cookie"]).split(";")[0]!;
    const created = await post(
      "/v1/app-profiles",
      { cookie },
      { name: "Example App", kind: "relay" },
    );
    expect(created.statusCode).toBe(200);
    token = created.json().token;
    profileId = created.json().profile.id;
  });
  afterEach(async () => {
    await app?.close();
    resetLoginThrottle();
    if (path) rmSync(path, { recursive: true, force: true });
  });

  it("requires the correct identity and a direct Owner session in User Mode", async () => {
    expect((await app.inject({ url: list })).statusCode).toBe(401);
    expect((await app.inject({ url: list, headers: relay() })).statusCode).toBe(
      401,
    );
    expect(
      (
        await app.inject({
          url: list,
          headers: { cookie, "x-forwarded-for": "192.0.2.1" },
        })
      ).statusCode,
    ).toBe(403);
    expect((await post(register, tailnet, { actions })).statusCode).toBe(401);
    expect(
      (
        await post(
          register,
          { authorization: relay().authorization },
          { actions },
        )
      ).statusCode,
    ).toBe(403);
    const { revision } = (await post(register, relay(), { actions })).json();
    const body = approval(revision);
    expect((await post(approve, { cookie }, body)).statusCode).toBe(403);
    expect(
      (await post(approve, { ...owner(), ...tailnet }, body)).statusCode,
    ).toBe(403);
    expect(
      (
        await post(
          approve,
          { ...owner(), "sec-fetch-site": "cross-site" },
          body,
        )
      ).statusCode,
    ).toBe(403);
    expect(
      (await post(approve, { ...owner(), "x-forwarded-proto": "https" }, body))
        .statusCode,
    ).toBe(403);
    const mode = await post(
      "/v1/modes",
      { cookie },
      { name: "Guest", rules: "Be brief." },
    );
    expect(
      (await post("/v1/mode/switch", { cookie }, { modeId: mode.json().id }))
        .statusCode,
    ).toBe(200);
    expect(
      (await app.inject({ url: list, headers: { cookie } })).statusCode,
    ).toBe(403);
    expect((await post(approve, owner(), body)).statusCode).toBe(403);
  });

  it("delivers only approved work once, reports results, and clears state on rotation", async () => {
    const registered = await post(register, relay(), { actions });
    expect(registered.statusCode).toBe(200);
    const { revision } = registered.json();
    const body = approval(revision);
    expect((await post(claim, relay(), { revision })).json()).toEqual({
      request: null,
    });
    expect(
      (await post(approve, owner(), { ...body, kind: "read" })).statusCode,
    ).toBe(409);
    const cancelled = approval(revision);
    expect((await post(approve, owner(), cancelled)).statusCode).toBe(200);
    expect(
      (await post(cancel, owner(), { id: cancelled.requestId })).json().status,
    ).toBe("cancelled");
    const { id } = (await post(approve, owner(), body)).json();
    expect(id).toBe(body.requestId);
    expect(
      (await post(claim, relay(), { revision })).json().request,
    ).toMatchObject({ id, kind: "write", input: body.input });
    expect((await post(claim, relay(), { revision })).json()).toEqual({
      request: null,
    });
    expect((await post(cancel, owner(), { id })).statusCode).toBe(409);
    const receipt = { revision, id, ok: true, result: "Updated" };
    expect((await post(complete, relay(), receipt)).json()).toEqual({
      accepted: true,
    });
    const view = await app.inject({ url: list, headers: { cookie } });
    expect(view.json().requests[0]).toMatchObject({
      id,
      status: "completed",
      result: "Updated",
    });
    expect(view.body).not.toContain(token);
    expect(view.body).not.toContain("token_hash");
    const rotated = await app.inject({
      method: "POST",
      url: "/v1/relay/profile/key/rotate",
      headers: relay(),
    });
    expect(rotated.statusCode).toBe(200);
    expect((await post(claim, relay(), { revision })).statusCode).toBe(401);
    expect(
      (await app.inject({ url: list, headers: { cookie } })).json(),
    ).toEqual({ apps: [], requests: [] });
  });
  it("keeps reminder changes and routine layouts behind the active session", async () => {
    const url = "/v1/goal-reminders";
    const payload = { quietStart: "23:00", quietEnd: "07:00", level: "daily" };
    expect((await app.inject({ url })).statusCode).toBe(401);
    expect(
      (await app.inject({ url: "/v1/routine-spaces", headers: relay() }))
        .statusCode,
    ).toBe(401);
    const update = await app.inject({
      method: "PUT",
      url,
      headers: { cookie },
      payload,
    });
    expect(update.statusCode).toBe(200);
    expect((await app.inject({ url, headers: { cookie } })).json()).toEqual(
      payload,
    );
    const mode = await post(
      "/v1/modes",
      { cookie },
      { name: "Guest", rules: "Brief." },
    );
    expect(
      (await post("/v1/mode/switch", { cookie }, { modeId: mode.json().id }))
        .statusCode,
    ).toBe(200);
    expect((await app.inject({ url, headers: { cookie } })).json().level).toBe(
      "due",
    );
    expect(
      (
        await app.inject({ url: "/v1/routine-spaces", headers: { cookie } })
      ).json(),
    ).toEqual([]);
    expect(
      (
        await app.inject({
          method: "PUT",
          url: "/v1/routine-spaces",
          headers: { cookie },
          payload: { threadId: "other", layout: "latest" },
        })
      ).statusCode,
    ).toBe(400);
  });
});
