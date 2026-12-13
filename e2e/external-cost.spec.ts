import { test, expect } from "./helpers/test-fixtures";
import { encodeSharePayload } from "../app/lib/share-encoding";

// Intent: CC-01..08 External Cost reports, paired /customCost endpoints,
// 404 disabled state + recovery, and imported external-services-chart compatibility widget.
test.describe("External Cost reports and compatibility (CC-01..08)", () => {
  test("CC-01..06: External Cost report paired endpoints, 404 failure, and recovery", async ({
    page,
    api,
  }) => {
    let return404 = true;
    await api.install({
      overrides: {
        "/customCost/total": async (req, route) => {
          if (return404) {
            await route.fulfill({ status: 404, body: "Not found" });
            return;
          }
          await route.fulfill({
            status: 200,
            json: {
              code: 200,
              data: {
                totalCost: 90,
                customCosts: [
                  { domain: "datadog", cost_type: req.params.costType, cost: 60 },
                  { domain: "snowflake", cost_type: req.params.costType, cost: 30 },
                ],
              },
            },
          });
        },
      },
    });

    await page.goto("/reports");
    await page.getByRole("button", { name: /Create Report/i }).click();
    const modal = page.locator(".cds--modal.is-visible");
    await modal.getByLabel("Report Name").fill("External Spend");
    await modal.locator("select").first().selectOption("externalCost");
    await modal.getByRole("button", { name: "Create Report" }).click();

    await expect(page.getByText(/Request failed with status code 404/i)).toBeVisible();

    // Recover when backend returns 200
    return404 = false;
    await page.getByRole("button", { name: "Run Report" }).click();
    await expect(page.getByText("External Cost by Domain")).toBeVisible();
    await expect(page.getByRole("cell", { name: "datadog" })).toBeVisible();
    await expect(page.getByText("$90.00").first()).toBeVisible();

    expect(api.requests.some((r) => r.path === "/customCost/timeseries")).toBe(true);
    expect(api.requests.some((r) => r.path === "/customCost/total")).toBe(true);
  });

  test("CC-07: imported external-services-chart compatibility widget renders Chart and Details tabs", async ({
    page,
    api,
  }) => {
    await api.install({
      overrides: {
        "/customCost/timeseries": async (_req, route) => {
          await route.fulfill({
            status: 200,
            json: {
              code: 200,
              data: [
                {
                  window: { start: "2026-12-10T00:00:00Z" },
                  externalCosts: { Datadog: { blendedCost: 120 } },
                },
              ],
            },
          });
        },
        "/customCost/total": async (_req, route) => {
          await route.fulfill({
            status: 200,
            json: {
              code: 200,
              data: [{ name: "Datadog", blendedCost: 120, domain: "monitoring" }],
            },
          });
        },
      },
    });

    const share = encodeSharePayload({
      name: "Compat External Board",
      description: "Imported external widget",
      tags: ["compat"],
      widgets: [
        { id: "ext-1", type: "external-services-chart", title: "External Services", gridSize: "4" },
      ],
    });

    await page.goto(`/dashboards?share=${share}`);
    await page.getByRole("button", { name: "Import Dashboard" }).click();
    await expect(page.getByRole("heading", { name: "Compat External Board" })).toBeVisible();
    await page.getByRole("tab", { name: "Details" }).click();
    await expect(page.getByText("Datadog")).toBeVisible();
  });
});
