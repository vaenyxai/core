import { test, expect } from "@playwright/test";
import { resolve } from "node:path";
import { build } from "esbuild";

// No connection to either real port. Every URL is fulfilled or aborted here.
test.use({ serviceWorkers: "block", trace: "off" });
test("owner hands only a selected draft to a simulated local desktop", async ({
  page,
}, info) => {
  const home = "http://localhost:3000";
  const desktop = "http://127.0.0.1:18889";
  const remote = "https://remote.example.test";
  const token = "synthetic-session";
  const version = { protocol: 1, version: "test" };
  const { outputFiles } = await build({
    stdin: {
      loader: "tsx",
      resolveDir: resolve("apps/web/src"),
      contents: `
      import {createRoot} from "react-dom/client";
      import "./styles.css";
      import {ForgeEntry} from "./forge-workspace";
      createRoot(document.getElementById("app")).render(<ForgeEntry zh={location.protocol==="https:"} blocked={false} />);
    `,
    },
    jsx: "automatic",
    format: "esm",
    bundle: true,
    write: false,
    outdir: "out",
    define: { "process.env.NODE_ENV": '"production"' },
  });
  const calls = [];
  let owner = true,
    busy = true,
    reject = 409,
    checks = 0;
  await page.route("**/*", async (route) => {
    const req = route.request();
    const { origin, pathname } = new URL(req.url());
    if (origin === home || origin === remote) {
      if (pathname === "/")
        return route.fulfill({
          contentType: "text/html",
          headers: {
            "Content-Security-Policy":
              "default-src 'self'; connect-src 'self' " +
              ["pair", "status", "draft", "disconnect"]
                .map((p) => desktop + "/v1/" + p)
                .join(" "),
          },
          body: '<!doctype html><link rel="stylesheet" href="/app.css"><div id="app"></div><script type="module" src="/app.js"></script>',
        });
      if (pathname === "/vaenyx-mark.svg")
        return route.fulfill({ path: "apps/web/public/vaenyx-mark.svg" });
      if (pathname === "/app.js" || pathname === "/app.css") {
        const js = pathname.endsWith(".js");
        return route.fulfill({
          contentType: js ? "text/javascript" : "text/css",
          body: outputFiles.find((f) => f.path.endsWith(js ? ".js" : ".css"))
            .text,
        });
      }
      if (pathname === "/v1/forge/local-owner") {
        expect(req.headers()["x-vaenyx-action"]).toBe("1");
        expect(req.postData()).toBeNull();
        checks++;
        return route.fulfill({ status: owner ? 204 : 403 });
      }
    }
    if (origin !== desktop) return route.abort();
    const headers = {
      "Access-Control-Allow-Origin": home,
      "Access-Control-Allow-Methods": "POST",
      "Access-Control-Allow-Headers": "Content-Type, Authorization",
      "Cache-Control": "no-store",
    };
    if (req.method() === "OPTIONS")
      return route.fulfill({ status: 204, headers });
    const action = pathname.slice(4);
    calls.push(action);
    expect(req.method()).toBe("POST");
    expect(req.headers().origin).toBe(home);
    expect(req.headers().cookie).toBeUndefined();
    expect(req.headers().referer).toBeUndefined();
    expect(req.headers().authorization).toBe(
      action === "pair" ? undefined : "Bearer " + token,
    );
    expect(req.postDataJSON()).toEqual(
      action === "pair"
        ? { code: "01234567" }
        : action === "draft"
          ? { text: "Design a sample card." }
          : {},
    );
    if (action === "pair")
      return route.fulfill({ headers, json: { ...version, token } });
    if (action === "status")
      return route.fulfill({ headers, json: { ...version, busy } });
    if (action === "draft") {
      if (reject === -1) return route.abort();
      return route.fulfill({
        headers,
        status: reject,
        json: { accepted: reject === 200 },
      });
    }
    if (action === "disconnect")
      return route.fulfill({ headers, json: { ok: true } });
    return route.abort();
  });
  page.setDefaultTimeout(5000);
  await page.clock.install();
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(home);
  const btn = (name) => page.getByRole("button", { name, exact: true });
  const pair = async () => {
    await btn("Connect Desktop Forge").click();
    const code = page.getByLabel("Pairing Code");
    await code.fill("123");
    await expect(btn("Pair")).toBeDisabled();
    await code.fill("01234567");
    await btn("Pair").click();
    await expect(btn("Check")).toBeEnabled();
  };
  const draft = page.getByLabel("Project Notes");
  const send = btn("Send Current Draft");
  const status = page.locator(".forge-desktop small");
  const sample = "Design a sample card.";
  await btn("Forge").click();
  await draft.fill("Earlier note kept on this page.");
  await draft.press("Enter");
  await draft.fill(sample);
  expect(calls).toEqual([]);
  await pair();
  await expect(send).toBeDisabled();
  busy = false;
  await btn("Check").click();
  await expect(send).toBeEnabled();
  await page.screenshot({ path: info.outputPath("forge-local-ready.png") });
  await draft.fill("x".repeat(4001));
  await expect(send).toBeDisabled();
  await draft.fill(sample);
  await send.click();
  await expect(status).toContainText("declined");
  reject = 200;
  await send.click();
  await expect(status).toContainText("accepted");
  await expect(send).toBeDisabled();
  await expect(draft).toHaveValue(sample);
  expect(calls).toEqual(["pair", "status", "status", "draft", "draft"]);
  expect(checks).toBe(calls.length);
  expect(
    await page.evaluate(
      () =>
        localStorage.length + sessionStorage.length + document.cookie.length,
    ),
  ).toBe(0);
  await btn("Disconnect").click();
  await expect(status).toContainText("Disconnected.");
  expect(calls.at(-1)).toBe("disconnect");
  await pair();
  await page.clock.fastForward(901000);
  await expect(status).toContainText("expired");
  await pair();
  owner = false;
  await btn("Check").click();
  await expect(status).toContainText("Access denied");
  expect(checks).toBe(calls.length + 1);
  owner = true;
  await pair();
  await draft.fill("");
  await draft.fill(sample);
  reject = -1;
  await send.click();
  await expect(status).toContainText("Delivery unknown");
  await expect(send).toBeDisabled();
  await page.clock.fastForward(61000);
  expect(calls.filter((c) => c === "draft")).toHaveLength(3);
  await page
    .locator(".forge-bar")
    .getByRole("button", { name: "Vaenyx" })
    .click();
  await btn("Forge").click();
  await expect(btn("Connect Desktop Forge")).toBeVisible();
  const count = checks;
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(remote);
  await btn("Forge").click();
  await expect(page.locator(".forge-offline")).toContainText("桌面未连接");
  await expect(page.locator(".forge-desktop")).toHaveCount(0);
  expect(checks).toBe(count);
});
