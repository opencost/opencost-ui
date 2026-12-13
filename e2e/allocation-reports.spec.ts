import { test, expect } from "./helpers/test-fixtures";
import { parseCsv } from "./helpers/csv";

// Intent: AL-01..10 Allocation reports: $24/$22/$23/$21 worked arithmetic,
// multi-measure, multi-grouping, filter autocomplete & escaping, chart modes, error recovery, and CSV.
test.describe("Allocation reports (AL-01..10)", () => {
  test("AL-01, AL-03, AL-05, AL-10: $24/$22/$23/$21 CPU+RAM reconciliation and CSV export", async ({
    page,
    api,
  }) => {
    await page.goto("/report/report-1");
    await expect(page.getByText("Total Cost by Namespace")).toBeVisible();
    // Total Cost alone = $30.00
    await expect(page.getByText("$30.00").first()).toBeVisible();

    // Switch Measure 1 to CPU Cost and add RAM Cost -> $24.00
    const measure1 = page.locator("select").filter({ hasText: "Total Cost" }).first();
    await measure1.selectOption("cpuCost");
    await page.getByRole("button", { name: /\+ Add Measure/i }).click();
    const measure2 = page.locator("select").filter({ hasText: "Total Cost" }).nth(1);
    await measure2.selectOption("ramCost");

    await expect(page.getByText("CPU Cost, RAM Cost by Namespace")).toBeVisible();
    await expect(page.getByText("$24.00").first()).toBeVisible();

    // Idle off -> $22.00
    await page.getByLabel("Include idle costs").uncheck();
    await expect(page.getByText("$22.00").first()).toBeVisible();

    // Both off -> $21.00
    await page.getByLabel("Include unallocated costs").uncheck();
    await expect(page.getByText("$21.00").first()).toBeVisible();

    // Idle on, unallocated off -> $23.00
    await page.getByLabel("Include idle costs").check();
    await expect(page.getByText("$23.00").first()).toBeVisible();

    // Export CSV and verify raw numeric amounts
    const [download] = await Promise.all([
      page.waitForEvent("download"),
      page.getByRole("button", { name: "Export" }).click(),
    ]);
    const stream = await download.createReadStream();
    const chunks: Buffer[] = [];
    for await (const c of stream!) chunks.push(Buffer.from(c));
    const parsed = parseCsv(Buffer.concat(chunks).toString("utf-8"));
    expect(parsed[0]).toEqual(["Namespace", "CPU Cost, RAM Cost"]);
    expect(parsed.slice(1)).toEqual([
      ["team-a", "18"],
      ["team-b", "3"],
      ["__idle__", "2"],
    ]);

    expect(
      api.requests.some(
        (r) => r.path === "/allocation/compute" && r.params.metrics === "cpuCost,ramCost",
      ),
    ).toBe(true);
  });

  test("AL-02, AL-06, AL-07, AL-09: granularity, filter autocomplete, error state, and recovery", async ({
    page,
    api,
  }) => {
    let failNext = true;
    await api.install({
      overrides: {
        "/allocation/compute": async (req, route) => {
          if (failNext && req.params.accumulate === "week") {
            failNext = false;
            await route.fulfill({ status: 500, json: { error: "Backend unavailable" } });
            return;
          }
          await route.fulfill({
            status: 200,
            json: {
              code: 200,
              data: [
                {
                  "cluster-east/apps": {
                    name: "cluster-east/apps",
                    window: { start: "2026-12-10T00:00:00Z" },
                    totalCost: 19,
                  },
                },
              ],
            },
          });
        },
      },
    });

    await page.goto("/report/report-1");
    await expect(page.getByRole("cell", { name: "cluster-east/apps" })).toBeVisible();

    // Add Filter Group and pick suggestion from /allocation/autocomplete
    await page.getByRole("button", { name: /\+ Add Filter Group/i }).click();
    const filterInput = page.getByPlaceholder("Value").first();
    await filterInput.focus();
    await expect(page.getByRole("button", { name: "apps" })).toBeVisible();
    await page.getByRole("button", { name: "apps" }).click();

    expect(
      api.requests.some(
        (r) =>
          r.path === "/allocation/autocomplete" &&
          r.params.field === "cluster" &&
          r.params.limit === "25",
      ),
    ).toBe(true);

    // Trigger 500 error on week granularity, then recover via Run Report
    const granSelect = page.locator("select").filter({ hasText: "Whole window" }).first();
    await granSelect.selectOption("week");
    await expect(page.getByText(/Request failed with status code 500/i)).toBeVisible();

    await page.getByRole("button", { name: "Run Report" }).click();
    await expect(page.getByRole("cell", { name: "cluster-east/apps" })).toBeVisible();
  });
});
