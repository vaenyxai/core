import { test, expect } from "@playwright/test";

test("Forge keeps owner chat separate and never submits draft notes", async ({
  page,
}, info) => {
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
  const shell = page.locator(".forge-shell");
  const entry = page
    .locator(".forge-entry")
    .getByRole("button", { name: "Forge" });
  const daily = page.getByPlaceholder("Ask anything");
  const capture = (name) =>
    page.screenshot({ path: info.outputPath("forge-" + name + ".png") });
  const requests = [];
  page.on("request", (r) => {
    if (r.postData()?.includes("samplePrivateNote")) requests.push(r.method());
  });
  const checkFit = async () => {
    const clipped = await shell.evaluate((el) =>
      Array.from([
        el,
        ...el.querySelectorAll(
          ".forge-body,.forge-center,.forge-projects,.forge-inspector,.forge-composer,.forge-timeline,.forge-heading,.forge-tabs",
        ),
      ])
        .filter((x) => x.scrollWidth > x.clientWidth + 1)
        .map((x) => [innerWidth, x.className, x.scrollWidth, x.clientWidth]),
    );
    expect(clipped).toEqual([]);
  };
  await capture("home");
  await daily.fill("Daily draft");
  await daily.evaluate((el) => (el.dataset.dictating = "true"));
  await entry.click();
  await expect(shell).not.toBeVisible();
  await daily.evaluate((el) => delete el.dataset.dictating);
  await entry.click();
  await expect(shell).toBeVisible();
  await checkFit();
  await capture("desktop");
  await btn("Before").click();
  await expect(shell.locator(".forge-trail-nav")).not.toContainText("Explore");
  await btn("After").click();
  await btn("Desktop").click();
  await expect(shell.locator(".forge-trails")).toHaveClass(/wide/);
  await btn("Mobile").click();
  await btn("Changes").click();
  await expect(shell.locator(".forge-diff")).toBeVisible();
  await btn("Open Sample Preview").click();
  await expect(shell.locator(".forge-trails")).toBeVisible();
  await btn("Back to Chat").click();
  await btn("Sample Preview").click();
  await expect(shell.locator(".forge-inspector")).toBeHidden();
  await btn("Sample Preview").click();
  for (const width of [1024, 900, 768, 320, 390]) {
    await page.setViewportSize({ width, height: 844 });
    await checkFit();
    if (width > 1000) continue;
    if (width === 390) await capture("phone");
    await btn("Open Sample Preview").click();
    await checkFit();
    if (width === 390) await capture("phone-preview");
    await btn("Back to Chat").click();
  }
  await page.setViewportSize({ width: 844, height: 390 });
  await checkFit();
  await btn("Open Sample Preview").click();
  await checkFit();
  await btn("Before").click();
  await btn("Back to Chat").click();
  await page.setViewportSize({ width: 390, height: 844 });
  await btn("Projects").click();
  await btn("New Project").click();
  const project = shell.getByLabel("Project Name");
  await project.fill("Sample Project");
  await expect(btn("Create")).toBeDisabled();
  await checkFit();
  await project.fill("Trail Guide");
  await btn("Create").click();
  const notes = shell.getByRole("textbox", { name: "Project Notes" });
  await notes.fill("samplePrivateNote");
  await btn("Add Note").click();
  await notes.fill("Idea for next week");
  await page.evaluate(() => {
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText: async (t) => (window.copiedSample = t) },
    });
  });
  await btn("Copy Notes").click();
  await expect(btn("Copied")).toBeVisible();
  expect(await page.evaluate(() => window.copiedSample)).toBe(
    "Trail Guide\n\nsamplePrivateNote\n\nIdea for next week",
  );
  await btn("Projects").click();
  await btn("New Chat").click();
  await expect(notes).toHaveValue("");
  await btn("Projects").click();
  await btn("samplePrivateNote").click();
  await expect(notes).toHaveValue("Idea for next week");
  await btn("Project Notes").click();
  await expect(shell.locator(".forge-summary")).toContainText(
    "samplePrivateNote",
  );
  await page.keyboard.press("Escape");
  await expect(notes).toBeVisible();
  await shell.getByRole("button", { name: "Vaenyx" }).click();
  await expect(daily).toHaveValue("Daily draft");
  await entry.click();
  await expect(notes).toHaveValue("Idea for next week");
  await page.evaluate(() => history.back());
  await expect(shell).toBeHidden();
  await expect(daily).toHaveValue("Daily draft");
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.locator(".sidebar-settings-button").click();
  await expect(entry).toBeHidden();
  await page.locator(".admin-back").click();
  await entry.click();
  await expect(notes).toHaveValue("Idea for next week");
  await page.keyboard.press("Escape");
  await expect(shell).toBeHidden();
  expect(requests).toEqual([]);
  await page.evaluate(() => localStorage.setItem("vaenyx.lang", "zh"));
  page.on("dialog", (d) => d.accept());
  await page.setViewportSize({ width: 390, height: 844 });
  await page.reload();
  await expect(entry).toBeVisible();
  await page.setViewportSize({ width: 320, height: 740 });
  await expect(page.locator(".mobile-sidebar-toggle")).toBeVisible();
  const menu = await page.locator(".mobile-sidebar-toggle").boundingBox();
  const bar = await page.locator(".forge-entry .forge-switch").boundingBox();
  expect(bar.x).toBeGreaterThanOrEqual(menu.x + menu.width);
  await page.setViewportSize({ width: 390, height: 844 });
  await entry.click();
  await expect(shell).not.toContainText("samplePrivateNote");
  await expect(shell).toContainText("示例项目");
  await capture("phone-zh");
  await btn("打开示例预览").click();
  await capture("phone-preview-zh");
  await btn("返回对话").click();
  await checkFit();
  await page.setViewportSize({ width: 1440, height: 900 });
  await checkFit();
  await capture("desktop-zh");
});
