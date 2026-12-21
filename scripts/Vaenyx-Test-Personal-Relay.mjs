// Offline smoke. Run after npm run build. Every browser request is handled in
// memory. No listener, user's browser session, real subscription or model call.
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync } from "node:fs";
import { rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "@playwright/test";
import { personalReturnPage } from "../packages/relay-client/return.mjs";
import { computerNumber } from "../packages/relay-client/computer-number.mjs";

const root = mkdtempSync(join(tmpdir(), "vaenyx-personal-ui-"));
const appOrigin = "https://app.example",
  pc = "https://computer.example.ts.net";
const make = (name) => {
  const dir = join(root, name);
  mkdirSync(dir, { recursive: true });
  return dir;
};
Object.assign(process.env, {
  NODE_ENV: "test",
  VAENYX_LOG_LEVEL: "silent",
  VAENYX_CORS_ORIGINS: "",
  VAENYX_DATA_DIR: make("db"),
  VAENYX_BACKUPS_DIR: make("backups"),
  VAENYX_SECRETS_DIR: make("secrets"),
  VAENYX_LIBRARY_DIR: make("methods"),
  VAENYX_ROUTINES_DIR: make("routines"),
  VAENYX_CLAUDE_HOME: make("test-claude"),
  VAENYX_CODEX_HOME: make("test-codex"),
  VAENYX_CATALOGUE_URL: "https://invalid.example",
  VAENYX_UPDATE_PROBE: "0",
  VAENYX_TAILSCALE_COMMAND: "",
  VAENYX_CODEX_COMMAND: "",
});
for (const name of [
  "VAENYX_LOCAL_FILE_ALLOWLIST",
  "VAENYX_PUBLISH_SERVICE_URL",
])
  delete process.env[name];
globalThis.fetch = async () => {
  throw Error("Offline test");
};
let app, browser;
try {
  const { loadConfig } = await import("../apps/server/dist/config.js");
  const { buildApp } = await import("../apps/server/dist/app.js");
  const { writeEngineChoice } =
    await import("../apps/server/dist/modules/models/engine-slots.js");
  const config = loadConfig();
  config.publish = null;
  config.googleOAuth = null;
  config.localFileAllowlistPath = undefined;
  config.repositoryRoot = root;
  writeFileSync(
    join(process.env.VAENYX_CLAUDE_HOME, ".credentials.json"),
    "{}",
  );
  writeFileSync(join(process.env.VAENYX_CODEX_HOME, "auth.json"), "{}");
  writeEngineChoice(config.secretsDirectory, "chat", "primary", {
    provider: "claude-sub",
    model: "fixture-main",
  });
  app = await buildApp(config);
  const setup = await app.inject({
    method: "POST",
    url: "/v1/setup",
    payload: { name: "Fixture", password: "synthetic-local-owner" },
  });
  assert.equal(setup.statusCode, 200);
  const cookie = String(setup.headers["set-cookie"]).split(";")[0];
  const enabled = await app.inject({
    method: "PUT",
    url: "/v1/relay/settings",
    headers: { cookie },
    payload: { enabled: true },
  });
  assert.equal(enabled.statusCode, 200);
  browser = await chromium.launch({
    headless: true,
    ...(process.env.VAENYX_TEST_CHROME ? { channel: "chrome" } : {}),
  });
  const page = await browser.newPage({
    viewport: { width: 390, height: 844 },
    locale: "en-US",
    serviceWorkers: "block",
  });
  page.setDefaultTimeout(12000);
  await page.context().addCookies([
    {
      name: cookie.split("=")[0],
      value: cookie.slice(cookie.indexOf("=") + 1),
      url: pc,
      httpOnly: true,
      secure: true,
      sameSite: "Strict",
    },
  ]);
  const events = [];
  const entry = [
    'import {createPersonalRelay} from "/sdk/personal.mjs";',
    'import {mountPersonalRelay,finishPersonalReturn} from "/sdk/personal-ui.mjs";',
    'const authorize=async()=>({version:1,scope:"a".repeat(64),session_binding:"b".repeat(64),client_origin:location.origin,return_uri:location.origin+"/return"});',
    'const relay=await createPersonalRelay({authorize,clientName:"Example",returnPath:"/return",jobs:[{id:"sort",label:"分类"},{id:"reply",label:"回复"}]});',
    'if(document.getElementById("vaenyx-return")){await finishPersonalReturn(relay);location.replace("/settings");}',
    'else await mountPersonalRelay(document.querySelector("main"),relay,{lang:"zh"});',
  ].join("\n");
  const browserErrors = [];
  page.on("pageerror", (e) => browserErrors.push(e.name));
  const handler = async (route) => {
    const req = route.request(),
      url = new URL(req.url()),
      path = url.pathname;
    const headers = await req.allHeaders();
    if (url.origin === appOrigin) {
      if (path === "/settings")
        return route.fulfill({
          contentType: "text/html",
          headers: { "referrer-policy": "strict-origin" },
          body: '<!doctype html><meta charset="utf-8"><main></main><script type="module" src="/entry.mjs"></script>',
        });
      if (path === "/entry.mjs")
        return route.fulfill({ contentType: "text/javascript", body: entry });
      if (/^\/sdk\/[a-z-]+\.mjs$/.test(path))
        return route.fulfill({
          contentType: "text/javascript",
          body: readFileSync("packages/relay-client/" + path.slice(5)),
        });
      if (path === "/return") {
        const response = await personalReturnPage(
          new Request(req.url(), {
            method: req.method(),
            headers,
            body: req.postData(),
          }),
          { origin: appOrigin, returnPath: path, modulePath: "/entry.mjs" },
        );
        events.push(["callback", response.status]);
        return route.fulfill({
          status: response.status,
          headers: Object.fromEntries(response.headers),
          body: await response.text(),
        });
      }
      return route.abort();
    }
    if (url.origin !== pc) return route.abort();
    if (path === "/v1/models/providers")
      return route.fulfill({ json: { providers: [{ healthy: true }] } });
    if (path === "/v1/legal/acknowledgements")
      return route.fulfill({
        json: {
          acknowledgements: [
            { keyName: "legal.notice.firstRun.terms", copyVersion: "99.0" },
          ],
        },
      });
    if (path === "/v1/ai/run") return route.abort();
    if (path.includes("/relay/models") && req.method() !== "OPTIONS") {
      const engine = "claude-cli",
        test = path.endsWith("/test");
      assert.equal(headers.origin, appOrigin);
      assert.equal(headers["x-vaenyx-account"], "a".repeat(64));
      if (test) {
        const input = req.postDataJSON();
        assert.equal(input.capability, "text_analysis");
        assert.equal(input.model, "fixture-other");
        assert.equal(input.engine, engine);
      }
      events.push([path, 200]);
      return route.fulfill({
        headers: { "access-control-allow-origin": appOrigin },
        json: test
          ? {
              engine,
              status: "ok",
              capability: "text_analysis",
              requested_model: "fixture-other",
              verified_at: "2026-12-01T01:02:03.000Z",
            }
          : {
              engines: [
                {
                  engine,
                  catalogue_status: "ok",
                  models: [
                    { id: "fixture-main", selectable: true },
                    { id: "fixture-other", selectable: true },
                  ],
                },
              ],
            },
      });
    }
    delete headers["accept-encoding"];
    if (path.endsWith("/phone")) {
      // Playwright interception runs before Chrome attaches Fetch Metadata.
      // Derive only from this exact initiating frame and its same-origin POST.
      assert.equal(req.method(), "POST");
      assert.equal(new URL(req.frame().url()).origin, pc);
      assert.equal(headers.origin, pc);
      assert.equal(headers["x-vaenyx-action"], "1");
      assert.ok(headers.cookie?.includes("__Host-vx-pair-"));
      headers["sec-fetch-site"] ??= "same-origin";
    }
    const result = await app.inject({
      method: req.method(),
      url: path + url.search,
      headers: { ...headers, "tailscale-user-login": "owner@example.test" },
      ...(req.postData() ? { payload: req.postData() } : {}),
    });
    if (path.startsWith("/v1/"))
      events.push([
        path.replace(/\/connect\/[A-Za-z0-9_-]{43}/, "/connect/id"),
        result.statusCode,
      ]);
    const out = { ...result.headers };
    delete out["content-length"];
    if (!String(out["set-cookie"]).startsWith("__Host-vx-pair-"))
      delete out["set-cookie"];
    return route.fulfill({
      status: result.statusCode,
      headers: out,
      body: result.rawPayload,
    });
  };
  await page.route("**/*", handler);
  try {
    await page.goto(appOrigin + "/settings");
    const input = page.getByLabel("输入电脑号码或粘贴地址");
    await input.fill("1111");
    await page.getByRole("button", { name: "连接 Vaenyx" }).click();
    await page.getByText("电脑号码有误", { exact: false }).waitFor();
    await input.fill(computerNumber(pc));
    await page.getByText(pc, { exact: true }).waitFor();
    await page.getByRole("button", { name: "连接 Vaenyx" }).click();
    const approve = page.getByRole("button", {
      name: "Approve And Return To App",
    });
    await approve.waitFor();
    assert.equal(await page.locator("select").count(), 0);
    await page.getByText("Account Reference · aaaaaaaa").waitFor();
    await approve.click();
    await page.getByText("跟随 Vaenyx · fixture-main").waitFor();
    await page.getByText("按功能选模型", { exact: false }).click();
    await page.getByRole("button", { name: "更换 · 回复" }).click();
    await page
      .getByRole("combobox", { name: "回复" })
      .selectOption({ label: "fixture-other" });
    await page.getByRole("button", { name: "测试", exact: true }).click();
    await page.getByText("测试通过 · fixture-other").waitFor();
    assert.equal(
      await page.getByText("跟随 App 默认 · fixture-main").count(),
      2,
    );
    await page.getByRole("button", { name: "用于此项" }).click();
    await page.getByText("fixture-other", { exact: true }).waitFor();
    await page.reload();
    await page.getByText("跟随 Vaenyx · fixture-main").waitFor();
    await page.getByText("跟随 App 默认 · fixture-main").waitFor();
    await page.getByText("fixture-other", { exact: true }).waitFor();
    await page.getByText("上次通过", { exact: false }).waitFor();
    assert.equal(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
      true,
    );
    await page
      .getByRole("button", { name: "跟随 App 默认", exact: true })
      .click();
    await page.getByText("跟随 App 默认 · fixture-main").nth(1).waitFor();
    assert.equal(
      await page.getByText("跟随 App 默认 · fixture-main").count(),
      2,
    );
    assert.equal(
      events.filter(([path]) => path === "/v1/relay/models/test").length,
      1,
    );
    await page.getByRole("button", { name: "断开此账号" }).click();
    await input.waitFor();
    assert.equal(
      events.filter(
        ([path, status]) =>
          path === "/v1/relay/connect/exchange" && status === 200,
      ).length,
      1,
    );
    // Simulate a second phone browser. Only it is signed in to the Owner
    // session. The desktop never receives a workspace cookie.
    const phone = await browser.newPage({
      viewport: { width: 390, height: 844 },
      locale: "en-US",
      serviceWorkers: "block",
    });
    phone.on("pageerror", (e) => browserErrors.push(e.name));
    await phone.route("**/*", handler);
    await phone.context().addCookies(await page.context().cookies(pc));
    await page.context().clearCookies();
    await input.fill(pc);
    await page.getByRole("button", { name: "用手机确认" }).click();
    await page
      .getByRole("img", { name: "Connection Request QR Code" })
      .waitFor();
    const destination = new URL(page.url());
    assert.equal(destination.origin, pc);
    assert.equal(destination.hash, "#phone");
    assert.match(destination.search, /^\?connect=[\w-]{43}$/);
    destination.hash = "";
    const { encodeQr, qrSvgPath } = await import("../apps/web/src/qr.ts");
    assert.equal(
      await page.locator("svg path").getAttribute("d"),
      qrSvgPath(encodeQr(destination.href)),
    );
    await phone.goto(destination.href);
    await phone.getByText("Account Reference · aaaaaaaa").waitFor();
    await phone.getByRole("button", { name: "Approve Computer" }).click();
    await phone
      .getByText("Approved. Check the connection on your computer.")
      .waitFor();
    assert.equal(phone.url(), destination.href);
    await page.getByText("跟随 Vaenyx · fixture-main").waitFor();
    assert.equal(new URL(page.url()).origin, appOrigin);
    assert.equal((await page.context().cookies(pc)).length, 0);
    assert.equal(
      events.filter(
        ([path, status]) =>
          path === "/v1/relay/connect/exchange" && status === 200,
      ).length,
      2,
    );
    await phone.close();
    assert.deepEqual(browserErrors, []);
    console.log(
      "Private connection passed: number, browser and separate phone approval, QR contents, callback, exchange, per-task assignment, reload, reset and disconnect.",
    );
  } catch (e) {
    console.error(
      "Offline requests",
      events.slice(-18),
      "browser errors",
      browserErrors,
    );
    console.error(
      "Visible controls",
      await page
        .locator("h1,h2,button,[role=alert],[role=status]")
        .allTextContents(),
    );
    throw e;
  }
} finally {
  await browser?.close();
  await app?.close();
  await rm(root, {
    recursive: true,
    force: true,
    maxRetries: 6,
    retryDelay: 250,
  });
}
