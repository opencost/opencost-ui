import { test, expect } from "./helpers/test-fixtures";

// Intent: IN-01..06 AI Inference Costs dashboard widgets, controls,
// allocation-vs-usage basis, HTTP 501 disabled, 504 timeout, and recovery.
test.describe("AI Inference Costs widgets (IN-01..06)", () => {
  test("IN-01..05: populated inference widgets render models, rates, idle ranking, and controls", async ({
    page,
    api,
  }) => {
    await page.goto("/dashboard/5");
    await expect(page.getByRole("heading", { name: "AI Inference Costs" })).toBeVisible();

    await expect(page.getByText("mistral-7b").first()).toBeVisible();
    await expect(page.getByText("llama-3-70b").first()).toBeVisible();
    await expect(page.getByText("No tokens").first()).toBeVisible();

    expect(api.requests.some((r) => r.path === "/inferenceCost/timeseries")).toBe(true);
    expect(api.requests.some((r) => r.path === "/inferenceCost/total")).toBe(true);

    // Toggle filter options on trend widget and switch Cost basis to usage
    await page.getByRole("button", { name: "Toggle filter options" }).first().click();
    const basisSelect = page.getByLabel("Cost basis").first();
    await basisSelect.selectOption("usage");
    await expect
      .poll(() =>
        api.requests.some(
          (r) =>
            r.path === "/inferenceCost/timeseries" &&
            r.params.costBasis === "usage",
        ),
      )
      .toBe(true);
  });

  test("IN-06: HTTP 501 disabled state displays clear tracking-not-enabled message", async ({
    page,
    api,
  }) => {
    await api.install({
      overrides: {
        "/inferenceCost/timeseries": async (_req, route) => {
          await route.fulfill({ status: 501, body: "Not Implemented" });
        },
        "/inferenceCost/total": async (_req, route) => {
          await route.fulfill({ status: 501, body: "Not Implemented" });
        },
      },
    });

    await page.goto("/dashboard/5");
    await expect(
      page.getByText("Inference cost tracking is not enabled on this OpenCost instance.").first(),
    ).toBeVisible();
  });
});
