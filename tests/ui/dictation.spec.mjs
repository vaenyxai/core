import { test, expect } from "@playwright/test";
test.use({
  launchOptions: {
    args: [
      "--use-fake-ui-for-media-stream",
      "--use-fake-device-for-media-stream",
    ],
  },
});

test("dictation on desktop and phone", async ({ page }, info) => {
  await page.route("**/v1/voice/status", (r) =>
    r.fulfill({ json: { connected: true, provider: "local-media" } }),
  );
  await page.route("**/v1/vision/status", (r) =>
    r.fulfill({ json: { connected: true, provider: "local-media" } }),
  );
  test.setTimeout(95_000);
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

  const btn = (name) => page.getByRole("button", { name, exact: true });
  const box = page.getByPlaceholder("Ask anything");
  let reviews = 0,
    segments = 0;
  let unlock;
  const held = new Promise((resolve) => {
    unlock = resolve;
  });
  await page.route("**/v1/voice/transcribe**", async (r) => {
    const u = new URL(r.request().url());
    expect(u.searchParams.get("dictation")).toBe("1");
    expect(r.request().postDataBuffer().subarray(0, 4).toString()).toBe("RIFF");
    if (u.searchParams.get("review")) {
      reviews++;
      await held;
      return r.fulfill({ json: { text: "Open Venix.", audioId: "" } });
    }
    segments++;
    return r.fulfill({
      json: {
        text: segments === 1 ? "Open Venix" : "More words.",
        audioId: "",
      },
    });
  });
  await btn("Voice input").click();
  await expect(btn("Pause")).toBeVisible();
  await page.waitForTimeout(1100);
  await btn("Pause").click();
  await expect(box).toHaveValue(/Venix/);
  await expect.poll(() => reviews).toBeGreaterThan(0);
  await box.focus();
  await box.evaluate((t) => t.setSelectionRange(5, 10));
  await page.keyboard.insertText("Vaenyx");
  await expect(page.locator(".term-chip").first()).toContainText(
    "Venix → Vaenyx",
  );
  unlock();
  await btn("Resume").click();
  // Drafts are lighter than muted labels but distinct from normal text in each palette.
  const draft = await box.evaluate((el) => {
    const sample = document.createElement("span");
    el.parentElement.append(sample);
    sample.style.color =
      "color-mix(in srgb, var(--text) 68%, var(--text-muted))";
    sample.style.background = "var(--bg-raised)";
    const { color, backgroundColor } = getComputedStyle(sample);
    sample.remove();
    return { color, backgroundColor };
  });
  await expect(box).toHaveCSS("color", draft.color);
  await expect(box).toHaveCSS("background-color", draft.backgroundColor);
  await page.waitForTimeout(1000);
  await btn("Stop Dictation").click();
  await expect(btn("Voice input")).toBeVisible();
  await expect(box).toHaveValue(/Open Vaenyx.*More words/s);
  for (const width of [1366, 390, 320]) {
    await page.setViewportSize({ width, height: 850 });
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(width);
    await page.screenshot({ path: info.outputPath("voice-" + width + ".png") });
  }
  await page.locator(".term-chip").first().click();
  await expect(box).toHaveValue(/Vaenyx/);
  await expect(page.locator(".term-chip")).toHaveCount(0);
  await box.evaluate((t) => t.setSelectionRange(5, 11));
  await page.keyboard.insertText("VaenyxAI");
  await expect(page.locator(".term-chip")).toHaveCount(0);
  await box.fill("字".repeat(20000));
  await expect(btn("Send")).toBeEnabled();
  await box.fill("字".repeat(20001));
  await expect(btn("Send")).toBeDisabled();
  await box.fill("");
  segments = 0;
  await btn("Voice input").click();
  await expect(btn("Pause")).toBeVisible();
  await page.waitForTimeout(1100);
  await btn("Stop Dictation").click();
  await expect(btn("Voice input")).toBeVisible();
  await expect(box).toHaveValue(/Venix/);
  await box.focus();
  await box.evaluate((t) => t.setSelectionRange(5, 10));
  await page.keyboard.insertText("Vaenyx");
  await expect(page.locator(".term-chip").first()).toBeVisible();
  await page.route("**/classify", (r) =>
    r.fulfill({ json: { decision: "chat" } }),
  );
  await page.route("**/messages/stream", (r) =>
    r.fulfill({
      contentType: "text/event-stream",
      body:
        "event: done\ndata: " +
        JSON.stringify({
          messages: [],
          conversation: {
            id: r.request().url().split("/").at(-3),
            title: "Speech",
            updatedAt: new Date().toISOString(),
          },
        }) +
        "\n\n",
    }),
  );
  // The browser holds only the recovery draft, scoped to its current chat.
  const drafts = () =>
    page.evaluate(async () => {
      const db = await new Promise((resolve, reject) => {
        const req = indexedDB.open("vaenyx-device-drafts");
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
      try {
        return await new Promise((resolve, reject) => {
          const req = db.transaction("drafts").objectStore("drafts").getAll();
          req.onsuccess = () => resolve(req.result);
          req.onerror = () => reject(req.error);
        });
      } finally {
        db.close();
      }
    });
  const learns = [];
  page.on("request", (r) => {
    if (
      r.url().endsWith("/voice/terms") &&
      r.postDataJSON()?.action === "learn"
    )
      learns.push(r.postDataJSON().pairs);
  });
  const edited = await box.inputValue();
  await expect.poll(drafts).toMatchObject([{ kind: "new", text: edited }]);
  const [before] = await drafts();
  expect(before.attachments).toEqual([]);
  expect(Object.keys(before).sort()).toEqual([
    "attachmentOmittedNames",
    "attachments",
    "clientMessageId",
    "deliveryState",
    "key",
    "kind",
    "modeId",
    "ownerId",
    "projectId",
    "scopeId",
    "text",
    "updatedAt",
  ]);
  const stream = "**/messages/stream";
  let release;
  const delayed = new Promise((resolve) => {
    release = resolve;
  });
  await page.route(
    stream,
    async (r) => {
      await delayed;
      await r.fulfill({
        status: 502,
        json: { error: "synthetic send failure" },
      });
    },
    { times: 1 },
  );
  const sending = page.waitForRequest(stream);
  await btn("Send").click();
  const first = await sending;
  const cid = first.url().split("/").at(-3);
  expect(first.postDataJSON().clientMessageId).toBe(before.clientMessageId);
  await expect.poll(drafts).toMatchObject([
    {
      kind: "conversation",
      scopeId: cid,
      text: edited,
      deliveryState: "uncertain",
      clientMessageId: before.clientMessageId,
    },
  ]);
  await expect(box).toHaveValue("");
  await expect(page.getByText(/Draft recovered/)).toHaveCount(0);
  release();
  await expect(page.getByText(/Draft recovered/)).toBeVisible();
  await expect(box).toHaveValue(edited);
  await expect(page.locator(".term-chip")).toHaveCount(1);
  expect(learns).toEqual([]);
  await expect.poll(drafts).toMatchObject([
    {
      kind: "conversation",
      scopeId: cid,
      text: edited,
      clientMessageId: before.clientMessageId,
      deliveryState: "editing",
    },
  ]);
  const retry = page.waitForRequest(stream);
  const learned = page.waitForResponse(
    (r) =>
      r.url().endsWith("/voice/terms") &&
      r.request().postDataJSON().action === "learn",
    { timeout: 10000 },
  );
  await btn("Send").click();
  expect(await (await learned).json()).toEqual([
    { from: "Venix", to: "Vaenyx" },
  ]);
  expect((await retry).postDataJSON().clientMessageId).toBe(
    before.clientMessageId,
  );
  expect(learns).toHaveLength(1);
  await expect.poll(drafts).toEqual([]);
  await expect(box).toHaveValue("");
  await expect(page.locator(".term-chip")).toHaveCount(0);
  await page.waitForTimeout(450);
  expect(await drafts()).toEqual([]);
  await btn("Personal Dictionary").click();
  await expect(page.locator(".dictation-panel")).toContainText(
    "Venix → Vaenyx",
  );
  await page.locator(".dictation-panel button").first().click();
  await expect(page.locator(".dictation-panel")).toContainText("No entries");
  await page.route("**/v1/voice/transcribe**", (r) =>
    r.fulfill({ status: 502, json: { error: "synthetic fault" } }),
  );
  await btn("Voice input").click();
  await expect(btn("Pause")).toBeVisible();
  await page.waitForTimeout(1000);
  await btn("Stop Dictation").click();
  await expect(btn("Retry")).toBeVisible();
  await expect(btn("Keep Text")).toHaveCount(0);
  await btn("Cancel recording").click();
  await expect(btn("Voice input")).toBeVisible();
  await expect(box).toHaveValue("");

  // A successful HTTP envelope without a transcript is not silence.
  await page.route(
    "**/v1/voice/transcribe**",
    (r) => r.fulfill({ json: { audioId: "" } }),
    { times: 1 },
  );
  await btn("Voice input").click();
  await expect(btn("Pause")).toBeVisible();
  await page.waitForTimeout(1100);
  await btn("Stop Dictation").click();
  await expect(btn("Retry")).toBeVisible();
  await page.route("**/v1/voice/transcribe**", (r) =>
    r.fulfill({ json: { text: "Retried words", audioId: "" } }),
  );
  await btn("Retry").click();
  await expect(btn("Voice input")).toBeVisible();
  await expect(box).toHaveValue("Retried words");
  await box.fill("");
  // A blank stretch is skipped. A failed one leaves the earlier words usable.
  let calls = 0;
  await page.route("**/v1/voice/transcribe**", (r) => {
    if (new URL(r.request().url()).searchParams.get("review"))
      return r.fulfill({ json: { text: "", audioId: "" } });
    calls++;
    return calls === 1
      ? r.fulfill({ json: { text: "", audioId: "" } })
      : calls === 2
        ? r.fulfill({ json: { text: "Kept words", audioId: "" } })
        : r.fulfill({ status: 502, json: { error: "synthetic fault" } });
  });
  await btn("Voice input").click();
  for (let part = 1; part <= 3; part++) {
    await expect(btn("Pause")).toBeVisible();
    await page.waitForTimeout(1100);
    await btn("Pause").click();
    await expect.poll(() => calls).toBeGreaterThanOrEqual(part);
    if (part === 3) break;
    await expect(btn("Retry")).toHaveCount(0);
    await btn("Resume").click();
  }
  await expect(btn("Retry")).toBeVisible();
  await expect(box).toHaveValue("Kept words");
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(320);
  await btn("Keep Text").click();
  await expect(btn("Voice input")).toBeVisible();
  await expect(box).toHaveValue("Kept words");
  await expect(btn("Send")).toBeEnabled();
  await expect(page.locator(".dictation-extras")).toContainText("Text kept.");

  // Unsent dictation returns after a reload, like typed text.
  await page.waitForTimeout(600);
  await page.reload();
  await expect(page.getByText("Draft recovered")).toBeVisible();
  await expect(box).toHaveValue("Kept words");
  await expect(page.locator(".term-chip")).toHaveCount(0);
  await btn("Discard").click();
  await expect(box).toHaveValue("");
  await expect.poll(drafts).toEqual([]);
  expect(learns).toHaveLength(1);

  // Drop the stream and the first status lookup. Reload must check the
  // original id, clear an accepted draft and never replay the message.
  let sends = 0;
  const checks = [];
  await page.route("**/messages/client/*", (r) => {
    checks.push(r.request().url().split("/").at(-1));
    return checks.length === 1
      ? r.abort()
      : r.fulfill({ json: { accepted: true } });
  });
  await page.route(stream, (r) => {
    sends++;
    return r.abort();
  });
  await page.route("**/v1/voice/transcribe**", (r) =>
    r.fulfill({ json: { text: "Check receipt", audioId: "" } }),
  );
  await btn("Voice input").click();
  await expect(btn("Pause")).toBeVisible();
  await page.waitForTimeout(1100);
  await btn("Stop Dictation").click();
  await expect(btn("Voice input")).toBeVisible();
  await expect(box).toHaveValue("Check receipt");
  const lost = page.waitForRequest(stream);
  await btn("Send").click();
  const id = (await lost).postDataJSON().clientMessageId;
  await expect(page.getByText(/Sending status is unknown/)).toBeVisible();
  await expect(box).toHaveValue("Check receipt");
  await expect.poll(drafts).toMatchObject([
    {
      kind: "conversation",
      clientMessageId: id,
      deliveryState: "uncertain",
    },
  ]);
  await page.reload();
  await expect.poll(() => checks).toEqual([id, id]);
  await expect.poll(drafts).toEqual([]);
  await expect(box).toHaveValue("");
  await expect(page.getByText(/Draft recovered/)).toHaveCount(0);
  expect(sends).toBe(1);
  expect(learns).toHaveLength(1);
});
