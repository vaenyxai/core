import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { expect, it, vi } from "vitest";
import { loadMethodExamples } from "../src/modules/core/methods.js";
vi.mock("../src/modules/core/methods.js", async (importOriginal) => {
  const real =
    await importOriginal<typeof import("../src/modules/core/methods.js")>();
  return {
    ...real,
    executeMethod: vi.fn(async (_method, examples) => {
      if (!examples.length) throw Error("Missing examples");
      return {
        output: examples[0].output,
        outputValid: true,
        webSearchUsed: false,
        raw: "",
      };
    }),
  };
});
import { buildApp } from "../src/app.js";
import type { AppConfig } from "../src/config.js";

it("keeps list data scoped, guards revisions and checks the tool before a chat run", async () => {
  const dataDirectory = mkdtempSync(resolve(tmpdir(), "vaenyx-family-test-"));
  const repositoryRoot = resolve("../..");
  const config = {
    repositoryRoot,
    dataDirectory,
    databasePath: resolve(dataDirectory, "test.db"),
    migrationsDirectory: resolve("migrations"),
    libraryDirectory: resolve(dataDirectory, "library/methods"),
    routinesDirectory: resolve(dataDirectory, "library/routines"),
    secretsDirectory: resolve(dataDirectory, "secrets"),
    backupsDirectory: resolve(dataDirectory, "backups"),
    webDistDirectory: resolve(dataDirectory, "missing-web"),
    docsDirectory: resolve(repositoryRoot, "docs"),
    host: "127.0.0.1",
    port: 3197,
    mode: "test",
    updateProbe: true,
    corsOrigins: [],
    logLevel: "silent",
    version: "test",
    publish: null,
    googleOAuth: null,
    publishServiceUrl: null,
    catalogueBaseUrl: "https://example.invalid",
  } as AppConfig;
  const app = await buildApp(config);
  const path = "/v1/family-home";
  try {
    expect((await app.inject({ url: path })).statusCode).toBe(401);
    const setup = await app.inject({
      method: "POST",
      url: "/v1/setup",
      payload: { name: "Test Owner", password: "test-password-only" },
    });
    const headers = {
      cookie: String(setup.headers["set-cookie"]).split(";")[0]!,
    };
    const post = (url: string, payload: Record<string, unknown>) =>
      app.inject({ method: "POST", url, payload, headers });
    const home = async (target = "") =>
      (await app.inject({ url: path + target, headers })).json();
    expect((await home()).pins).toHaveLength(4);
    const ownerList = {
      action: "lists",
      modeId: null,
      revision: 0,
      lists: [{ name: "Test", items: [{ text: "Milk", done: false }] }],
    };
    expect((await post(path, ownerList)).statusCode).toBe(200);
    expect((await post(path, ownerList)).statusCode).toBe(409);
    const chatPath = "/v1/ask-vaenyx/conversations";
    const sampleChat = (await post(chatPath, { title: "Voice" })).json().id;
    const chatUrl = chatPath + "/" + sampleChat;
    const vague = { content: "我想做个按钮" };
    const question = (await post(chatUrl + "/classify", vague)).json();
    expect(question.decision).toBe("clarify-create");
    expect(question.clarifyQuestion).toContain("做什么");
    const ask = await post(chatUrl + "/messages/stream", {
      ...vague,
      clarifyCreate: question.clarifyQuestion,
    });
    expect(ask.body).toContain(question.clarifyQuestion);
    const answer = { content: "把我说的中文翻译成英文" };
    const ready = (await post(chatUrl + "/classify", answer)).json();
    expect(ready.decision).toBe("create-routine");
    expect(ready.createDescription).toContain(answer.content);
    const receipt = await post(chatUrl + "/messages/stream", {
      ...answer,
      suggestCreate: "routine",
    });
    expect(receipt.body).toContain("才会保存");
    expect(receipt.body).not.toContain("已保存");
    expect((await home()).pins).toHaveLength(4);
    const ownerChat = (await post(chatPath, { title: "Owner" })).json().id;
    const missing = await post(chatPath + "/" + ownerChat + "/routine-run", {
      inlineToolId: "missing",
      content: "x",
    });
    expect(missing.statusCode).toBe(404);
    const tool = "vaenyx-family-notices";
    const sample = loadMethodExamples(config.libraryDirectory, tool)[0]!;
    const run = await post(chatPath + "/" + ownerChat + "/routine-run", {
      inlineToolId: tool,
      content: "Check notice",
      input: sample.input,
    });
    expect(run.statusCode, run.body).toBe(200);
    const history = (
      await app.inject({
        url: chatPath + "/" + ownerChat + "/routine-data",
        headers,
      })
    ).json();
    const chatMessages = (
      await app.inject({
        url: chatPath + "/" + ownerChat + "/messages",
        headers,
      })
    ).json();
    expect(chatMessages.map((m: { role: string }) => m.role)).toEqual([
      "owner",
      "assistant",
    ]);
    expect(history.inline[chatMessages[1].id]).toBe(history.gallery[0].id);
    expect(history.gallery[0].output).toEqual(sample.output);
    expect(history.journal[0].content).toEqual(sample.input);
    expect(
      (
        await post(chatPath + "/" + ownerChat + "/routine-run", {
          content: "next",
        })
      ).statusCode,
    ).toBe(400);
    const modeId = (
      await post("/v1/modes", { name: "Family", lockSettings: true })
    ).json().id;
    expect(modeId).toBeTruthy();
    const layout = {
      modeId,
      action: "layout",
      revision: 0,
      pins: ["@lists"],
      hints: false,
      icon: "moon",
    };
    expect(
      (await post(path, { ...layout, pins: ["not-installed"] })).statusCode,
    ).toBe(400);
    expect((await post(path, layout)).statusCode).toBe(200);
    const enter = async (id: string | null) =>
      expect((await post("/v1/mode/switch", { modeId: id })).statusCode).toBe(
        200,
      );
    await enter(modeId);
    expect(await home()).toMatchObject({
      modeId,
      lists: [],
      icon: "moon",
      pins: ["@lists"],
    });
    expect((await post(path, { ...layout, revision: 1 })).statusCode).toBe(403);
    expect((await post(path, { ...ownerList, revision: 1 })).statusCode).toBe(
      403,
    );
    expect(
      (
        await post(path, {
          ...ownerList,
          modeId,
          revision: 1,
          lists: [{ name: "Family", items: [] }],
        })
      ).statusCode,
    ).toBe(200);
    const id = "vaenyx-dinner-planner";
    expect((await post(chatPath, { routineId: id })).statusCode).toBe(404);
    expect(
      (
        await app.inject({
          url: chatPath + "/" + ownerChat + "/routine-data",
          headers,
        })
      ).statusCode,
    ).toBe(404);
    const chat = (await post(chatPath, { title: "Family" })).json();
    expect(
      (
        await post("/v1/creation-drafts", {
          kind: "routine",
          description: "帮我做个按钮，把我说的中文翻译成英文",
        })
      ).statusCode,
    ).toBe(403);
    expect(
      (await post(chatPath + "/" + chat.id + "/routine-draft", {})).statusCode,
    ).toBe(403);
    expect(
      (
        await post("/v1/tasks", {
          projectId: "general",
          request: "Check",
          sourceChatId: ownerChat,
        })
      ).statusCode,
    ).toBe(400);
    const ownTask = await post("/v1/tasks", {
      projectId: "general",
      request: "Check",
      sourceChatId: chat.id,
    });
    expect(ownTask.statusCode).toBe(200);
    expect(ownTask.json().sourceChatId).toBe(chat.id);
    expect(
      (
        await post(chatPath + "/" + chat.id + "/routine-run", {
          inlineToolId: id,
          content: "eggs",
        })
      ).statusCode,
    ).toBe(404);
    expect((await post("/v1/mode/exit", {})).statusCode).toBe(200);
    expect((await home()).lists).toEqual(ownerList.lists);
    expect((await home("?modeId=" + modeId)).lists).toEqual([]);
    expect(
      (
        await post(path, { ...layout, revision: 2, pins: ["@lists", id] })
      ).json().lists,
    ).toEqual([]);
    await enter(modeId);
    expect((await home()).lists).toEqual([{ name: "Family", items: [] }]);
  } finally {
    await app.close();
    rmSync(dataDirectory, { recursive: true, force: true });
  }
});
