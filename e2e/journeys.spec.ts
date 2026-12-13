import { test, expect } from "./helpers/test-fixtures";

// Intent: E2E-01..05 Cross-page user acceptance journeys.
test.describe("Cross-page acceptance journeys (E2E-01..05)", () => {
  test("E2E-01 & E2E-05: navigate Home -> Allocations -> Cloud -> Infra Assets -> Inference -> Reports", async ({
    page,
  }) => {
    await page.goto("/");
    await expect(page.getByText("$41.00").first()).toBeVisible();

    // Open palette via / and navigate to Allocations
    await page.keyboard.press("/");
    const search = page.getByPlaceholder(/Search dashboards, reports, pages/i);
    await search.fill("Allocations");
    await page.getByText("Allocations").first().click();
    await expect(page).toHaveURL(/\/dashboard\/2$/);
    await expect(page.getByText("$41.00").first()).toBeVisible();

    // Navigate across Cloud, Infra Assets, Inference
    await page.goto("/dashboard/3");
    await expect(page.getByText("$150.00").first()).toBeVisible();

    await page.goto("/dashboard/4");
    await expect(page.getByText("prod-node-alpha").first()).toBeVisible();

    await page.goto("/dashboard/5");
    await expect(page.getByText("llama-3-70b").first()).toBeVisible();

    // Return Home via sidebar
    await page.getByRole("link", { name: "Home" }).click();
    await expect(page).toHaveURL(/\/$/);
  });
});
