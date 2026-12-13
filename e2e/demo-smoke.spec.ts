import { test, expect } from "@playwright/test";

// Intent: read-only public demo smoke test.
// Independent from PR gating; performs zero saved-item mutations or settings writes,
// and never asserts fixed spend or static entity names.
test.describe("Read-only public demo smoke", () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
      window.localStorage.setItem("opencost-tutorial-wizard-completed", "1");
    });
  });

  test("reaches Home, all five seeded dashboards, Reports, Settings, and 404 without mutating state", async ({
    page,
  }) => {
    await page.goto("/");
    await expect(page.getByRole("heading", { name: "Home" })).toBeVisible();

    for (const [id, heading] of [
      ["1", "Home"],
      ["2", "Allocations"],
      ["3", "Cloud Cost"],
      ["4", "Infra Assets"],
      ["5", "AI Inference Costs"],
    ]) {
      await page.goto(`/dashboard/${id}`);
      await expect(page.getByRole("heading", { name: heading })).toBeVisible();
    }

    await page.goto("/reports");
    await expect(page.getByRole("heading", { name: "Reports" })).toBeVisible();

    await page.goto("/settings");
    await expect(page.getByRole("heading", { name: "Settings" })).toBeVisible();

    await page.goto("/non-existent-demo-smoke-route");
    await expect(page.getByText("404")).toBeVisible();
  });
});
