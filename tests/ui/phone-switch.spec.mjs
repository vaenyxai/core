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
            return { manageConnection: true, theme: "ice" };
          },
        },
      },
    };
  });
  await page.goto("https://shell.test/");
  const first = "https://mini-pc.example.ts.net";
  const second = "https://gaming-pc.example.ts.net";
  for (const address of [first, second]) {
    await page.locator("#address").fill(address);
    await page.locator("#check").click();
    await expect(page.locator("#host")).toHaveText(address);
    await page.locator("#action").click();
    await expect(page.locator("#title")).toHaveText("我的电脑");
    await expect(page.locator("html")).toHaveAttribute("data-theme", "ice");
    if (address === first) await page.locator("#add-computer").click();
  }
  await expect(page.locator(".saved-host")).toContainText("在线 · v0.0.0.0-dev");
  await page.locator("#connection-info").click();
  await page.locator("#nickname").fill("Gaming PC");
  await page.locator("#save-nickname").click();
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
