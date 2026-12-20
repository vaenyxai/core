// Offline smoke. Run after npm run build. Every browser request is handled in
// memory. No listener, user's browser session, real subscription or model call.
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync } from "node:fs";
import { rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "@playwright/test";
import { personalReturnPage } from "../packages/relay-client/return.mjs";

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
  await page
    .context()
    .addCookies([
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
    'const relay=await createPersonalRelay({authorize,clientName:"Example",returnPath:"/return"});',
    'if(document.getElementById("vaenyx-return")){await finishPersonalReturn(relay);location.replace("/settings");}',
    'else await mountPersonalRelay(document.querySelector("main"),relay,{lang:"zh"});',
  ].join("\n");
  const browserErrors = [];
  page.on("pageerror", (e) => browserErrors.push(e.name));
  await page.route("**/*", async (route) => {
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
    if (path === "/v1/ai/run" || path.includes("/relay/models"))
      return route.abort();
    delete headers["accept-encoding"];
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
    delete out["set-cookie"];
    return route.fulfill({
      status: result.statusCode,
      headers: out,
      body: result.rawPayload,
    });
  });
  try {
    await page.goto(appOrigin + "/settings");
    await page.getByLabel("粘贴电脑地址").fill(pc);
    await page.getByRole("button", { name: "连接 Vaenyx" }).click();
    const approve = page.getByRole("button", {
      name: "Approve And Return To App",
    });
    await approve.waitFor();
    assert.equal(await page.locator("select").count(), 0);
    await page.getByText("Account Reference · aaaaaaaa").waitFor();
    await approve.click();
    await page.getByText("跟随 Vaenyx · fixture-main").waitFor();
    await page.reload();
    await page.getByText("跟随 Vaenyx · fixture-main").waitFor();
    await page.getByRole("button", { name: "断开此账号" }).click();
    await page.getByLabel("粘贴电脑地址").waitFor();
    assert.equal(
      events.filter(
        ([path, status]) =>
          path === "/v1/relay/connect/exchange" && status === 200,
      ).length,
      1,
    );
    assert.deepEqual(browserErrors, []);
    console.log(
      "Private connection passed: browser form, Owner approval, exact callback, exchange, routing, reload and disconnect.",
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
