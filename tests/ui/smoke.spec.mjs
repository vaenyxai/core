// First-run UI smoke: the whole happy path a brand-new user walks, in a real
// browser against the production build — owner setup, the install acceptance
// gate, the connect-a-model step, workspace, Library, Community. A guardrail so
// UI refactors cannot silently break the install experience.
import { expect, test } from "@playwright/test";

test("first run: owner setup → acceptance gate → model step → Library and Community", async ({
  page,
}) => {
  await page.goto("/");

  // Fresh data directory ⇒ owner setup comes first.
  await expect(
    page.getByRole("heading", { name: "Create your Vaenyx." }),
  ).toBeVisible({ timeout: 15_000 });
  await page.getByLabel("Owner name").fill("Smoke Owner");
  await page.locator('input[type="password"]').nth(0).fill("smoke-pass-123");
  await page.locator('input[type="password"]').nth(1).fill("smoke-pass-123");
  await page.getByRole("button", { name: "Create Vaenyx" }).click();

  // The install acceptance gate (copy pack Part A) MUST show once after sign-in
  // on a fresh instance, and Continue MUST stay disabled until the sharing card
  // is answered — both are legal requirements, so the test fails loudly if
  // either regresses. At copy 2.6 that card asks about interest, not consent:
  // its heading says sharing is not available yet, and neither option may start
  // selected or be dressed up as recommended.
  const cont = page.locator(".acceptance-continue");
  await expect(cont).toBeVisible({ timeout: 15_000 });
  await expect(cont).toBeDisabled();
  await expect(
    page.getByRole("heading", {
      name: "Community Sharing (Not Available Yet)",
    }),
  ).toBeVisible();
  const choices = page.locator(".acceptance-choices button");
  await expect(choices).toHaveText(["Interested", "Not interested"]);
  for (const button of await choices.all()) {
    await expect(button).toHaveAttribute("aria-pressed", "false");
  }
  await choices.first().click();
  await expect(cont).toBeEnabled();
  await cont.click();

  // Connect-a-model step (onboarding spec section 4, step 3). It MUST appear
  // on an install with no working backend, and it MUST be skippable — the
  // spec is explicit that it never hard-locks the app.
  await expect(
    page.getByRole("heading", { name: "Connect your first model" }),
  ).toBeVisible({ timeout: 15_000 });
  await expect(
    page.getByRole("button", { name: "Sign In With ChatGPT" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Skip for now" }).click();

  // Completion page (spec section 4, step 4): what to try, and the phone
  // option. It must never be a dead end.
  await expect(
    page.getByRole("heading", {
      name: /Put Vaenyx on your phone|You're set up/,
    }),
  ).toBeVisible({ timeout: 15_000 });
  await page.getByRole("button", { name: "Start Using Vaenyx" }).click();

  // Advanced Tools still reaches the library and the community browser.
  // No outbound catalogue request is needed to check the disclosure.
  await page.route("**/v1/library/catalogue", (r) =>
    r.fulfill({ json: { methods: [], routines: [] } }),
  );
  const settingsButton = page.locator(".sidebar-settings-button");
  await expect(settingsButton).toBeVisible({ timeout: 15_000 });
  await settingsButton.click();
  await page
    .locator(".admin-tabs")
    .getByRole("button", { name: "Advanced Tools", exact: true })
    .click();
  const library = page.locator(".library-area").first();
  await expect(library).toBeVisible();
  await expect(
    library.getByRole("button", { name: "Community", exact: true }),
  ).toBeVisible();
  await library
    .getByRole("button", { name: "+ Find in the community", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "Find in the community", exact: true }),
  ).toBeVisible();
  // And the community disclaimer, which must never again imply that a person
  // reviews "Verified" items (legal v2.4 corrected exactly that overclaim).
  await expect(
    page.getByText("automated checks passed", { exact: false }),
  ).toBeVisible();

  await page.getByRole("button", { name: "Close", exact: true }).last().click();

  // Home puts the composer first and keeps all four initial shortcuts
  // within reach. Verify actual geometry at phone and desktop sizes.
  await page
    .getByRole("button", { name: "Start a new Vaenyx conversation" })
    .click();
  const composer = page.locator(".simple-compose-panel").first();
  await expect(composer).toBeVisible({ timeout: 15_000 });

  for (const size of [
    { width: 390, height: 844 },
    { width: 1280, height: 800 },
  ]) {
    await page.setViewportSize(size);
    await page.waitForTimeout(150);
    const box = await composer.boundingBox();
    const grid = await page.locator(".family-home .family-grid").boundingBox();
    expect(box.y).toBeGreaterThanOrEqual(0);
    expect(box.y + box.height).toBeLessThanOrEqual(grid.y);
    expect(grid.y + grid.height).toBeLessThanOrEqual(size.height);
    expect(grid.x).toBeGreaterThanOrEqual(0);
    expect(grid.x + grid.width).toBeLessThanOrEqual(size.width);
  }
});
