import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { desktop } from "./forge-loopback.js";

const session = { token: "sample-only", until: Infinity };
const active = () => true;
const owner = () => new Response(null, { status: 204 });
const request = vi.fn<typeof fetch>();
const signal = new AbortController().signal;
beforeEach(() => {
  vi.stubGlobal("location", new URL("http://127.0.0.1:3000/"));
  vi.stubGlobal("window", { top: 1, self: 1 });
  vi.stubGlobal("navigator", { userAgent: "fixture" });
  vi.stubGlobal("fetch", request.mockReset());
});
afterEach(() => vi.unstubAllGlobals());

it("checks the owner immediately before each transfer and omits credentials to the desktop", async () => {
  request
    .mockResolvedValueOnce(owner())
    .mockResolvedValueOnce(Response.json({ accepted: true }));
  const text = "文🌐".repeat(2000);
  await desktop("draft", session, text, signal, active);
  expect(request.mock.calls[0]).toMatchObject([
    "/v1/forge/local-owner",
    { credentials: "same-origin", cache: "no-store", redirect: "error" },
  ]);
  expect(request.mock.calls[1]).toMatchObject([
    "http://127.0.0.1:18889/v1/draft",
    {
      method: "POST",
      body: JSON.stringify({ text }),
      credentials: "omit",
      redirect: "error",
      cache: "no-store",
      referrerPolicy: "no-referrer",
    },
  ]);
});

it.each([400, 401, 403, 409, 429, 503])(
  "does not retry or echo a desktop rejection (%i)",
  async (status) => {
    request
      .mockResolvedValueOnce(owner())
      .mockResolvedValueOnce(new Response("private detail", { status }));
    await expect(
      desktop("draft", session, "example", signal, active),
    ).rejects.toMatchObject({
      status,
      uncertain: status >= 500,
      message: "forge_unavailable",
    });
    expect(request).toHaveBeenCalledTimes(2);
  },
);

it("never dispatches invalid input, foreign origins, embedded or mobile requests", async () => {
  await expect(
    desktop("pair", null, "1234", signal, active),
  ).rejects.toMatchObject({ status: 400 });
  for (const text of ["   ", "x".repeat(4001)])
    await expect(
      desktop("draft", session, text, signal, active),
    ).rejects.toMatchObject({ status: 400 });
  for (const url of [
    "https://remote.example.test/",
    "http://localhost:3000/?connect=demo",
    "http://localhost:3198/",
    "http://localhost:3000/other",
  ]) {
    vi.stubGlobal("location", new URL(url));
    await expect(
      desktop("status", session, "", signal, active),
    ).rejects.toMatchObject({ status: 403 });
  }
  vi.stubGlobal("location", new URL("http://localhost:3000/"));
  vi.stubGlobal("window", { top: 1, self: 2 });
  await expect(
    desktop("status", session, "", signal, active),
  ).rejects.toMatchObject({ status: 403 });
  vi.stubGlobal("window", { top: 1, self: 1 });
  vi.stubGlobal("navigator", { userAgent: "VaenyxWorkspace/1" });
  await expect(
    desktop("status", session, "", signal, active),
  ).rejects.toMatchObject({ status: 403 });
  expect(request).not.toHaveBeenCalled();
});

it("blocks stale drafts and expired pairings after the asynchronous owner check", async () => {
  request.mockImplementation(async () => owner());
  await expect(
    desktop("draft", session, "old", signal, () => false),
  ).rejects.toMatchObject({ uncertain: false });
  await expect(
    desktop("draft", { ...session, until: 0 }, "demo", signal, active),
  ).rejects.toMatchObject({ status: 401 });
  expect(request.mock.calls.map(([url]) => url)).toEqual([
    "/v1/forge/local-owner",
    "/v1/forge/local-owner",
  ]);
});

it("rejects invalid protocols and treats missing receipt or timeout as unknown", async () => {
  request
    .mockResolvedValueOnce(owner())
    .mockResolvedValueOnce(
      Response.json({ protocol: 2, version: "demo", token: "sample" }),
    );
  await expect(
    desktop("pair", null, "01234567", signal, active),
  ).rejects.toMatchObject({ status: 502 });
  request
    .mockResolvedValueOnce(owner())
    .mockResolvedValueOnce(Response.json({ accepted: false }));
  await expect(
    desktop("draft", session, "note", signal, active),
  ).rejects.toMatchObject({ uncertain: true });
  request
    .mockResolvedValueOnce(owner())
    .mockRejectedValueOnce(new DOMException("timeout", "AbortError"));
  await expect(
    desktop("draft", session, "note", signal, active),
  ).rejects.toMatchObject({ uncertain: true });
  expect(request).toHaveBeenCalledTimes(6);
});
