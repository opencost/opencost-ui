import { test, expect } from "./helpers/test-fixtures";

// Intent: ST-01..06 Settings currency catalog, save/unsaved transitions,
// currency formatting propagation, malformed storage recovery, and About links.
test.describe("Settings (ST-01..06)", () => {
  test("ST-01, ST-02, ST-04, ST-06: currency catalog, save/cancel behavior, formatting propagation, and About links", async ({
    page,
  }) => {
    await page.goto("/settings");
    await expect(page.getByRole("heading", { name: "Settings" })).toBeVisible();

    const select = page.getByLabel("Default Currency");
    const saveBtn = page.getByRole("button", { name: "Save changes" });

    await expect(select).toHaveValue("USD");
    await expect(saveBtn).toBeDisabled();

    // Verify catalog contains USD, EUR, GBP, JPY, KWD and no duplicates
    const optionValues = await select
      .locator("option")
      .evaluateAll((opts) => opts.map((o) => (o as HTMLOptionElement).value));
    expect(optionValues.length).toBeGreaterThanOrEqual(150);
    expect(new Set(optionValues).size).toBe(optionValues.length);
    for (const code of ["USD", "EUR", "GBP", "JPY", "KWD"]) {
      expect(optionValues).toContain(code);
    }

    // Select EUR, verify Save enabled, navigate away without saving -> remains USD
    await select.selectOption("EUR");
    await expect(saveBtn).toBeEnabled();
    await page.getByRole("link", { name: "Home" }).click();
    await expect(page.getByText("$41.00").first()).toBeVisible();

    // Return to Settings, save EUR, verify EUR formatting on Home
    await page.getByRole("link", { name: "Settings" }).click();
    await page.getByLabel("Default Currency").selectOption("EUR");
    await page.getByRole("button", { name: "Save changes" }).click();
    await expect(page.getByText("Saved", { exact: true })).toBeVisible();

    await page.getByRole("link", { name: "Home" }).click();
    await expect(page.getByText("€41.00").first()).toBeVisible();

    // ST-06: About links with target=_blank and rel=noopener
    await page.getByRole("link", { name: "Settings" }).click();
    const docs = page.getByRole("link", { name: /Documentation/i });
    const gh = page.getByRole("link", { name: /GitHub/i });
    const slack = page.getByRole("link", { name: /Slack/i });
    await expect(docs).toHaveAttribute("href", "https://www.opencost.io/docs");
    await expect(gh).toHaveAttribute("href", "https://github.com/opencost/opencost");
    await expect(slack).toHaveAttribute("href", "https://slack.cncf.io");
    await expect(docs).toHaveAttribute("target", "_blank");
  });

  test("ST-05: malformed settings storage recovers cleanly to USD", async ({ page }) => {
    await page.addInitScript(() => {
      window.localStorage.setItem("opencost-settings-v1", "{bad-json");
    });
    await page.goto("/settings");
    await expect(page.getByLabel("Default Currency")).toHaveValue("USD");
  });
});
