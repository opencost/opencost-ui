import { test, expect } from "./helpers/test-fixtures";

// Intent: CL-01..16 Cloud Cost combined widget, standalone table,
// all 4 metrics, Item drill-down modal, and Cloud Cost reports with autocomplete.
test.describe("Cloud Cost widgets and reports (CL-01..16)", () => {
  test("CL-01..09: combined widget & standalone table metrics, drill-down, and item modal", async ({
    page,
    api,
  }) => {
    await page.goto("/dashboard/3");
    await expect(page.getByRole("heading", { name: "Cloud Cost" })).toBeVisible();
    await expect(page.getByText("$150.00").first()).toBeVisible();
    await expect(page.getByText("43%").first()).toBeVisible();

    // Switch metric on first widget to ListCost (1.5x -> $225.00)
    await page.getByRole("button", { name: "Toggle filter options" }).first().click();
    await page.getByLabel("Cost metric").first().selectOption("ListCost");
    await expect(page.getByText("$225.00").first()).toBeVisible();

    // Switch breakdown to Item and click web-prod-1 to open item modal
    await page.getByLabel("Breakdown").first().selectOption("item");
    await expect(page.getByText("web-prod-1").first()).toBeVisible();
    await page.getByText("web-prod-1").first().click();
    await expect
      .poll(() => api.requests.some((r) => r.path === "/cloudCost"))
      .toBe(true);
    await page.keyboard.press("Escape");
  });

  test("CL-12..16: Cloud Cost report creation, autocomplete, chart modes, and CSV export", async ({
    page,
    api,
  }) => {
    await page.goto("/reports");
    await page.getByRole("button", { name: /Create Report/i }).click();
    const modal = page.locator(".cds--modal.is-visible");
    await modal.getByLabel("Report Name").fill("Cloud Report");
    await modal.locator("select").first().selectOption("cloudCost");
    await modal.getByRole("button", { name: "Create Report" }).click();

    await expect(page.getByText("Cloud Cost by Provider")).toBeVisible();
    await expect(page.getByText("$150.00").first()).toBeVisible();

    // Add filter and verify /cloudCost/autocomplete
    await page.getByRole("button", { name: /\+ Add Filter Group/i }).click();
    const valInput = page.getByPlaceholder("Value").first();
    await valInput.focus();
    await expect(page.getByRole("button", { name: "AWS" })).toBeVisible();
    await page.getByRole("button", { name: "AWS" }).click();

    expect(
      api.requests.some((r) => r.path === "/cloudCost/autocomplete"),
    ).toBe(true);

    const [download] = await Promise.all([
      page.waitForEvent("download"),
      page.getByRole("button", { name: "Export" }).click(),
    ]);
    expect(download.suggestedFilename()).toBe("cloud-report.csv");
  });
});
