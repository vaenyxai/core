import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";
test.use({ locale: "zh-CN", viewport: { width: 390, height: 844 } });
test("one companion switches between Full computers using the workspace palette", async ({
  page,
}, info) => {
  await page.route("https://shell.test/**", (route) => {
    const file =
      new URL(route.request().url()).pathname.slice(1) || "index.html";
    if (file === "version.mjs")
      return route.fulfill({
        contentType: "text/javascript",
        body: 'export default "0.0.0.0-dev";',
      });
    const base = ["themes.css", "ai-report.css", "ai-report.mjs"].includes(file)
      ? "apps/web/src/"
      : "app/src/";
    if (file === "mark.svg")
      return route.fulfill({ path: "apps/web/public/vaenyx-mark.svg" });
    if (
      !/^(index\.html|(?:themes|mobile|ai-report)\.css|(?:mobile|ai-report|connection|phone)\.mjs)$/.test(
        file,
      )
    )
      return route.abort();
    return route.fulfill({
      contentType: file.endsWith(".mjs")
        ? "text/javascript"
        : file.endsWith(".css")
          ? "text/css"
          : "text/html",
      body: readFileSync(base + file),
    });
  });
  await page.addInitScript(() => {
    window.openedHosts = [];
    window.Capacitor = {
      isNativePlatform: () => true,
      getPlatform: () => "ios",
      Plugins: {
        Browser: { open: async ({ url }) => (window.externalRequest = url) },
        CapacitorBarcodeScanner: {
          scanBarcode: async () => ({
            ScanResult: "https://gaming-pc.example.ts.net/",
          }),
        },
        CapacitorHttp: {
          request: async ({ url }) => ({
            url,
            status: 200,
            data: {
              product: "Vaenyx",
              edition: "core",
              version: "0.0.0.0-dev",
              connectionMenu: true,
            },
          }),
        },
        VaenyxWorkspace: {
          open: async ({ origin }) => {
            window.openedHosts.push(origin);
            return { manageConnection: true, theme: "ice", computerName: origin.includes("gaming-") ? "Gaming PC" : "Mini PC" };
          },
        },
      },
    };
  });
  await page.goto("https://shell.test/");
  const first = "https://mini-pc.example.ts.net";
  const second = "https://gaming-pc.example.ts.net";
  for (const address of [first, second]) {
    if (address === first) {
      await page.locator("#manual").evaluate((el) => (el.open = true));
      await page.locator("#address").fill(address);
      await page.locator("#check").click();
    } else await page.locator("#scan").click();
    await expect(page.locator("#host")).toHaveText(address);
    await page.locator("#action").click();
    await expect(page.locator("#title")).toHaveText("我的电脑");
    await expect(page.locator("html")).toHaveAttribute("data-theme", "ice");
    if (address === first) {
      const saved = () =>
        page.evaluate(() =>
          JSON.parse(localStorage.getItem("vaenyx.connections.v2")),
        );
      const original = await saved();
      expect(original.active).toBe(first);
      await expect(page.locator("#scan")).toBeHidden();
      // A camera scan opens the decoded HTTPS address in the system browser.
      // It never sends an add-computer event to the companion.
      const browser = await page.context().newPage();
      await browser.route(second + "/**", (r) =>
        r.fulfill({ contentType: "text/html", body: "Gaming PC · Sign In" }),
      );
      await browser.goto(second + "/");
      await expect(browser.locator("body")).toContainText("Gaming PC");
      expect(
        await browser.evaluate(() =>
          localStorage.getItem("vaenyx.connections.v2"),
        ),
      ).toBeNull();
      await browser.close();
      expect(await saved()).toEqual(original);
      await page.reload();
      await expect(page.locator("#title")).toHaveText("我的电脑");
      expect(await page.evaluate(() => window.openedHosts)).toEqual([first]);
      await page.locator("#connection-info").click();
      await page.locator("#approve-app").click();
      await expect(page.locator("#status")).toContainText("授权码");
      expect(await page.evaluate(() => window.externalRequest)).toBeUndefined();
      expect(await saved()).toEqual(original);
      await page.locator("#add-computer").click();
      await page.locator("#scan").click();
      await expect(page.locator("#host")).toHaveText(second);
      expect(await saved()).toEqual(original);
      await page.locator("#cancel").click();
      expect(await saved()).toEqual(original);
    }
  }
  await expect(page.locator(".saved-host")).toContainText(
    "在线 · v0.0.0.0-dev",
  );
  await page.locator("#connection-info").click();
  await expect(page.locator("#name-help")).toContainText("电脑");
  await expect(page.locator("#computer-name")).toHaveText("Gaming PC");
  await page.locator(".saved-host").click();
  await expect(page.locator(".saved-host")).toContainText("Gaming PC");
  await expect(page.locator("#host")).toHaveText("mini-pc.example.ts.net");
  await expect(page.locator("#title")).toHaveText("我的电脑");
  expect(await page.evaluate(() => window.openedHosts)).toEqual([
    first,
    second,
    first,
  ]);
  await page.screenshot({ path: info.outputPath("theme-computers.png") });
  await page.setViewportSize({ width: 320, height: 640 });
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(320);
});
