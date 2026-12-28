import { test, expect } from "@playwright/test";

test.use({ viewport: { width: 1440, height: 1040 }, deviceScaleFactor: 2 });

// A throwaway owner and synthetic providers. No catalogue, model or mailbox call.
test("AI settings separate assignments, provider management and personal app access", async ({
  page,
}, info) => {
  test.setTimeout(120000);
  page.setDefaultTimeout(16000);
  await page.route("**/v1/phone/**", (route) =>
    route.fulfill({ status: 503, json: { error: "No phone in UI test" } }),
  );
  const calls = [],
    errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("request", (request) => {
    const path = new URL(request.url()).pathname;
    if (
      request.method() !== "GET" &&
      /^\/v1\/(engines|ai|models|relay|app-profiles)\b/.test(path)
    )
      calls.push(path);
  });
  const providers = [
    {
      id: "codex",
      name: "ChatGPT (Codex)",
      kind: "cli-login",
      isDefault: true,
      capabilities: ["chat"],
    },
    {
      id: "claude-sub",
      name: "Claude",
      kind: "api-key", needsKey: true,
      capabilities: ["chat", "vision"],
    },
    {
      id: "groq",
      name: "Groq",
      kind: "api-key",
      capabilities: ["chat", "voice-in"],
    },
    { id: "local", name: "Local model", kind: "openai-compatible", needsBaseUrl: true, capabilities: ["chat"] },
  ].map((p) => ({ ...p, connected: true, healthy: true }));
  providers.push({ id: "gemini", name: "Gemini", kind: "api-key", needsKey: true, connected: false, healthy: false, capabilities: ["chat"] });
  const address = "https://mini-pc.tail12345.ts.net";
  const json = (path, value) =>
    page.route("**/v1/" + path, (r) => r.fulfill({ json: value }));
  await json("models/providers", { providers });
  await json("models/adopted", {
    adopted: {
      codex: [{ id: "gpt-6.2-sol" }],
      "claude-sub": [{ id: "claude-sonnet" }],
    },
    tests: {},
  });
  await json("legal/acknowledgements", {
    acknowledgements: [{ keyName: "legal.notice.capability.web" }],
  });
  const engine = { provider: "codex", model: "gpt-6.2-sol" };
  let autoBackup = false;
  await page.route("**/v1/engines/text/backup-policy", r => {
    if (r.request().method() === "POST") autoBackup = r.request().postDataJSON().enabled;
    return r.fulfill({json:{enabled:autoBackup}});
  });
  await page.route("**/v1/engines/*", (r) => {
    const slot = r.request().url().split("/").pop();
    const primary =
      {
        manual: engine,
        text: engine,
        vision: { provider: "qwen-local" },
        ocr: { provider: "windows-ocr" },
        imageOutput: { provider: "sd-local" },
        voice: {
          provider: "groq",
          model: "whisper-large-v3-turbo",
        },
      }[slot] ?? (slot === "speaking" || slot === "voiceOutput" ? null : engine);
    return r.fulfill({
      json: {
        slot,
        primary,
        backup:
          slot !== "voiceOutput" && slot !== "relaySubscription" && !["voice","vision","ocr","imageOutput"].includes(slot)
            ? { provider: "claude-sub", model: "claude-opus" }
            : null,
        follows: { primary: false, backup: false },
      },
    });
  });
  await json("relay", {
    settings: {
      enabled: true,
      fileHosts: [],
      maxFiles: 5,
      maxFileBytes: 1048576,
      maxTotalBytes: 1048576,
      timeoutSeconds: 180,
      maxCallsPerMinute: 30,
    },
    calls: [],
  });
  await json("app-profiles/relay-address", {
    address,
    state: "ready",
    local: true,
  });
  await json("relay/logins", {
    owner: { "openai-cli": true, "claude-cli": false },
    apps: [
      {
        id: "fictional",
        "openai-cli": true,
        "claude-cli": false,
        capabilityStatus: [],
      },
    ],
  });
  await json("app-profiles/fictional/personal-providers", {
    providers: [
      {
        id: "local",
        name: "Local",
        connected: true,
        approved: true,
        billing: "local",
      },
    ],
  });
  await page.route("**/v1/workspace", async route => {
    const response = await route.fetch();
    const workspace = await response.json();
    workspace.tasks = ["news-one", "news-two"].map(id => ({
      id, title: "Morning News", source: "owner", harness: "codex-harness", agent: "Vaenyx",
      scheduleCadence: "daily", scheduleTime: "07:00", scheduleEnabled: true,
    }));
    await route.fulfill({ response, json: workspace });
  });
  await page.goto("/");
  const button = (name) => page.getByRole("button", { name, exact: true });
  await page.getByLabel("Owner name").fill("Test Owner");
  await page
    .locator('input[type="password"]')
    .nth(0)
    .fill("synthetic-owner-123");
  await page
    .locator('input[type="password"]')
    .nth(1)
    .fill("synthetic-owner-123");
  await button("Create Vaenyx").click();
  await page.locator(".acceptance-choices button").first().click();
  await page.locator(".acceptance-continue").click();
  await button("Skip for now").click();
  await button("Skip").click();
  await page.getByRole("button", { name: /Start Using Vaenyx/ }).click();
  await page.locator(".sidebar-settings-button").click();
  await button("AI Settings").click();
  await expect(page.locator(".ai-tabs button")).toHaveText(["Connection", "Assign", "App Relay", "App Server"]);
  await expect(button("Connection")).toHaveAttribute("aria-pressed","true");
  const work = page.locator(".work-entry:visible");
  await expect(work).toContainText("Ask your administrator");
  await expect(work.getByRole("link")).toHaveCount(0);
  const installed = { site: "https://workspace.invalid/#ai" };
  await json("settings/work", installed);
  await work.getByRole("button", { name: "Check Again" }).click();
  await expect(work.getByRole("link")).toHaveAttribute("href", installed.site);
  await button("App Server").click();
  await expect(page).toHaveURL(/ai=work/);
  await expect(work).toContainText("Local Component Ready");
  await expect(work.getByRole("link")).toHaveAccessibleName("Manage Connections In Suite");
  await expect(work).toContainText("allow the apps you use");
  await expect(work).toContainText("Default Assign");
  await expect(work).toContainText("Secondary stays unchanged");
  await expect(work.getByRole("link")).toHaveAttribute("rel", "noopener noreferrer");
  await expect(work.getByRole("link")).toHaveAttribute("target", "_blank");
  await page.screenshot({ path: info.outputPath("work-desktop.png"), scale: "css" });
  for (const width of [390, 320]) {
    await page.setViewportSize({width, height: 840});
    for (const element of [work, page.locator(".ai-tabs")]) {
      expect(await element.evaluate(el=>el.scrollWidth <= el.clientWidth+1)).toBe(true);
    }
    await page.screenshot({ path: info.outputPath("work-" + width + ".png"), scale: "css" });
  }
  await page.setViewportSize({width: 1440, height: 1040});
  await page.unroute("**/v1/settings/work");
  await json("settings/work", {site:"https://workspace.invalid/#ai?login=unsafe"});
  await button("Connection").click();
  await button("App Server").click();
  await expect(work).toContainText("Could not check");
  await expect(work.getByRole("link")).toHaveCount(0);
  await page.unroute("**/v1/settings/work");
  await json("settings/work", installed);
  await work.getByRole("button", { name: "Check Again" }).click();
  await expect(work.getByRole("link")).toHaveAttribute("href", installed.site);
  await button("Assign").click();
  await expect(page.locator(".ai-row")).toHaveCount(9);
  const row = (id) => page.locator("#capability-block-" + id);
  await expect(row("text")).toContainText("scheduled tasks");
  await expect(page.locator(".ai-row .assign-task > small")).toHaveCount(9);
  await expect(row("ocr")).toContainText("scanned pages");
  await expect(page.locator('[id^="capability-block-schedule-"]')).toHaveCount(0);
  await expect(row("manual")).toContainText("gpt-6.2-sol");
  await expect(row("manual")).toContainText("claude-opus");
  await expect(row("text")).not.toContainText("Follows Main");
  await expect(row("vision")).toContainText("Qwen3-VL");
  await expect(row("ocr")).toContainText("Windows OCR");
  await expect(row("speaking")).toContainText("Not Set");
  await expect(page.locator(".assign-editor:visible")).toHaveCount(0);
  await page
    .locator(".ai-settings")
    .screenshot({ path: info.outputPath("capabilities.png") });
  const cards = page.locator(".assign-list > .ai-row");
  await expect(page.locator(".cap-heading")).toHaveCount(0);
  expect(await cards.evaluateAll(rows => rows.map(row => row.id.replace("capability-block-", "")))).toEqual([
    "text","web","manual","reading","vision","drawing","hearing","speaking","ocr",
  ]);
  for (const card of await cards.all()) {
    await expect(card).toHaveCSS("border-top-style", "solid");
    await expect(card).toHaveCSS("border-bottom-style", "solid");
  }
  await page.mouse.move(0,0);
  const tabs = page.locator(".ai-tabs");
  const tabTop = () => tabs.evaluate(el => Math.round(el.getBoundingClientRect().top));
  const alignTabs = async () => {
    await tabs.evaluate(el => el.scrollIntoView({block:"start", behavior:"instant"}));
  };
  await alignTabs();
  // Measure layout after the pressed button returns to its resting scale.
  const actionBounds = async locator => locator.evaluateAll(async nodes => {
    await Promise.allSettled(nodes.flatMap(n => n.getAnimations().map(a => a.finished)));
    return nodes.map(node => {
      const {x, y, width, height, right, bottom} = node.getBoundingClientRect();
      return {x, y, width, height, right, bottom};
    });
  });
  const actions = await actionBounds(row("manual").locator(".assign-actions button"));
  expect(actions).toHaveLength(4);
  for (const box of actions) expect(box.height).toBeGreaterThanOrEqual(44);
  for (const i of [0,1]) {
    expect(actions[i+2].y-actions[i].bottom).toBeGreaterThanOrEqual(6);
    expect(actions[i+2].x).toBe(actions[i].x);
  }
  await page.screenshot({path:info.outputPath("cap-desktop.png"), scale:"css"});
  await page.locator("#engines").screenshot({path:info.outputPath("cap-panel.png"), scale:"css"});
  await expect(page.locator(".assign-line:visible")).toHaveCount(18);
  await expect(row("manual").getByRole("button",{name:"Change"})).toHaveCount(2);
  await expect(page.locator("#engines > :last-child")).toHaveClass("capability-cost");
  await expect(row("text")).toContainText("Main");
  await expect(row("manual")).toContainText("Research");
  await expect(row("fetching")).toHaveCount(0);
  await expect(row("manual").getByRole("button",{name:"Change"}).first()).toHaveCSS("border-top-style","solid");
  await button("File Access").click();
  const files = row("fetching");
  await expect(files.getByRole("button",{name:"Choose Folder"})).toBeVisible();
  const pathButton=files.locator(".door-add");
  await expect(pathButton).toHaveText("Add Path");
  await expect.poll(async()=> (await pathButton.boundingBox()).height).toBeLessThan(62);
  await pathButton.scrollIntoViewIfNeeded();
  await page.screenshot({path:info.outputPath("files-desktop.png"),scale:"css"});
  await pathButton.click();
  await expect(files.getByRole("textbox")).toBeVisible();
  await files.getByRole("textbox").blur();
  await button("AI Settings").click();
  const speaking = row("speaking").getByRole("switch");
  await speaking.click();
  await expect(speaking).not.toBeChecked();
  await speaking.click();
  await expect(speaking).toBeChecked();
  await expect(row("speaking")).toContainText("Not Set");
  await button("Connection").click();
  await expect(page.getByText("Explore Free Options", {exact:true})).not.toBeVisible();
  await expect(page.getByText("App Permissions And Usage", {exact:true})).not.toBeVisible();
  await expect(page.locator("#ai-diagnostics")).toHaveCount(0);
  const models = page.locator(".ai-models");
  await expect(models.locator(".ai-group")).toHaveText([
    "1 · Subscription", "2 · API", "3 · AI App Server", "4 · Local Model",
  ]);
  const codex = models.locator("#model-card-codex");
  const local = models.locator("#model-card-local");
  await expect(codex).toContainText("Connected");
  await expect(models.getByText("Main", { exact: true })).toHaveCount(0);
  await expect(models.getByText("Local Voice", {exact:true})).toBeVisible();
  await expect(local).toBeInViewport();
  await expect(page.getByText("Saved",{exact:true}).first()).not.toBeVisible({timeout:8000});
  await page.screenshot({ path: info.outputPath("models-desktop.png"),scale:"css" });
  await models.screenshot({ path: info.outputPath("models.png") });
  await button("Add API Provider").click();
  await expect(page.getByRole("option", { name: /Local|Claude|Codex/ })).toHaveCount(0);
  await page.getByRole("option", {name: /^Gemini/}).click();
  const gemini = models.locator("#model-card-gemini");
  await expect(gemini.getByPlaceholder("Gemini API Key")).toHaveAttribute("type", "password");
  await expect(gemini).toContainText("free tier trains");
  await gemini.getByRole("button", { name: "Cancel" }).click();
  await expect(gemini).toHaveCount(0);
  await local.getByRole("button", { name: "Address" }).click();
  await expect(local.getByPlaceholder(/Base URL/)).toBeVisible();
  await expect(local.locator("input[type=password]")).toHaveCount(0);
  await local.getByRole("button", {name:"Disconnect"}).click();
  await local.getByRole("button", {name:"Keep"}).click();
  await local.getByRole("button", {name:"Cancel"}).click();
  await codex.getByRole("button", {name:"Account"}).click();
  await expect(codex.getByRole("button", {name:"Reconnect ChatGPT"})).toBeVisible();
  await expect(codex.locator(".context-disclaimer")).toBeVisible();
  await codex.getByRole("button", {name:"Close"}).click();
  await expect(models.getByText("Manage Models")).toHaveCount(0);
  await button("Assign").click();
  await expect(page.getByText("Manage Models",{exact:true})).toHaveCount(0);
  await expect(page.locator(".assign-library")).toHaveCount(0);
  const codexList = "models/providers/codex/catalogue";
  const longId = "sample-" + "long".repeat(23);
  await json(codexList, {models:["gpt-6.2-sol","gpt-6.3-astra","sample-new","sample-new", longId],
    efforts:[{id:"gpt-6.2-sol",efforts:["medium","low","low","unknown"]},
      {id:"sample-new",efforts:["high"]}]});
  const main = row("manual").locator('[data-side="primary"]');
  await main.getByRole("button",{name:"Change"}).click();
  const find = button("Find New Models");
  const model = button("manual primary model");
  const beforeFind = calls.length;
  const path = main.locator(".assign-path");
  await expect(model).toHaveText("gpt-6.2-sol · Auto");
  await expect(main).toContainText("3 new in the model list");
  await find.click();
  await expect(main).toContainText("3 new in the model list");
  await expect(button("Back To Selection")).toHaveCount(0);
  await expect(path.locator(".picker")).toHaveCount(3);
  await expect(button("manual primary type")).toHaveText("Subscription");
  await expect(button("manual primary provider")).toHaveText("ChatGPT (Codex)");
  await expect(model).toHaveText("gpt-6.2-sol · Auto");
  await expect(button("Test & Save")).toBeVisible();
  await alignTabs();
  await page.mouse.move(0,0);
  const [saveAction,cancelAction] = await actionBounds(main.locator(".assign-editor .assign-actions button"));
  expect(cancelAction.right).toBe(actions[1].right);
  expect(cancelAction.width).toBe(actions[1].width);
  expect(saveAction.right).toBe(actions[0].right);
  const controls = await actionBounds(path.locator("button"));
  expect(controls).toHaveLength(4);
  for (const control of controls) {
    expect(control.y).toBe(controls[0].y);
    expect(control.height).toBe(controls[0].height);
  }
  // Fractional grid tracks round to 1/64 CSS px in Chromium.
  expect(Math.abs(controls.at(-1).right - cancelAction.right)).toBeLessThan(0.05);
  await page.screenshot({path:info.outputPath("finder-desktop.png"),scale:"css"});
  await model.press("Enter");
  expect((await page.getByRole("option").allTextContents()).slice(0,4)).toEqual([
    "gpt-6.3-astra · New", "gpt-6.2-sol · Auto", "gpt-6.2-sol · Low", "gpt-6.2-sol · Medium",
  ]);
  await expect(page.getByRole("option",{name:"gpt-6.2-sol · Auto",exact:true})).toHaveCount(1);
  await expect(page.getByRole("option",{name:"gpt-6.2-sol · Low",exact:true})).toHaveCount(1);
  await expect(page.getByRole("option",{name:"gpt-6.2-sol · Medium",exact:true})).toBeVisible();
  await expect(page.getByRole("option",{name:/unknown|gpt-6.2-sol · High/})).toHaveCount(0);
  await page.screenshot({path:info.outputPath("efforts-desktop.png"),scale:"css"});
  const fresh = page.getByRole("option",{name:"sample-new · Auto · New",exact:true});
  await expect(fresh).toHaveCount(1);

  await fresh.click();
  await expect(model).toHaveText("sample-new · Auto · New");
  await expect(button("Test And Add")).toBeVisible();
  await expect(button("Test & Save")).toHaveCount(0);
  await page.route("**/v1/" + codexList, r => r.fulfill({ status:503, json:{error:"Sample catalogue unavailable"} }),{times:1});
  await find.click();
  await expect(main).toContainText("Sample catalogue unavailable");
  await expect(model).toHaveText("sample-new · Auto · New");
  await find.click();
  await expect(main).toContainText("3 new in the model list");
  await expect(model).toHaveText("sample-new · Auto · New");
  await model.click();
  await page.getByRole("option",{name:longId + " · New"}).click();
  for(const width of [320,390]) {
    await page.setViewportSize({width,height:820});
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    expect(await main.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(1);
    await model.click();
    await expect(fresh).toBeVisible();
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    await page.keyboard.press("Escape");
  }
  await page.setViewportSize({width:1440,height:1040});
  await model.click();
  await page.getByRole("option",{name:"Enter Model ID…"}).click();
  await page.getByRole("textbox",{name:"Model ID"}).fill("sample-manual");
  await button("Add To Test").click();
  await expect(model).toContainText("sample-manual");
  const claudeList = "models/providers/claude-sub/catalogue";
  await page.route("**/v1/" + claudeList, r => r.fulfill({status:503,json:{error:"Sample Claude unavailable"}}), {times:1});
  await button("manual primary provider").click();
  await page.getByRole("option",{name:"Claude",exact:true}).click();
  await expect(main).toContainText("Sample Claude unavailable");
  await model.click();
  await expect(fresh).toHaveCount(0);
  await page.keyboard.press("Escape");
  await main.getByRole("button",{name:"Cancel",exact:true}).click();
  expect(calls).toHaveLength(beforeFind);
  await expect(main).toContainText("gpt-6.2-sol");
  await expect(main.locator(".assign-editor")).toHaveCount(0);
  const secondary = row("manual").locator('[data-side="backup"]');
  await json(claudeList,{models:["claude-opus","claude-sonnet","claude-haiku-5-5","claude-sonnet-5-6"],
    efforts:[{id:"claude-sonnet-5-6",efforts:["low","medium"]},{id:"claude-opus",efforts:["max"]},{id:"claude-sonnet",efforts:["medium","high"]}]});
  await secondary.getByRole("button",{name:"Change"}).click();
  const backupModel = button("manual backup model");
  await expect(secondary).toContainText("2 new in the model list");
  await backupModel.click();
  await expect(page.getByRole("option").first()).toHaveText("claude-sonnet-5-6 · Auto · New");
  await expect(page.getByRole("option",{name:"claude-sonnet-5-6 · Medium · New"})).toBeVisible();
  await page.keyboard.press("Escape");
  await find.click();
  await expect(secondary).toContainText("2 new in the model list");
  await expect(backupModel).toHaveText("claude-opus · Auto");
  await alignTabs();
  await page.mouse.move(0,0);
  await backupModel.click();
  await expect(page.getByRole("option",{name:"claude-sonnet-5-6 · Auto · New"})).toBeVisible();
  await page.screenshot({path:info.outputPath("finder-menu.png"),scale:"css"});
  await page.getByRole("option",{name:"claude-sonnet-5-6 · Medium · New"}).click();
  const [clear, add, cancel] = await actionBounds(secondary.locator(".assign-actions button"));
  expect([clear.width, add.width, cancel.width]).toEqual([90, 90, 90]);
  expect([clear.y, add.y, cancel.y]).toEqual([add.y, add.y, add.y]);
  expect([add.right, cancel.right]).toEqual([actions[0].right, actions[1].right]);
  await page.screenshot({path:info.outputPath("candidate-desktop.png"),scale:"css"});
  await page.keyboard.press("Escape");
  await secondary.getByRole("button",{name:"Cancel",exact:true}).click();
  expect(calls).toHaveLength(beforeFind);
  const created = await page.request.post(
    new URL("/v1/app-profiles", page.url()).href,
    { data: { kind: "relay", name: "Sample Mail" } },
  );
  expect(created.ok()).toBe(true);
  const usageRow = { appId:"fictional", appName:"Sample Mail", engine:"openai-cli", calls:12, inputTokens:null, outputTokens:null };
  const sampleCall = {task:"Classification",engine:"openai-cli",capability:"text_analysis",ms:2100,ok:true,failure:null,createdAt:"2026-12-26 03:32:00"};
  await json("relay/usage", {month:"2026-12",rows:[{...usageRow,appId:"core",calls:60},{...usageRow,appId:"old",appName:"Removed app",calls:10}]});
  await alignTabs();
  const before = await tabTop();
  await button("App Relay").click();
  await expect(button("Generate And Copy Code")).toBeVisible();
  await expect(page.locator(".relay-overview")).toContainText("60 calls");
  expect(Math.abs(before - await tabTop())).toBeLessThanOrEqual(2);
  await expect(button("Copy Computer Number")).toHaveCount(0);
  await expect(page.getByRole("combobox",{name:"Choose App"})).toHaveCount(0);
  await expect(button("Generate And Copy Code")).toBeEnabled();
  const name = page.locator(".pair-name");
  const editor = page.getByRole("textbox", { name: "Vaenyx Display Name" });
  const panel = page.locator(".pair-rows");
  const url = page.url();
  await expect(name).toHaveText("Sample Mail");
  await page.screenshot({path:info.outputPath("relay-desktop.png"),scale:"css"});
  await expect(panel.locator("summary")).toHaveCount(0);
  await expect(panel.getByRole("button")).toHaveCount(3);
  const tools = page.locator(".pair-tools");
  await expect(tools).not.toContainText("Registered Name");
  const rename = button("Rename");
  const disconnect = button("Disconnect");
  expect((await rename.boundingBox()).y).toEqual((await disconnect.boundingBox()).y);
  expect((await page.locator(".pair-rows").boundingBox()).height).toBeLessThan(60);
  await disconnect.click();
  await expect(button("Confirm Disconnect")).toBeVisible();
  await tools.getByRole("button", { name: "Cancel", exact:true }).click();
  const height = (await panel.boundingBox()).height;
  const left = (await name.boundingBox()).x;
  await rename.click();
  await expect(editor).toBeFocused();
  await expect(editor).toHaveValue("Sample Mail");
  expect((await editor.boundingBox()).x).toBe(left);
  expect((await panel.boundingBox()).height).toBe(height);
  await expect(panel.getByRole("button")).toHaveCount(2);
  await editor.fill("Discard");
  await editor.press("Escape");
  await expect(name).toHaveText("Sample Mail");
  await expect(rename).toBeFocused();
  await rename.click();
  await editor.fill(" ");
  await expect(button("Save")).toBeDisabled();
  await editor.fill("Work Mail");
  await expect(disconnect).toBeHidden();
  const refresh = button("Refresh Apps");
  const listPath = "**/v1/app-profiles";
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  await page.route(listPath, async (route) => {
    await gate;
    await route.abort("failed");
  }, { times: 1 });
  await refresh.click();
  await expect(button("Refreshing…")).toBeDisabled();
  release();
  await expect(page.getByText("Could not refresh apps. Try again.")).toBeVisible();
  await expect(refresh).toBeEnabled();
  await expect(editor).toHaveValue("Work Mail");
  await refresh.click();
  await expect(button("Refreshed")).toBeVisible();
  await expect(page.getByText("Could not refresh apps. Try again.")).toHaveCount(0);
  await button("Assign").click();
  await button("App Relay").click();
  await expect(editor).toHaveValue("Work Mail");
  await button("Save").click();
  await expect(name).toHaveText("Work Mail");
  await expect(rename).toBeFocused();
  expect((await panel.boundingBox()).height).toBe(height);
  await expect(page).toHaveURL(url);
  await page.reload();
  await expect(name).toHaveText("Work Mail");
  await expect(name).toHaveAttribute("title", /Sample Mail/);
  await rename.click();
  await editor.fill("Second name");
  await editor.press("Enter");
  await expect(name).toHaveText("Second name");
  await rename.click();
  await editor.clear();
  await expect(editor).toHaveAttribute("placeholder","Sample Mail");
  await button("Save").click();
  await expect(name).toHaveText("Sample Mail");
  await page.route("**/v1/app-profiles/pair", route => route.fulfill({json: {legacy:["notes"],tested:[]}}), {times:1});
  await json("app-profiles", [
    {
      kind: "relay",
      id: "fictional",
      name: "example.test · 12345678",
      enabled: true,
      personalEngine: "openai-cli",
    },
    { kind: "relay", id: "calendar", name: "Calendar", enabled: true },
    { kind: "relay", id: "notes", name: "Notes", enabled: true },
  ]);
  await button("Refresh Apps").click();
  await expect(name.first()).toHaveText("example.test · 12345678");
  await expect(panel.getByRole("button")).toHaveCount(9);
  await expect(panel).not.toContainText("Previous");
  await expect(panel.getByRole("img", {name:/Legacy connection/})).toHaveCount(1);
  await expect(panel.getByRole("img", {name:/Paired connection/})).toHaveCount(2);
  await expect(page.locator(".pair-count")).toHaveText("3");
  await expect(button("Refreshed")).toBeVisible();
  await expect(refresh).toBeVisible();
  await page.mouse.move(0,0);
  await page.screenshot({ path: info.outputPath("desktop.png") });
  await page.locator(".ai-apps").screenshot({ path: info.outputPath("relay-panel.png") });
  await rename.first().click();
  await editor.fill("Work Mail");
  await page.mouse.move(0,0);
  await page.locator(".ai-apps").screenshot({path:info.outputPath("relay-edit.png")});
  await button("Cancel").click();
  await expect(name.first()).toHaveText("example.test · 12345678");
  await expect(button("Manage Providers")).toHaveCount(0);
  await expect(page.getByText("App Permissions And Usage",{exact:true})).toHaveCount(0);
  const usage = button("Usage");
  const report = panel.locator(".relay-report");
  await json("relay/usage?appId=fictional", {month:"2026-12",rows:[usageRow,{...usageRow,engine:"api-local",calls:4},{...usageRow,engine:"api-openai",calls:1}],calls:[
    sampleCall, {...sampleCall, task:"Draft Reply",ms:3400,createdAt:"2026-12-26 03:30:00"},
    {...sampleCall, ms:7800,ok:false,failure:"RELAY_TIMEOUT",createdAt:"2026-12-26 03:15:00"}]});
  await json("relay/usage?appId=calendar", {month:"2026-12",rows:[],calls:[]});
  await json("relay/usage?appId=notes", {month:"2026-12",rows:[usageRow],calls:[sampleCall]});
  await usage.first().click();
  await expect(report).toContainText("12 calls");
  await expect(report).toContainText("Local");
  await expect(report).toContainText("OpenAI API");
  await expect(report).not.toContainText("tokens");
  await expect(report).toContainText("Draft Reply");
  await page.mouse.move(0,0);
  await page.locator(".ai-settings").screenshot({path:info.outputPath("relay-usage.png")});
  await page.screenshot({path:info.outputPath("usage-desktop.png"),scale:"css"});
  await expect(report.getByText("RELAY_TIMEOUT")).toBeVisible();
  await button("Manage Providers").click();
  await expect(report.locator("select")).toContainText("Local · Approved");
  await usage.nth(1).click();
  await expect(report).toHaveCount(1);
  await expect(report).toContainText("No calls this month");
  await expect(report).not.toContainText("Draft Reply");
  await expect(button("Manage Providers")).toHaveCount(0);
  await usage.nth(2).click();
  await expect(report).toContainText("Usage unavailable.");
  await expect(report).not.toContainText("Classification");
  await usage.nth(2).click();
  const overview = page.locator(".relay-overview");
  await expect(overview.locator("details")).toHaveCount(0);
  await expect(overview).toContainText("60 calls");
  await expect(overview).toContainText("Removed App");
  await expect(overview.getByText("File Sources",{exact:true})).toBeVisible();
  await expect(overview.getByRole("spinbutton")).toHaveCount(5);
  await expect(page.locator(".door-key-row")).toHaveCount(0);
  await page
    .locator(".ai-settings")
    .screenshot({ path: info.outputPath("apps.png") });
  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 800 });
    await button("Assign").click();
    await alignTabs();
    const top = await tabTop();
    await button("App Relay").click();
    expect(Math.abs(top - await tabTop())).toBeLessThanOrEqual(2);
    await overview.getByRole("button",{name:/Add Domain/}).click();
    const domain = overview.getByPlaceholder("files.example.com");
    await expect(domain).toBeVisible();
    expect(await overview.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(1);
    await domain.blur();
    await usage.first().click();
    await expect(report).toContainText("12 calls");
    expect(await panel.evaluate(e=>e.scrollWidth-e.clientWidth)).toBeLessThanOrEqual(1);
    await expect(report.getByText("RELAY_TIMEOUT")).toBeVisible();
    const lastCall = page.locator(".relay-recent li:last-child");
    await expect(lastCall).toContainText("Classification");
    const provider = await lastCall.getByText("OpenAI",{exact:true}).boundingBox();
    const elapsed = await lastCall.getByText("7.8s",{exact:true}).boundingBox();
    expect(Math.abs(provider.y-elapsed.y)).toBeLessThan(2);
    await page.locator(".ai-apps").screenshot({path:info.outputPath("usage-"+width+".png"),scale:"css"});
    await usage.first().click();
    const mobileHeight = (await panel.boundingBox()).height;
    await rename.first().click();
    await expect(editor).toBeVisible();
    expect((await panel.boundingBox()).height).toBe(mobileHeight);
    expect(await panel.evaluate(e=>e.scrollWidth-e.clientWidth)).toBeLessThanOrEqual(1);
    await button("Cancel").click();
    for (const tab of ["App Relay", "Connection", "Assign"]) {
      await button(tab).click();
      await expect
        .poll(() =>
          page
            .locator(".ai-settings")
            .evaluate((e) => e.scrollWidth - e.clientWidth),
        )
        .toBeLessThanOrEqual(1);
      if (width === 390)
        await page
          .locator(".ai-settings")
          .screenshot({ path: info.outputPath(tab + "-mobile.png") });
    }
  }
  expect(errors).toEqual([]);
  expect(calls).toHaveLength(3);
  for (const path of calls) expect(path).toMatch(/display-name$/);

  // Change only Text and test the exact choice, never a real subscription.
  let textChoice, secondChoice;
  const probes = [];
  await expect(row("manual").getByRole("button",{name:"Test",exact:true}).first()).toHaveAttribute("title",/internet/);
  let webDraft, releaseSearch;
  const pendingSearch = new Promise(resolve => { releaseSearch = resolve; });
  await page.route("**/v1/capability-test/web?*", async r=>{
    await pendingSearch;
    webDraft=r.request().postDataJSON().draft;
    return r.fulfill({json:{status:"ok",engine:"Claude",detail:"Live search · time.is"}});
  });
  const webSide = row("web").locator('[data-side="backup"]');
  await webSide.getByRole("button",{name:"Change"}).click();
  await button("Test Only").click();
  await expect(button("Searching…")).toBeDisabled();
  await expect(button("Cancel")).toBeDisabled();
  await expect(webSide).not.toContainText("Enable this task");
  releaseSearch();
  await expect(webSide).toContainText("time.is");
  expect(webDraft).toMatchObject({provider:"claude-sub",model:"claude-opus"});
  await button("Cancel").click();
  await page.route("**/v1/engines/text", (r) => {
    if (r.request().method() === "POST") {
      const {which,choice} = r.request().postDataJSON();
      if (which === "primary") textChoice = choice;
      else secondChoice = choice;
    }
    return r.fulfill({
      json: {
        slot: "text",
        primary: textChoice ?? engine,
        backup: secondChoice ?? null,
        follows: { primary: false, backup: false },
      },
    });
  });
  await page.route("**/v1/settings/chat-test", (r) => {
    const { provider, model, effort } = r.request().postDataJSON();
    probes.push([provider, model, effort]);
    return r.fulfill({
      json: { status: "passed", message: "PONG", output:"PONG", provider, model, effort },
    });
  });
  await page.setViewportSize({ width: 1280, height: 900 });
  const change = side=>row("text").locator('[data-side="'+side+'"]').getByRole("button",{name:/^(Change|Choose)$/}).click();
  const subscription = async side=>{
    await change(side);
    await button("text "+side+" type").click();
    await page.getByRole("option",{name:"Subscription",exact:true}).click();
  };
  await subscription("primary");
  await button("text primary provider").click();
  await page.getByRole("option", { name: /^Claude/ }).click();
  await button("text primary model").click();
  await page.getByRole("option", { name: "claude-sonnet · High", exact:true }).click();
  const save = row("text").getByRole("button",{name:"Test & Save"});
  await page.mouse.move(0,0);
  await page.locator(".ai-tabs").evaluate(el=>el.scrollIntoView({block:"start"}));
  await page.screenshot({path:info.outputPath("assign-desktop.png"),scale:"css"});
  await page.emulateMedia({colorScheme:"light"});
  await expect(save).toBeVisible();
  for(const width of [320,390]){
    await page.setViewportSize({width,height:820});
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  }
  await alignTabs();
  await expect.poll(() => page.locator(".sidebar").evaluate(el =>
    el.getBoundingClientRect().right)).toBeLessThanOrEqual(0);
  await page.screenshot({path:info.outputPath("compact-mobile.png"),scale:"css",animations:"disabled"});
  await page.emulateMedia({colorScheme:"dark"});
  await page.setViewportSize({width:1440,height:960});
  expect(textChoice).toBeUndefined();
  await page.route("**/v1/settings/chat-test",r=>r.fulfill({json:{status:"failed",message:"Sample failure"}}),{times:1});
  await save.click();
  await expect(row("text")).toContainText("Sample failure");
  expect(textChoice).toBeUndefined();
  await page.route("**/v1/settings/chat-test",r=>r.fulfill({json:{status:"passed",provider:"claude-sub",output:"PONG",model:"wrong"}}),{times:1});
  await save.click();
  await expect(row("text")).toContainText("Could not verify the selected model");
  expect(textChoice).toBeUndefined();
  await page.route("**/v1/settings/chat-test",r=>r.fulfill({json:{status:"passed",provider:"claude-sub",output:"PONG",model:"claude-sonnet",effort:"medium"}}),{times:1});
  await save.click();
  await expect(row("text")).toContainText("Could not verify the selected model");
  expect(textChoice).toBeUndefined();
  await save.click();
  await expect(row("text")).toContainText(
    "claude-sonnet · High",
  );
  await expect(row("manual")).toContainText(
    "gpt-6.2-sol",
  );
  await expect(row("text")).toContainText("Passed");
  expect(probes).toEqual([["claude-sub", "claude-sonnet","high"]]);
  expect(textChoice).toEqual({provider:"claude-sub",model:"claude-sonnet",effort:"high"});
  await subscription("backup");
  await button("text backup provider").click();
  await page.getByRole("option", {name:/^ChatGPT/}).click();
  await button("text backup model").click();
  await page.getByRole("option", {name:"gpt-6.2-sol · Low",exact:true}).click();
  await save.click();
  await expect(save).toHaveCount(0);
  await change("backup");
  expect(secondChoice).toEqual({provider:"codex",model:"gpt-6.2-sol",effort:"low"});
  await expect(button("text backup model")).toHaveText("gpt-6.2-sol · Low");
  await button("text backup model").click();
  await page.getByRole("option",{name:"gpt-6.2-sol · Medium",exact:true}).click();
  await expect(row("text").locator(".engine-side-result")).toHaveCount(1);
  await row("text").getByRole("button",{name:"Cancel"}).click();
  await expect(row("text").locator(".engine-side-result")).toHaveCount(2);
  expect(probes).toEqual([["claude-sub","claude-sonnet","high"],["codex","gpt-6.2-sol","low"]]);
  expect(calls.filter(p => p.startsWith("/v1/engines/"))).toEqual(Array(2).fill("/v1/engines/text"));
  await page.setViewportSize({width:1440,height:960});
  await page.mouse.move(0,0);
  await row("manual").screenshot({path:info.outputPath("cap-edit.png")});

  const toggle = row("text").getByRole("switch",{name:/Auto Backup/});
  await expect(toggle).not.toBeChecked();
  await toggle.click();
  await row("text").getByRole("button",{name:"Cancel"}).click();
  expect(autoBackup).toBe(false);
  await toggle.click();
  await button("Allow Both Ways").click();
  await expect(toggle).toBeChecked();
  expect(autoBackup).toBe(true);
  await toggle.click();
  await expect(toggle).not.toBeChecked();
  expect(autoBackup).toBe(false);

  const vision = row("vision").locator('[data-side="backup"]');
  await vision.getByRole("button",{name:"Choose"}).click();
  await button("vision backup type").click();
  await page.getByRole("option",{name:"Subscription",exact:true}).click();
  const confirmRemote = vision.getByRole("checkbox");
  const applyRemote = vision.getByRole("button",{name:"Test & Save"});
  await expect(applyRemote).toBeDisabled();
  await confirmRemote.check();
  await expect(applyRemote).toBeEnabled();
  let mediaProbe,mediaSave;
  await page.route("**/v1/capability-test/vision?*",r=>{
    mediaProbe=r.request().postDataJSON();
    return r.fulfill({json:{status:"ok",engine:"Claude",detail:"Sample OK"}});
  });
  await page.route("**/v1/engines/vision",r=>{
    if(r.request().method()==="POST") mediaSave=r.request().postDataJSON();
    return r.fulfill({json:{slot:"vision",primary:{provider:"qwen-local"},backup:mediaSave?.choice??null}});
  });
  await applyRemote.click();
  await expect(vision).toContainText("Sample OK");
  expect(mediaProbe).toEqual({draft:{provider:"claude-sub"}});
  expect(mediaSave).toEqual({which:"backup",choice:mediaProbe.draft,allowRemoteBackup:true});

  // No microphone, speaker or provider is used in the browser fixture.
  const audioCalls = [];
  const audioSample = async r => {
    const probe = JSON.parse(decodeURIComponent(r.request().headers()["x-vaenyx-voice-test"]));
    audioCalls.push([probe.side,probe.provider]);
    return r.fulfill({json:{text:"sample",audioId:"sample",note:{provider:probe.provider}}});
  };
  await page.route("**/v1/voice/speak", audioSample);
  await page.route("**/v1/voice/transcribe?*", audioSample);
  await json("engines/voiceOutput",{slot:"voiceOutput",primary:{provider:"gemini"},backup:{provider:"workersai"}});
  await json("engines/voice",{slot:"voice",primary:{provider:"groq"},backup:{provider:"workersai",model:"@cf/openai/whisper-large-v3-turbo"}});
  await json("models/providers",{providers:[...providers.filter(p=>p.id!=="gemini"),
    ...["openai","gemini","workersai"].map(id=>({id,name:id,kind:"api-key",connected:true,healthy:true,capabilities:["voice-out","voice-in"]}))]});
  await page.goto("/?view=settings&ai=capabilities");
  await expect(row("text")).toContainText("claude-sonnet");
  await expect(row("text")).toContainText("gpt-6.2-sol");
  await page.evaluate(() => {
    navigator.mediaDevices.getUserMedia = async () => ({getTracks:()=>[]});
    window.MediaRecorder = class {
      start(){this.state="recording";}
      stop(){this.state="inactive";this.ondataavailable({data:new Blob(["sample"])});this.onstop();}
    };
    window.Audio = class {async play(){}};
  });
  for (const id of ["speaking","hearing"]) {
    for (const which of ["primary","backup"]) {
      const side = row(id).locator('[data-side="'+which+'"]');
      await side.getByRole("button",{name:"Test",exact:true}).click();
      await expect(side.locator(".engine-side-result")).toContainText("✓",{timeout:9000});
    }
  }
  expect(audioCalls).toEqual([["primary","gemini"],["backup","workersai"],["primary","groq"],["backup","workersai"]]);

  // Only an explicit admission can expand the approved list. Never save a job here.
  const testUrl = "models/providers/codex/models/test";
  const originalWrites = calls.length;
  await main.getByRole("button",{name:"Change"}).click();
  await find.click();
  await expect(main).toContainText("new in the model list");
  await model.click();
  await fresh.click();
  const admission = {requestedModel:"sample-new",model:"sample-new",timestamp:new Date().toISOString(),durationMs:150,status:"ok"};
  await json(testUrl,{...admission,status:"failed",message:"Sample declined"});
  await button("Test And Add").click();
  await expect(main).toContainText("Sample declined");
  await expect(button("Test & Save")).toHaveCount(0);
  const approved = {adopted:{codex:[{id:"gpt-6.2-sol"},{id:"sample-new"}],"claude-sub":[{id:"claude-sonnet"}]},tests:{codex:{"sample-new":admission}}};
  await json("models/adopted",approved);
  await page.route("**/v1/"+testUrl,route=>{
    expect(route.request().postDataJSON()).toEqual({model:"sample-new",join:true});
    return route.fulfill({json:admission});
  });
  await button("Test And Add").click();
  await expect(model).toHaveText("sample-new · Auto");
  await expect(button("Test & Save")).toBeVisible();
  await expect(button("Archive")).toBeVisible();
  const archiveUrl = "models/providers/codex/models/unadopt";
  const archived = {...approved,adopted:{...approved.adopted,codex:[{id:"gpt-6.2-sol"}]},archived:{codex:["sample-new"]}};
  await json("models/adopted",archived);
  await json(archiveUrl,archived);
  await button("Archive").click();
  await expect(model).toHaveText("gpt-6.2-sol · Auto");
  await model.click();
  await page.getByRole("option",{name:"sample-new · Auto · Archived"}).click();
  await expect(button("Test And Restore")).toBeVisible();
  await json("models/adopted",approved);
  await button("Test And Restore").click();
  await expect(model).toHaveText("sample-new · Auto");
  await main.getByRole("button",{name:"Cancel",exact:true}).click();
  await expect(main).toContainText("gpt-6.2-sol");
  expect(calls.slice(originalWrites)).toEqual([testUrl,testUrl,archiveUrl,testUrl].map(url=>"/v1/"+url));
  // Start with no connections. All provider writes stay in this fixture.
  const beforeSetup = calls.length;
  let fixture = providers.map((p) => ({ ...p, connected: false, healthy: false }));
  await page.route("**/v1/models/providers", (r) => r.fulfill({ json: { providers: fixture } }));
  const saves = [];
  await page.route("**/v1/models/providers/*", (r) => {
    const id = r.request().url().split("/").pop();
    saves.push([id, r.request().method(), r.request().postDataJSON()]);
    fixture = fixture.map((p) => p.id === id ? { ...p, connected: true, healthy: true } : p);
    return r.fulfill({ json: { providers: fixture } });
  });
  await page.setViewportSize({width: 1440, height: 960});
  await page.goto("/?view=settings&ai=models");
  await expect(models.locator(".ai-group")).toHaveCount(4);
  await expect(models.getByText("Not Connected")).toHaveCount(3);
  await codex.getByRole("button", {name:"Connect", exact:true}).click();
  await expect(button("Sign In With ChatGPT")).toBeVisible();
  await expect(codex.locator("input")).toHaveCount(0);
  await models.locator("#model-card-claude-sub").getByRole("button", { name:"Connect", exact:true }).click();
  await expect(button("Sign In With Claude")).toBeVisible();
  await expect(button("Sign In With ChatGPT")).toHaveCount(0);
  await button("Add API Provider").click();
  await page.getByRole("option", {name:/^Gemini/}).click();
  await gemini.getByPlaceholder("Gemini API Key").fill("discard");
  await gemini.getByRole("button", {name:"Cancel"}).click();
  await button("Add API Provider").click();
  await page.getByRole("option", {name:/^Gemini/}).click();
  await expect(gemini.getByPlaceholder("Gemini API Key")).toHaveValue("");
  await gemini.getByPlaceholder("Gemini API Key").fill("sample");
  await gemini.getByRole("button", {name:"Connect", exact:true}).click();
  await expect(gemini.getByText("Connected", {exact:true})).toBeVisible();
  await local.getByRole("button", {name:"Connect", exact:true}).click();
  await local.getByPlaceholder(/Base URL/).fill("http://127.0.0.1:11434/v1");
  await local.getByRole("button", {name:"Connect", exact:true}).click();
  await expect(local.getByText("Connected", {exact:true})).toBeVisible();
  await local.getByRole("button", {name:"Address"}).click();
  await local.getByPlaceholder(/Base URL/).fill("http://localhost:11434/v1");
  await local.getByRole("button", {name:"Save"}).click();
  await expect(local.getByRole("button", {name:"Address"})).toBeVisible();
  expect(saves).toEqual([
    ["gemini","POST",{apiKey:"sample"}],
    ["local","POST",{baseUrl:"http://127.0.0.1:11434/v1"}],
    ["local","POST",{baseUrl:"http://localhost:11434/v1"}],
  ]);
  await page.reload();
  await expect(models.getByText("Connected", {exact:true})).toHaveCount(2);
  expect(calls.slice(beforeSetup)).toEqual(saves.map(([id]) => "/v1/models/providers/" + id));
  await page.unroute("**/v1/models/providers/*");
  await page.unroute("**/v1/models/providers");
  await json("models/providers", {providers});

  await button("Advanced Tools").click();
  await button("Connection Diagnostics").click();
  await expect(page.locator("#ai-diagnostics")).toContainText("Text quick test");
  await page.locator("#ai-diagnostics").screenshot({path:info.outputPath("diagnostics.png"),scale:"css"});

  // Walk a Chinese personal approval with a synthetic identity and intercept
  // the exact callback before the browser can contact any other website.
  await page.evaluate(() => localStorage.setItem("vaenyx.lang", "zh"));
  await page.setViewportSize({ width: 390, height: 800 });
  await page.goto("/?view=settings&ai=models");
  await expect(models.locator(".ai-group")).toHaveText(["1 · 订阅", "2 · API", "3 · AI App Server", "4 · 本机模型"]);
  await page.goto("/?view=settings&ai=apps");
  await expect(button("生成并复制连接码")).toBeVisible();
  await expect(page.getByPlaceholder("https://app.example")).toHaveCount(0);
  await page.route("**/v1/app-profiles/pair", async route => {
    if (route.request().method() !== "POST") return route.continue();
    expect(route.request().postDataJSON()).toEqual({});
    expect(route.request().headers()["x-vaenyx-action"]).toBe("1");
    return route.fulfill({json:{code:"VX2.synthetic",expires:Date.now()+300000}});
  });
  await page.evaluate(()=>Object.defineProperty(navigator,"clipboard",{value:{writeText:async()=>{}}}));
  await button("生成并复制连接码").click();
  await expect(page.getByText("已复制，去 App 粘贴连接码。")).toBeVisible();
  await button("复制连接码").click();
  await expect(page.getByText("已复制连接码", {exact:true})).toBeVisible();
  await button("显示二维码").click();
  await expect(page.getByRole("img",{name:"连接码",exact:true})).toBeVisible();
  await expect(page.locator("body")).not.toContainText("VX2.synthetic");
  await button("隐藏二维码").click();
  await expect(page.locator(".version-badge")).toBeHidden();
  await button("分配").click();
  await expect(row("text")).toContainText("claude-sonnet · 高");
  await expect(row("text")).toContainText("gpt-6.2-sol · 低");
  await page
    .locator(".ai-settings")
    .screenshot({ path: info.outputPath("zh.png") });
  await secondary.getByRole("button",{name:"更改"}).click();
  await button("找新型号").click();
  await expect(secondary).toContainText("型号列表新增 2 个候选");
  await expect(backupModel).toHaveText("claude-opus · 自动");
  await backupModel.click();
  await expect(page.getByRole("option",{name:"claude-opus · 最大",exact:true})).toBeVisible();
  await page.getByRole("option",{name:"claude-sonnet-5-6 · 自动 · 候选"}).click();
  await expect(button("测试并加入")).toBeVisible();
  await secondary.getByRole("button",{name:"取消",exact:true}).click();
  const id = "r".repeat(43);
  const origin = "https://example.test";
  const target = origin + "/auth/vaenyx/personal-return";
  const sample = {
    status: "pending",
    client_origin: origin,
    return_uri: target,
    client_name: "Mail",
    account_scope: "a".repeat(35) + "12345678",
    personal: {
      engine: "openai-cli",
      model: "gpt-6.2-sol",
      confirmation: "demo",
    },
  };
  await json("app-profiles/connect/" + id, sample);
  let approval;
  await page.route("**/v1/app-profiles/connect/" + id + "/approve", (r) => {
    approval = r.request().postDataJSON();
    return r.fulfill({
      json: { return_uri: target, code: "f".repeat(43), state: "s".repeat(43) },
    });
  });
  let returned;
  await page.route(origin + "/**", (r) => {
    returned = [r.request().method(), r.request().url()];
    return r.fulfill({ contentType: "text/html", body: "<p>Returned</p>" });
  });
  await page.goto("/?connect=" + id);
  await expect(page.getByText("账号标识 · 12345678")).toBeVisible();
  await button("批准并返回 App").click();
  await expect(page.getByText("Returned")).toBeVisible();
  expect(approval).toEqual({
    profile_id: "new",
    confirmation: "demo",
    confirmed_origin: origin,
  });
  expect(returned).toEqual(["POST", target]);
  expect(errors).toEqual([]);
});
