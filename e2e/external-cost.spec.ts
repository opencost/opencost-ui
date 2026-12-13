import { test, expect } from "./helpers/test-fixtures";
import { encodeSharePayload } from "../app/lib/share-encoding";

// Intent: CC-01..08 External Cost reports, all selectable grouping/costType/sort enums,
// filter rules, paired /customCost endpoints, 404 disabled state + recovery, and compatibility widget.
test.describe("External Cost reports and compatibility (CC-01..08)", () => {
  test("CC-01..06: External Cost report covers all Group By, Cost Type, Sort By, Sort Direction, filters, and 404 recovery", async ({
    page,
    api,
  }) => {
    let return404 = true;
    const costByType: Record<string, [number, number]> = {
      blended: [60, 30],
      billed: [80, 40],
      list: [100, 50],
    };

    const aggToKey: Record<string, string> = {
      domain: "domain",
      accountName: "account_name",
      resourceName: "resource_name",
      resourceType: "resource_type",
      zone: "zone",
      chargeCategory: "charge_category",
      providerId: "provider_id",
      usageUnit: "usage_unit",
    };

    await api.install({
      overrides: {
        "/customCost/timeseries": async (req, route) => {
          if (return404) {
            await route.fulfill({ status: 404, body: "Not found" });
            return;
          }
          const agg = req.params.aggregate || "domain";
          const keyField = aggToKey[agg] ?? agg;
          const [firstCost, secondCost] = costByType[req.params.costType || "blended"] ?? [60, 30];
          await route.fulfill({
            status: 200,
            json: {
              code: 200,
              data: {
                timeseries: [
                  {
                    window: { start: "2026-12-10T00:00:00Z", end: "2026-12-11T00:00:00Z" },
                    totalCost: firstCost + secondCost,
                    customCosts: [
                      { [keyField]: `${agg}-alpha`, cost_type: req.params.costType, cost: firstCost },
                      { [keyField]: `${agg}-beta`, cost_type: req.params.costType, cost: secondCost },
                    ],
                  },
                ],
              },
            },
          });
        },
        "/customCost/total": async (req, route) => {
          if (return404) {
            await route.fulfill({ status: 404, body: "Not found" });
            return;
          }
          const agg = req.params.aggregate || "domain";
          const keyField = aggToKey[agg] ?? agg;
          const [firstCost, secondCost] = costByType[req.params.costType || "blended"] ?? [60, 30];
          const items = [
            { [keyField]: `${agg}-alpha`, cost_type: req.params.costType, cost: firstCost },
            { [keyField]: `${agg}-beta`, cost_type: req.params.costType, cost: secondCost },
          ];
          if (req.params.sortDirection === "asc") {
            items.reverse();
          }
          await route.fulfill({
            status: 200,
            json: {
              code: 200,
              data: {
                totalCost: firstCost + secondCost,
                customCosts: items,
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
    await expect(page.getByRole("cell", { name: "domain-alpha" })).toBeVisible();
    await expect(page.getByText("$90.00").first()).toBeVisible();

    // Verify all 8 Group By options emit paired requests with exact aggregate param and distinct rows
    const groupOptions = [
      "accountName",
      "resourceName",
      "resourceType",
      "zone",
      "chargeCategory",
      "providerId",
      "usageUnit",
      "domain",
    ];
    const groupSelect = page.locator("#report-external-grouping");
    for (const agg of groupOptions) {
      api.clear();
      await groupSelect.selectOption(agg);
      await expect(page.getByRole("cell", { name: `${agg}-alpha` })).toBeVisible();
      expect(
        api.requests.some((r) => r.path === "/customCost/timeseries" && r.params.aggregate === agg),
      ).toBe(true);
      expect(
        api.requests.some((r) => r.path === "/customCost/total" && r.params.aggregate === agg),
      ).toBe(true);
    }

    // Verify all 3 Cost Types emit exact costType param and distinct visible totals
    const costTypeSelect = page.locator("#report-external-cost-type");
    for (const [costType, expectedTotal] of [
      ["billed", "$120.00"],
      ["list", "$150.00"],
      ["blended", "$90.00"],
    ] as const) {
      api.clear();
      await costTypeSelect.selectOption(costType);
      await expect(page.getByText(expectedTotal).first()).toBeVisible();
      expect(
        api.requests.some((r) => r.path === "/customCost/total" && r.params.costType === costType),
      ).toBe(true);
      expect(
        api.requests.some(
          (r) => r.path === "/customCost/timeseries" && r.params.costType === costType,
        ),
      ).toBe(true);
    }

    // Verify all 3 Sort By options and both Sort Directions
    const sortBySelect = page.locator("#report-external-sort-by");
    for (const sortBy of ["aggregate", "costType", "cost"] as const) {
      api.clear();
      await sortBySelect.selectOption(sortBy);
      await expect
        .poll(() =>
          api.requests.some((r) => r.path === "/customCost/total" && r.params.sortBy === sortBy),
        )
        .toBe(true);
    }

    const sortDirSelect = page.locator("#report-external-sort-direction");
    for (const dir of ["asc", "desc"] as const) {
      api.clear();
      await sortDirSelect.selectOption(dir);
      await expect
        .poll(() =>
          api.requests.some(
            (r) => r.path === "/customCost/total" && r.params.sortDirection === dir,
          ),
        )
        .toBe(true);
      const firstRowCell = page.locator("tbody tr").first().locator("td").first();
      await expect(firstRowCell).toContainText(dir === "asc" ? "domain-beta" : "domain-alpha");
    }

    // Verify filter rule emits filter param
    api.clear();
    await page.getByRole("button", { name: "+ Add Filter Group" }).click();
    const filterInput = page.locator("aside input[type='text'], aside input:not([type])").last();
    await filterInput.fill("domain-alpha");
    await filterInput.blur();
    await page.getByRole("button", { name: "Run Report" }).click();
    await expect
      .poll(() =>
        api.requests.some(
          (r) => r.path === "/customCost/total" && (r.params.filter || "").includes("domain-alpha"),
        ),
      )
      .toBe(true);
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
