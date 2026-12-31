import { test, expect } from "@playwright/test";

test.use({ trace: "off" });
test("same-page Forge isolates trusted chats, approvals, changes and task controls", async ({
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

  const pid = "a".repeat(32),
    tid = "b".repeat(32),
    jobId = "c".repeat(32),
    token = "d".repeat(32);
  const old = "0".repeat(32);
  const model = {
    version: "1.31.1",
    projects: [
      {
        id: pid,
        name: "Trail Guide",
        threads: [
          { id: tid, title: "Mobile navigation", archived: false },
          { id: old, title: "Previous layout", archived: true },
        ],
      },
    ],
    busy: false,
    job: null,
    approval: null,
  };
  const writes = [];
  let offline = false,
    unknown = false,
    denied = false;
  const item = {
    id: "1".repeat(32),
    request: "Simplify the mobile navigation.",
    answer: "The menu now fits on one line.",
    failed: false,
    completedAt: Date.UTC(2026, 11, 30),
    elapsed: 8,
    verified: true,
    changes: [{ file: "navigation.css", diff: "+ gap: 8px;" }],
  };
  const job = {
    id: jobId,
    pid,
    tid,
    busy: true,
    failed: false,
    seconds: 12,
    step: "Checking small screens",
    plan: [{ title: "Run layout checks", state: "active" }],
    question: "",
  };
  const approval = {
    pid,
    tid,
    token,
    kind: "projectFiles",
    title: "Update navigation.css?",
    detail: "Apply the spacing change only.",
    files: ["navigation.css"],
    desktopOnly: false,
  };
  await page.route("**/v1/forge/workspace", async (route) => {
    const req = route.request();
    const body = req.postDataJSON();
    expect(req.headers().origin).toBe("http://localhost:3198");
    expect(req.headers()["x-vaenyx-action"]).toBe("1");
    if (denied)
      return route.fulfill({ status: 403, json: { error: "denied" } });
    if (offline) return route.fulfill({ status: 409, json: { error: "busy" } });
    if (body.op === "list") return route.fulfill({ json: model });
    if (body.op === "page")
      return route.fulfill({
        json: {
          older: !body.before,
          items: [
            body.before
              ? { ...item, id: "2".repeat(32), answer: "Earlier answer" }
              : item,
          ],
        },
      });
    writes.push(body);
    if (unknown) return route.abort();
    if (body.op === "start") {
      model.job = { ...job, tid: body.tid };
      model.busy = true;
      return route.fulfill({ json: { job: jobId } });
    }
    if (body.op === "approve") model.approval = null;
    if (body.op === "stop") {
      model.busy = false;
      model.job.busy = false;
      model.job.tid = tid;
    }
    return route.fulfill({ json: { ok: true } });
  });
  const live = page.locator(".fg-live");
  const action = (name) => live.getByRole("button", { name, exact: true });
  const draft = live.getByLabel("Message Forge");
  const refresh = () => live.locator(".fg-heading button").last().click();
  await daily.fill("Daily note");
  await entry.click();
  await action("Mobile navigation").click();
  await expect(live).toContainText(item.answer);
  await live.locator("summary").first().click();
  await expect(live).toContainText("+ gap: 8px");
  await page.screenshot({
    path: info.outputPath("forge-workspace-desktop.png"),
  });
  await action("Earlier Messages").click();
  await expect(live).toContainText("Earlier answer");
  await draft.fill("Review my draft");
  await live.getByText("Previous layout").click();
  await expect(draft).toBeDisabled();
  await action("Mobile navigation").click();
  await expect(draft).toHaveValue("Review my draft");
  await shell.getByRole("button", { name: "Vaenyx" }).click();
  await expect(daily).toHaveValue("Daily note");
  await entry.click();
  await expect(draft).toHaveValue("Review my draft");
  await action("New Chat").click();
  await expect(draft).toHaveValue("");
  await draft.fill("Update spacing");
  await action("Code").click();
  await action("Send").click();
  await expect(action("Stop")).toBeVisible();
  expect(writes).toHaveLength(1);
  expect(writes[0]).toMatchObject({
    op: "start",
    mode: "code",
    text: "Update spacing",
    pid,
    tid: "",
  });
  await draft.fill("Keep the colours");
  await action("Guide Task").click();
  await expect.poll(() => writes.length).toBe(2);
  model.approval = { ...approval, tid: "" };
  await expect(action("Approve Once")).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: info.outputPath("forge-workspace-phone.png") });
  for (const width of [390, 320, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 844 });
    expect(
      await live.evaluate((el) =>
        [
          el,
          ...el.querySelectorAll(
            ".fg-controls,.fg-main,.fg-side,.fg-buttons,.forge-review",
          ),
        ]
          .filter((n) => n.scrollWidth > n.clientWidth + 1)
          .map((n) => n.className),
      ),
    ).toEqual([]);
  }
  await action("Approve Once").click();
  await expect(action("Approve Once")).toHaveCount(0);
  expect(writes[2]).toEqual({
    op: "approve",
    pid,
    tid: "",
    token,
    allow: true,
  });
  model.approval = {
    ...approval,
    kind: "loginSource",
    token: "",
    desktopOnly: true,
    files: [],
    detail: "",
    title: "",
  };
  await expect(live).toContainText("Confirm this on the project computer.");
  await expect(action("Approve Once")).toHaveCount(0);
  model.approval = { ...approval, token: "f".repeat(32) };
  await action("Decline").click();
  await expect(action("Decline")).toHaveCount(0);
  expect(writes[3].allow).toBe(false);
  await action("Stop").click();
  await expect(action("Stop")).toHaveCount(0);
  await expect(live).toContainText(item.answer);
  await expect(draft).toHaveValue("Review my draft");
  offline = true;
  await refresh();
  await expect(live).toContainText("Forge is busy");
  await expect(action("Send")).toBeDisabled();
  offline = false;
  await refresh();
  await expect(action("Send")).toBeEnabled();
  unknown = true;
  await action("Send").click();
  await expect(live).toContainText("Outcome unknown");
  await expect(action("Send")).toBeDisabled();
  expect(writes.map((w) => w.op)).toEqual([
    "start",
    "steer",
    "approve",
    "approve",
    "stop",
    "start",
  ]);
  denied = true;
  await refresh();
  await expect(live).toHaveCount(0);
  await expect(shell).not.toContainText(item.answer);
  await expect(shell).toContainText("Owner access required");
});
