import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";

import { afterEach, expect, it, vi } from "vitest";

import { buildApp } from "../src/app.js";
import type { AppConfig } from "../src/config.js";
const temporaryDirectories: string[] = [];

afterEach(() => {
  for (const directory of temporaryDirectories.splice(0)) {
    rmSync(directory, { force: true, recursive: true });
  }
});

function createTestConfig(): AppConfig {
  // Voice assets live beside the database directory. Keep both under this
  // fixture so a pre-existing temporary voice cannot satisfy the preview.
  const root = mkdtempSync(resolve(tmpdir(), "vaenyx-dictation-test-"));
  temporaryDirectories.push(root);
  const dataDirectory = resolve(root, "db");
  mkdirSync(dataDirectory);
  return {
    corsOrigins: [],
    dataDirectory,
    databasePath: resolve(dataDirectory, "vaenyx.db"),
    backupsDirectory: resolve(dataDirectory, "backups"),
    repositoryRoot: resolve("..", ".."),
    host: "127.0.0.1",
    libraryDirectory: resolve("..", "..", "sample-library", "methods"),
    routinesDirectory: resolve("..", "..", "sample-library", "routines"),
    docsDirectory: resolve("..", "..", "docs"),
    logLevel: "silent",
    migrationsDirectory: resolve("migrations"),
    mode: "test",
    port: 3000,
    version: "0.0.0-test",
    webDistDirectory: resolve(dataDirectory, "missing-web-dist"),
    secretsDirectory: resolve(dataDirectory, "secrets"),
    publish: null,
    googleOAuth: null,
    publishServiceUrl: null,
    catalogueBaseUrl: "https://example.invalid",
  } as unknown as AppConfig;
}

async function startWithOwner(): Promise<{
  app: Awaited<ReturnType<typeof buildApp>>;
  cookie: string;
}> {
  const app = await buildApp(createTestConfig());
  const setup = await app.inject({
    method: "POST",
    url: "/v1/setup",
    payload: { name: "Test owner", password: "private-password" },
  });
  return { app, cookie: String(setup.headers["set-cookie"]) };
}

vi.mock("../src/modules/core/voice.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../src/modules/core/voice.js")>()),
  transcribeVoice: vi.fn(async () => "demo"),
  saveVoiceAudio: vi.fn(() => {
    throw new Error("must not save audio");
  }),
}));
it("isolates terms by owner, mode and project and bypasses recording storage", async () => {
  const { app, cookie } = await startWithOwner();
  try {
    const headers = { cookie };
    const owner = (
      await app.inject({ method: "GET", url: "/v1/workspace", headers })
    ).json().owner;
    const project = (
      await app.inject({
        method: "POST",
        url: "/v1/projects",
        headers,
        payload: { name: "Demo", description: "Test case" },
      })
    ).json();
    expect(project.id).toBeTruthy();
    const pair = { from: "Venix", to: "Vaenyx" };
    const post = (action: string, more: Record<string, unknown> = {}) =>
      app.inject({
        method: "POST",
        headers,
        url: "/v1/voice/terms",
        payload: {
          ownerId: owner.id,
          modeId: null,
          projectId: null,
          action,
          pairs: [pair],
          ...more,
        },
      });
    expect((await post("list", { ownerId: "another" })).statusCode).toBe(403);
    expect((await post("list", { modeId: "other" })).statusCode).toBe(403);
    expect((await post("learn", { projectId: "missing" })).statusCode).toBe(
      403,
    );
    expect(
      (
        await post("learn", {
          pairs: [pair, { from: "password", to: "secret" }],
        })
      ).json(),
    ).toEqual([pair]);
    expect((await post("list", { projectId: project.id })).json()).toEqual([]);
    expect((await post("learn", { projectId: project.id })).json()).toEqual([
      pair,
    ]);
    expect((await post("remove")).json()).toEqual([]);
    expect((await post("list", { projectId: project.id })).json()).toEqual([
      pair,
    ]);
    const response = await app.inject({
      method: "POST",
      url: "/v1/voice/transcribe?dictation=1",
      headers: { cookie, "content-type": "audio/wav" },
      payload: Buffer.from("test"),
    });
    expect(response.json()).toEqual({ text: "demo", audioId: "" });
  } finally {
    await app.close();
  }
});
