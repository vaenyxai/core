import { test, expect } from "@playwright/test";

test.use({ userAgent: "Mozilla/5.0 VaenyxWorkspace/2 VaenyxThemes/1" });
test("all palettes follow the active theme through chat and Forge", async ({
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

  const capture = (name) =>
    page.screenshot({ path: info.outputPath("theme-" + name + ".png") });
  const link = page.locator(".phone-connection-link");
  const colors = new Set();
  for (let i = 0; i < 12; i++) {
    await page.locator(".sidebar-settings-button").click();
    await page
      .locator(".library-subtabs")
      .getByText("User Settings", { exact: true })
      .click();
    await page.locator(".theme-select-button").click();
    const options = page.locator(".theme-select-option");
    await expect(options).toHaveCount(12);
    const id = await options
      .nth(i)
      .locator(".theme-swatch-dot")
      .getAttribute("data-theme");
    await options.nth(i).click();
    await expect(page.locator("html")).toHaveAttribute("data-theme", id);
    const { bg, accent } = await page.evaluate(() => {
      const style = getComputedStyle(document.documentElement);
      const rgb = style
        .getPropertyValue("--accent")
        .trim()
        .match(/[a-f0-9]{2}/gi)
        .map((n) => parseInt(n, 16));
      return {
        bg: style.getPropertyValue("--bg").trim(),
        accent: "rgb(" + rgb.join(", ") + ")",
      };
    });
    colors.add(id);
    await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute(
      "content",
      bg,
    );
    await expect(
      page.locator(".theme-select-button .theme-swatch-dot"),
    ).toHaveCSS("background-color", accent);
    await page.locator(".admin-back").click();
    await expect(link).toHaveAttribute(
      "href",
      "/?phone-connection=1&theme=" + id,
    );
    await expect(page.locator('.forge-entry [aria-pressed="true"]')).toHaveCSS(
      "background-color",
      accent,
    );
    if (id === "sage") await capture("chat");
    await page
      .locator(".forge-entry")
      .getByRole("button", { name: "Forge" })
      .click();
    const shell = page.locator(".forge-shell");
    await expect(
      shell.locator('.forge-switch [aria-pressed="true"]'),
    ).toHaveCSS("background-color", accent);
    if (["ice", "sage", "coral"].includes(id)) await capture(id);
    if (id === "ice") {
      await page.setViewportSize({ width: 390, height: 844 });
      await capture("phone");
      await page.setViewportSize({ width: 1440, height: 900 });
    }
    await page.keyboard.press("Escape");
    await expect(shell).toBeHidden();
  }
  expect(colors.size).toBe(12);
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "coral");
});
