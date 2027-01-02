import { test, expect } from "@playwright/test";

test("the page knows its build and switches only to saved HTTPS hosts", async ({
  page,
}, info) => {
  test.setTimeout(60000);
  page.setDefaultTimeout(6000);
  await page.setViewportSize({ width: 390, height: 844 });
  let update = true;
  const remote = "https://gaming.example.ts.net";
  const requests = [];
  await page.route(remote + "/**", (r) => {
    requests.push([
      r.request().url(),
      r.request().headers().referer,
      r.request().headers().cookie,
    ]);
    return r.fulfill({ contentType: "text/html", body: "Other PC" });
  });
  await page.route("**/v1/companion", async (r) =>
    update
      ? r.fulfill({
          json: { product: "Vaenyx", edition: "core", version: "9.8.7.6-dev" },
        })
      : r.continue(),
  );
  const nameURL = "/v1/settings/computer-name";
  await page.goto("/");
  expect((await page.request.get(nameURL)).status()).toBe(401);
  const banner = page.locator(".update-banner");
  const trigger = page.locator(".pc-trigger:visible");
  const list = page.locator(".pc-list:visible");
  const btn = (name) => page.getByRole("button", { name, exact: true });
  await expect(banner).toContainText("9.8.7.6-dev");
  await trigger.click();
  await expect(list).toContainText("Online");
  await expect(btn("Rename")).toHaveCount(0);
  await page.keyboard.press("Escape");
  update = false;
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(banner).toHaveCount(0);
  await page.getByLabel("Owner name").fill("Test Owner");
  for (const box of await page.locator("input[type=password]").all())
    await box.fill("test-picker-123");
  await btn("Create Vaenyx").click();
  await expect(page.locator(".acceptance-continue")).toBeVisible({
    timeout: 15000,
  });
  await page.locator(".acceptance-choices button").first().click();
  await page.locator(".acceptance-continue").click();
  await btn("Skip for now").click();
  await btn("Done — Start Using Vaenyx").click();
  await btn("Open Menu").click();
  await btn("Start a new Vaenyx conversation").click();
  await trigger.click();
  await btn("Rename").click();
  await page.getByLabel("Computer Name", { exact: true }).fill("Mini PC");
  await btn("Save").click();
  await expect(trigger).toContainText("Mini PC");
  await btn("+ Add Computer").click();
  const url = page.getByLabel("Phone Access Address");
  for (const invalid of [
    remote + "/?connect=secret",
    "http://other.example.ts.net",
    "https://user@gaming.example.ts.net",
    "https://gaming.example.ts.net.invalid",
  ]) {
    await url.fill(invalid);
    await btn("Save").click();
    await expect(list.getByRole("alert")).toBeVisible();
  }
  await url.fill(remote);
  await page.getByLabel("Shortcut Name").fill("Gaming PC");
  await btn("Save").click();
  await expect(list.getByRole("link")).toHaveAttribute("href", remote + "/");
  await btn("Edit").click();
  await btn("Remove Shortcut").click();
  await expect(list.getByRole("link")).toHaveCount(0);
  await btn("+ Add Computer").click();
  await url.fill(remote);
  await page.getByLabel("Shortcut Name").fill("Gaming PC");
  await btn("Save").click();
  await page.reload();
  await expect(trigger).toContainText("Mini PC");
  const nameResponse = await page.request.get(new URL(nameURL, page.url()).href);
  expect(nameResponse.headers()["cache-control"]).toContain("no-store");
  expect(await nameResponse.json()).toEqual({ instanceName: "Mini PC" });
  expect(await (await page.request.get("/v1/companion")).json()).not.toHaveProperty("instanceName");
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.locator(".sidebar-settings-button").click();
  await page.locator(".library-subtabs").getByText("User Settings", {exact:true}).click();
  const field = page.locator("#phone-access .pc-name-form input");
  await expect(field).toBeVisible();
  await expect(field).toHaveValue("Mini PC");
  await field.fill("Studio");
  await page.locator(".pc-name-form button").click();
  await expect(trigger).toContainText("Studio");
  await trigger.click();
  await list.getByRole("button", {name:"Rename"}).click();
  await list.getByLabel("Computer Name").fill("Mini PC");
  await list.getByRole("button", {name:"Save"}).click();
  await expect(field).toHaveValue("Mini PC");
  await page.keyboard.press("Escape");
  await page.locator(".admin-back").click();
  const phone = await page.context().browser().newPage({
    storageState: await page.context().storageState(),
    userAgent: "Mozilla/5.0 VaenyxWorkspace/2 VaenyxThemes/1",
    viewport: { width: 390, height: 844 },
  });
  await phone.goto(page.url());
  const phoneHeader = phone.locator(".app-shell .phone-connection-link:visible b");
  await expect(phoneHeader).toHaveText("Mini PC");
  await trigger.click();
  await btn("Rename").click();
  await list.getByLabel("Computer Name").fill("Office");
  await btn("Save").click();
  await expect(trigger).toContainText("Office");
  await phone.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(phoneHeader).toHaveAttribute("data-pc-name","Office");
  await phone.close();
  await page.keyboard.press("Escape");
  for (const width of [1440, 390, 320]) {
    await page.setViewportSize({ width, height: 850 });
    await trigger.click();
    await expect(list).toContainText("Gaming PC");
    const rect = await list.boundingBox();
    expect(rect.x).toBeGreaterThanOrEqual(0);
    expect(rect.x + rect.width).toBeLessThanOrEqual(width);
    const pick = await trigger.boundingBox();
    const toggle = await page
      .locator(".forge-entry .forge-switch")
      .boundingBox();
    expect(pick.x + pick.width).toBeLessThanOrEqual(toggle.x);
    if (width < 800) {
      const menu = await page.locator(".mobile-sidebar-toggle").boundingBox();
      expect(pick.x).toBeGreaterThanOrEqual(menu.x + menu.width);
    }
    await page.screenshot({
      animations: "disabled",
      path: info.outputPath("computers-" + width + ".png"),
    });
    await page.keyboard.press("Escape");
  }
  await trigger.dispatchEvent("touchstart", {
    touches: [{ identifier: 1, clientX: 61, clientY: 20 }],
  });
  await trigger.dispatchEvent("touchend", {
    changedTouches: [{ identifier: 1, clientX: 63, clientY: 80 }],
  });
  await expect(list).toBeVisible();
  await page.keyboard.press("Escape");
  await btn("Forge").click();
  await trigger.click();
  await expect(list).toContainText("Gaming PC");
  await page.keyboard.press("Escape");
  await expect(page.locator(".forge-shell")).toBeVisible();
  await page.keyboard.press("Escape");
  const draft = page.getByPlaceholder("Ask anything");
  await draft.fill("Unsent test");
  update = true;
  await page.evaluate(() =>
    document.dispatchEvent(new Event("visibilitychange")),
  );
  await expect(banner).toBeVisible();
  await banner.click();
  await btn("Stay").click();
  await expect(draft).toHaveValue("Unsent test");
  await trigger.click();
  await list.getByRole("link").click();
  await btn("Stay").click();
  await expect(draft).toHaveValue("Unsent test");
  await page.keyboard.press("Escape");
  await draft.fill("");
  expect(requests).toEqual([]);
  await trigger.click();
  await list.getByRole("link").click();
  await expect(page).toHaveURL(remote + "/");
  expect(requests).toEqual([[remote + "/", undefined, undefined]]);
});
