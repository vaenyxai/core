import { test, expect } from "@playwright/test";
test.use({
  launchOptions: {
    args: [
      "--use-fake-ui-for-media-stream",
      "--use-fake-device-for-media-stream",
    ],
  },
});

// Use a throwaway profile and simulated voice/vision availability. The server
// has no model credentials. Classification and the generated plan are stubbed.
// List changes, routine creation, pinning and scheduling use real endpoints.
test("family home, phone controls, list recovery and repeat confirmation", async ({
  page,
}, info) => {
  await page.route("**/v1/voice/status", (r) =>
    r.fulfill({ json: { connected: true } }),
  );
  await page.route("**/v1/vision/status", (r) =>
    r.fulfill({ json: { connected: true } }),
  );
  test.setTimeout(55_000);
  page.setDefaultTimeout(6500);
  await page.goto("/");
  await expect(
    page.getByRole("heading", { name: "Create your Vaenyx." }),
  ).toBeVisible({ timeout: 15_000 });
  await page.getByLabel("Owner name").fill("Landing Owner");
  await page.locator('input[type="password"]').nth(0).fill("landing-pass-123");
  await page.locator('input[type="password"]').nth(1).fill("landing-pass-123");
  await page.getByRole("button", { name: "Create Vaenyx" }).click();

  const cont = page.locator(".acceptance-continue");
  await expect(cont).toBeVisible({ timeout: 15_000 });
  await page.locator(".acceptance-choices button").first().click();
  await cont.click();
  await page.getByRole("button", { name: "Skip for now" }).click();
  await page.getByRole("button", { name: "Start Using Vaenyx" }).click();
  await page
    .getByRole("button", { name: "Start a new Vaenyx conversation" })
    .click();
  const home = page.locator(".family-home");
  const btn = (name) => page.getByRole("button", { name, exact: true });
  await expect(home.locator(".family-tile")).toHaveCount(4);
  await page.screenshot({ path: info.outputPath("desktop.png") });
  for (const width of [320, 390]) {
    await page.setViewportSize({ width, height: 800 });
    await page.locator(".family-home").evaluate(async (el) => {
      await new Promise((r) =>
        requestAnimationFrame(() => requestAnimationFrame(r)),
      );
      await Promise.allSettled(
        el.ownerDocument
          .getAnimations()
          .filter((a) => a.effect?.getTiming().iterations !== Infinity)
          .map((a) => a.finished),
      );
    });
    await expect(btn("Voice input")).toBeVisible();
    await expect(home.getByText("Dinner")).toBeVisible();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(width);
    await page.screenshot({
      path: info.outputPath("phone-" + width + ".png"),
      fullPage: true,
    });
  }
  // Long PDF decisions belong on Home too, before a chat or tool begins.
  await page.route("**/v1/documents/upload**", (r) =>
    r.fulfill({
      json: {
        documentId: "12345678-0000-0000-0000-123456789012.pdf",
        name: "sample.pdf",
        pages: 17,
        needsCostGate: true,
      },
    }),
  );
  await page
    .locator('.family-actions input[accept*="application/pdf"]')
    .setInputFiles({
      name: "sample.pdf",
      mimeType: "application/pdf",
      buffer: Buffer.from("test"),
    });
  await btn("Send").click();
  await expect(page.getByRole("dialog")).toContainText("17 pages");
  await btn("Not now").click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.locator(".composer-document-name")).toHaveCount(0);
  await page.goto("/");
  await expect(home.locator(".family-tile")).toHaveCount(4);
  let recordings = 0;
  await page.route("**/v1/voice/transcribe**", (r) => {
    recordings++;
    return r.fulfill({ json: { text: "Test", audioId: "demo" } });
  });
  await btn("Voice input").click();
  await expect(btn("Cancel recording")).toBeVisible();
  await btn("Cancel recording").click();
  await expect(btn("Voice input")).toBeVisible();
  expect(recordings).toBe(0);
  await btn("Edit Home").click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "Move Up" }).first().click();
  await dialog.getByRole("button", { name: /Save for/ }).click();
  await expect(home.locator(".family-tile").first()).toHaveText("My Lists");
  await page
    .getByPlaceholder("Ask anything")
    .fill("Make a shopping list, milk, apples");
  await btn("Send").click();
  await expect(dialog).toContainText("apples");
  await btn("Close").click();
  await expect(page.getByPlaceholder("Ask anything")).toHaveValue(
    "Make a shopping list, milk, apples",
  );
  await btn("Send").click();
  await btn("Save Changes").click();
  await dialog.getByRole("checkbox", { name: "milk" }).click();
  await expect(dialog.getByRole("checkbox", { name: "milk" })).toBeChecked();
  await btn("Undo").click();
  await expect(
    dialog.getByRole("checkbox", { name: "milk" }),
  ).not.toBeChecked();
  await btn("Close").click();
  await expect(dialog).toHaveCount(0);
  await home.getByText("My Lists").click();
  await expect(dialog).toContainText("apples");
  await btn("Close").click();
  let tasks = 0;
  page.on("request", (r) => {
    if (r.method() === "POST" && r.url().endsWith("/v1/tasks")) tasks++;
  });
  await page.route("**/classify", (r) =>
    r.fulfill({
      json: {
        decision: "use-task",
        taskRequest: "Read the morning news",
        taskSchedule: {
          cadence: "daily",
          time: "07:30",
          dayOfMonth: null,
          dayOfWeek: null,
        },
      },
    }),
  );
  await page
    .getByPlaceholder("Ask anything")
    .fill("Read the news every day at 07:30");
  await btn("Send").click();
  await expect(dialog).toContainText("07:30");
  expect(tasks).toBe(0);
  await btn("Cancel and Edit").click();
  await expect(page.getByPlaceholder("Ask anything")).toHaveValue(
    "Read the news every day at 07:30",
  );
  expect(tasks).toBe(0);
  await btn("Send").click();
  await expect(dialog).toContainText("07:30");
  const scheduled = page.waitForResponse(
    (r) => r.request().method() === "PUT" && r.url().endsWith("/schedule"),
    { timeout: 8000 },
  );
  await dialog.locator("input[type=time]").fill("08:15");
  await btn("Start Schedule").click();
  const scheduleResponse = await scheduled;
  expect(scheduleResponse.status()).toBe(200);
  expect(scheduleResponse.request().postDataJSON().time).toBe("08:15");
  expect(tasks).toBe(1);
  const convo = "/v1/ask-vaenyx/conversations";
  const chatId = await page.evaluate(async (base) => {
    const post = async (path, body) => {
      const res = await fetch(path, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!res.ok) throw new Error(await res.text());
      return res.json();
    };
    const { id } = await post(base, { title: "Practice" });
    for (const role of ["owner", "assistant"])
      await post(base + "/" + id + "/notes", {
        role,
        content: "Read this notice",
      });
    return id;
  }, convo);
  await page.route("**/routine-draft", (r) =>
    r.fulfill({
      json: {
        plan: {
          name: "Read a note",
          description: "Read a short note",
          mode: "one-shot",
          steps: [{ title: "Read", reuse: "vaenyx-family-notices" }],
        },
        summary: {
          does: "Read a short note",
          input: "A note",
          capabilities: [],
          corrections: [],
        },
      },
    }),
  );
  await page.goto("/?chat=" + chatId);
  await btn("Talk Back and Forth").click();
  await expect(btn("Cancel recording")).toBeVisible();
  await btn("Listening after replies · End").click();
  await expect(btn("Voice input")).toBeVisible();
  expect(recordings).toBe(0);
  await page.getByLabel("Reply Options").last().click();
  await btn("Save as a Button").click();
  await page.getByLabel("Button Name").fill("Read my letters");
  await btn("Add to Home").click();
  await expect(dialog).toContainText("Added to Home");
  await expect(btn("Use It Now")).toBeInViewport();
  await btn("Use It Now").click();
  await expect(dialog).toHaveCount(0);
  await expect(page.locator(".ask-vaenyx-chat-header")).toContainText(
    "Read my letters",
  );
  await page.locator(".family-go-home").click();
  await expect(home.getByText("Read my letters")).toBeVisible();
  const data = await page.evaluate(() =>
    fetch("/v1/family-home").then((r) => r.json()),
  );
  expect(data.pins).toHaveLength(5);
  await page.unroute("**/classify");
  let previews = 0;
  await page.route("**/v1/creation-drafts", (r) => {
    previews++;
    return r.fulfill({
      json: {
        kind: "routine",
        plan: {
          name: "My translation",
          description: "Translate to English",
          mode: "one-shot",
          steps: [{ title: "Translate", reuse: "vaenyx-family-notices" }],
        },
        summary: {
          does: "Translate to English",
          input: "A sentence",
          capabilities: [],
          corrections: [],
        },
      },
    });
  });
  await page
    .getByPlaceholder("Ask anything")
    .fill("Make a button to translate what I say into English");
  await btn("Send").click();
  await expect(dialog).toContainText("Translate to English");
  await expect(btn("Add to Home")).toBeInViewport();
  await btn("Cancel").click();
  await expect(dialog).toHaveCount(0);
  expect(previews).toBe(1);
  expect(
    await page.evaluate(
      async () => (await (await fetch("/v1/family-home")).json()).pins,
    ),
  ).toEqual(data.pins);
  await page.evaluate(() => localStorage.setItem("vaenyx.lang", "zh"));
  await page.goto("/");
  await expect(page.getByText("我的常用")).toBeVisible();
  await expect(page.locator("html")).toHaveAttribute("lang", "zh-CN");
  await expect(home.getByText("Read my letters")).toBeVisible();
  await page.screenshot({ path: info.outputPath("zh.png"), fullPage: true });
  await page.getByText("我的清单", { exact: true }).click();
  await expect(dialog).toContainText("milk");
  await btn("关闭").click();
  await home.getByText("今晚吃什么").click();
  await expect(page.locator(".dinner-planner").first()).toBeVisible();
  await page.goto("/");
  await home.getByText("看懂通知").click();
  await expect(page.locator(".household-board").first()).toBeVisible();
  await page.goto("/");
  await home.getByText("记下保修").click();
  await expect(page.locator(".household-board").first()).toBeVisible();
  await page.goto("/");
  await page.getByText("我的安排", { exact: true }).click();
  await expect(
    page.getByRole("button", { name: "定时任务", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
});
