import { test, expect } from "@playwright/test";

test("Owner explicitly chooses a channel and sees the exact release before install", async ({
  page,
}, info) => {
  test.setTimeout(120000);
  page.setDefaultTimeout(6000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  await expect(
    page.getByRole("heading", { name: "Create your Vaenyx." }),
  ).toBeVisible({ timeout: 15000 });
  await page.getByLabel("Owner name").fill("Design Owner");
  for (const box of await page.locator('input[type="password"]').all())
    await box.fill("sample-owner-123");
  const btn = (name) => page.getByRole("button", { name, exact: true });
  await btn("Create Vaenyx").click();
  const cont = page.locator(".acceptance-continue");
  await expect(cont).toBeVisible({ timeout: 15000 });
  await page.locator(".acceptance-choices button").first().click();
  await cont.click();
  await btn("Skip for now").click();
  await btn("Done — Start Using Vaenyx").click();
  await btn("Start a new Vaenyx conversation").click();

  await page.locator(".sidebar-settings-button").click();
  const panel = page.locator(".release-panel");
  await expect(panel).toContainText("Development checkout");
  await expect(btn("Stable")).toHaveAttribute("aria-pressed", "true");
  let channel = "stable",
    requests = 0;
  const data = () => ({
    developerInstall: false,
    currentVersion: "1.2.3.0",
    phase: "idle",
    channel,
    availableVersion: channel === "beta" ? "1.2.3.4" : null,
    updateAvailable: channel === "beta",
    notes: null,
    detail: null,
  });
  await page.route("**/v1/system/update**", (r) => {
    const path = new URL(r.request().url()).pathname;
    if (path.endsWith("/channel")) {
      const body = r.request().postDataJSON();
      expect(body.previous).toBe(channel);
      channel = body.channel;
    } else if (path.endsWith("/download")) {
      requests++;
      expect(r.request().postDataJSON()).toEqual({
        channel: "beta",
        expectedVersion: "1.2.3.4",
      });
      return r.fulfill({
        json: { ...data(), phase: "error", detail: "Verification failed." },
      });
    }
    return r.fulfill({ json: data() });
  });
  await btn("Beta").click();
  await btn("Cancel").click();
  expect(channel).toBe("stable");
  await btn("Beta").click();
  await btn("Save & Check").click();
  await expect(panel).toContainText("Beta 1.2.3.4");
  await expect(btn("Install & Restart")).toBeEnabled();
  await expect(page.locator(".release-hint")).toContainText("1.2.3.4");
  await panel.screenshot({ path: info.outputPath("beta.png") });
  await page.setViewportSize({ width: 360, height: 800 });
  await expect(btn("Beta")).toHaveAttribute("aria-pressed", "true");
  expect(
    await panel.evaluate((el) => el.scrollWidth - el.clientWidth),
  ).toBeLessThanOrEqual(1);
  expect(requests).toBe(0);
  await btn("Install & Restart").click();
  await expect(panel).toContainText("Verification failed.");
  expect(requests).toBe(1);
  await btn("Stable").click();
  await btn("Save & Check").click();
  await expect(panel).toContainText("No newer release");
  await expect(btn("Install & Restart")).toHaveCount(0);
  expect(channel).toBe("stable");
  expect(requests).toBe(1);
});
