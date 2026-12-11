import { expect, it, vi, afterEach } from "vitest";
import { startSeries } from "../public/owner-series.js";
afterEach(() => vi.unstubAllGlobals());
async function setup(limit = 2) {
  const site = "https://local.example",
    nonce = "challenge",
    choice = {
      id: "app",
      name: "test",
      model: "model",
      revision: "a",
      effort: "high",
    };
  const elements = {},
    el = (k) => (elements[k] ??= { add() {}, querySelector: () => ({}) });
  const peer = { postMessage: vi.fn() },
    port = { postMessage: vi.fn(), close: vi.fn() };
  let bind;
  const call = vi.fn(async (path) =>
    path === "prepare"
      ? { id: "once", choices: [{ ...choice }] }
      : { answer: {} },
  );
  vi.stubGlobal("Option", class {});
  vi.stubGlobal("document", { querySelector: () => ({}) });
  vi.stubGlobal("window", {
    addEventListener: (_, cb) => {
      bind = cb;
    },
    removeEventListener: vi.fn(),
    setInterval: vi.fn(),
    clearInterval: vi.fn(),
  });
  startSeries({ peer, site, nonce, limit, el, call, say: vi.fn() });
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
  el("profile").value = "app";
  el("run").onclick({ isTrusted: false });
  expect(peer.postMessage).not.toHaveBeenCalled();
  el("run").onclick({ isTrusted: true });
  const event = {
    source: peer,
    origin: site,
    ports: [port],
    data: { type: "series-port", nonce },
  };
  bind({ ...event, origin: "https://other.example" });
  expect(port.onmessage).toBeUndefined();
  bind(event);
  return {
    post: (seq) => port.onmessage({ data: { seq, prompt: "test" } }),
    choice,
    port,
    el,
    runs: () => call.mock.calls.filter(([p]) => p === "run").length,
  };
}
it("timed sessions pass 32 calls and still stop on expiry or cancellation", async () => {
  const now = vi.spyOn(Date, "now").mockReturnValue(100);
  try {
    const s = await setup("timed");
    expect(s.el("run").textContent).toBe("Allow For 45 Minutes");
    for (let i = 1; i <= 35; i++) await s.post(i);
    expect(s.runs()).toBe(35);
    now.mockReturnValue(100 + 45 * 60000);
    await s.post(36);
    expect(s.runs()).toBe(35);
    const other = await setup("timed");
    other.el("cancel").onclick();
    await other.post(1);
    expect(other.runs()).toBe(0);
  } finally {
    now.mockRestore();
  }
});
it("binds one origin and caps calls", async () => {
  const s = await setup();
  await s.post(1);
  await s.post(2);
  await s.post(3);
  expect(s.runs()).toBe(2);
  expect(s.port.close).toHaveBeenCalledOnce();
});
it("stops on replay, cancellation or changed profile", async () => {
  const a = await setup();
  await a.post(1);
  await a.post(1);
  expect(a.runs()).toBe(1);
  const b = await setup();
  b.el("cancel").onclick();
  await b.post(1);
  expect(b.runs()).toBe(0);
  const c = await setup();
  c.choice.revision = "b";
  await c.post(1);
  expect(c.runs()).toBe(0);
});
