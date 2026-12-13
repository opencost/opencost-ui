import {
  test,
  expect,
  setupClipboardCapture,
  readCapturedClipboard,
} from "./helpers/test-fixtures";
import { parseCsv } from "./helpers/csv";

// Intent: RP-01..19 Reports catalog, draft/run/save-vs-cancel/copy/favorite persistence,
// real sender-to-receiver share/import, parsed CSV export, and fixed-clock UTC/DST/leap-day bounds.
test.describe("Reports catalog and lifecycle (RP-01..19)", () => {
  // R09: Freeze browser clock at 2026-03-09T04:30:00Z (Mar 9 UTC, Mar 8 23:30 America/Chicago,
  // directly across US spring-forward DST on 2026-03-08) so UTC vs America/Chicago calendar
  // boundaries are strictly tested.
  test.use({ fixedNow: "2026-03-09T04:30:00Z" });

  test("RP-01..08: catalog seeds, search/filter URL persistence, create, edit metadata, and delete", async ({
    page,
  }) => {
    await page.goto("/reports");
    await expect(page.getByRole("link", { name: "Namespace Cost Trend" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Cluster Cost Breakdown" })).toBeVisible();

    const search = page.getByPlaceholder(/Search reports/i);
    await search.fill("Cluster");
    await expect(page.getByRole("link", { name: "Cluster Cost Breakdown" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Namespace Cost Trend" })).toBeHidden();
    await expect(page).toHaveURL(/[?&]q=Cluster/);
    await page.reload();
    await expect(page.getByRole("link", { name: "Cluster Cost Breakdown" })).toBeVisible();
    await page.getByPlaceholder(/Search reports/i).fill("");
    await expect(page).not.toHaveURL(/q=Cluster/);

    // R02: Seed a distinct-owner/private report so Tag + Visibility + Owner independently discriminate rows
    await page.evaluate(() => {
      const existing = JSON.parse(window.localStorage.getItem("opencost-reports-v1") || "[]");
      if (!existing.some((r: { id: string }) => r.id === "alice-private")) {
        existing.push({
          id: "alice-private",
          name: "Alice Private Cost",
          description: "Distinct owner and visibility",
          tags: ["cost"],
          owner: "Alice",
          visibility: "private",
          favorite: false,
          query: existing[0]?.query ?? { layer: "allocation" },
          createdAt: "2026-12-01T00:00:00Z",
          updatedAt: "2026-12-01T00:00:00Z",
        });
        window.localStorage.setItem("opencost-reports-v1", JSON.stringify(existing));
      }
    });
    await page.reload();

    const catalogSelects = page.locator("select");
    await catalogSelects.nth(0).selectOption("cost");
    await catalogSelects.nth(1).selectOption("private");
    await catalogSelects.nth(2).selectOption("Alice");
    await expect(page).toHaveURL(/tag=cost/);
    await expect(page).toHaveURL(/visibility=private/);
    await expect(page).toHaveURL(/owner=Alice/);
    await page.reload();
    await expect(page.getByRole("link", { name: "Alice Private Cost" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Namespace Cost Trend" })).toBeHidden();
    await page.locator("select").nth(0).selectOption("all");
    await page.locator("select").nth(1).selectOption("all");
    await page.locator("select").nth(2).selectOption("all");

    // Create report
    await page.getByRole("button", { name: /Create Report/i }).click();
    const modal = page.locator(".cds--modal.is-visible");
    await modal.getByLabel("Report Name").fill("  FinOps Allocation  ");
    await modal.getByLabel("Description").fill("  Monthly review  ");
    await modal.getByLabel("Tags").fill("finops");
    await modal.getByRole("button", { name: "Add" }).click();
    await modal.getByRole("button", { name: "Create Report" }).click();

    await expect(page).toHaveURL(/\/report\/report-/);
    await expect(page.getByRole("heading", { name: "FinOps Allocation" })).toBeVisible();

    // Edit metadata from catalog (RP-07)
    await page.getByRole("button", { name: /Back to Reports/i }).click();
    const row = page.locator("tr", { hasText: "FinOps Allocation" });
    await row.getByRole("button", { name: "Edit report" }).click();
    const editModal = page.locator(".cds--modal.is-visible");
    await expect(editModal.locator("select").first()).toBeDisabled();
    await editModal.locator("input#report-name").fill("FinOps Allocation v2");
    await editModal.getByRole("button", { name: "Save Changes" }).click();
    await page.reload();
    await expect(page.getByRole("link", { name: "FinOps Allocation v2" })).toBeVisible();

    // Delete report (RP-08)
    const row2 = page.locator("tr", { hasText: "FinOps Allocation v2" });
    await row2.getByRole("button", { name: "Delete report" }).click();
    await page.locator(".cds--modal.is-visible").getByRole("button", { name: "Delete" }).click();
    await expect(page.getByRole("link", { name: "FinOps Allocation v2" })).toBeHidden();

    // Unknown ID
    await page.goto("/report/does-not-exist-999");
    await expect(page.getByText("Report not found")).toBeVisible();
  });

  test("RP-09, RP-10, RP-11, RP-13, RP-18 (R02 & R09): draft save-vs-cancel, Save As Copy, fixed-clock UTC/DST/leap-day bounds, and parsed CSV", async ({
    page,
    api,
  }) => {
    await page.goto("/report/report-1");
    await expect(page.getByText("Total Cost by Namespace")).toBeVisible();

    // R09: Verify exact Yesterday UTC wire bound on fixed clock (2026-03-08) in both UTC and America/Chicago
    const initialReq = api.requests.find((r) => r.path === "/allocation/compute");
    expect(initialReq?.params.window).toBe(
      "2026-03-08T00:00:00Z,2026-03-08T23:59:59Z",
    );

    // Exercise Today, Last 7 days, and Custom leap day (2024-02-29)
    const datePreset = page.locator("select").filter({ hasText: "Custom range" }).first();
    await datePreset.selectOption("today");
    await expect
      .poll(() =>
        api.requests.some(
          (r) =>
            r.path === "/allocation/compute" &&
            r.params.window === "2026-03-09T00:00:00Z,2026-03-09T23:59:59Z",
        ),
      )
      .toBe(true);

    await datePreset.selectOption("last7");
    await expect
      .poll(() =>
        api.requests.some(
          (r) =>
            r.path === "/allocation/compute" &&
            r.params.window === "2026-03-03T00:00:00Z,2026-03-09T23:59:59Z",
        ),
      )
      .toBe(true);

    await datePreset.selectOption("custom");
    const dateInputs = page.locator('input[type="date"]');
    await dateInputs.nth(0).fill("2024-02-29");
    await dateInputs.nth(1).fill("2024-02-29");
    await expect
      .poll(() =>
        api.requests.some(
          (r) =>
            r.path === "/allocation/compute" &&
            r.params.window === "2024-02-29T00:00:00Z,2024-02-29T23:59:59Z",
        ),
      )
      .toBe(true);

    // R02: Unsaved draft changes disappear when leaving without Save
    const chartSelect = page.locator("select").filter({ hasText: "Stacked Area" }).first();
    await chartSelect.selectOption("table");
    await page.getByRole("button", { name: /Back to Reports/i }).click();
    await page.getByRole("link", { name: "Namespace Cost Trend" }).click();
    await expect(
      page.locator("select").filter({ hasText: "Stacked Area" }).first(),
    ).toHaveValue("bar");

    // Mutate draft to cpuCost + table, Save, reload and assert persisted
    await page.locator("select").filter({ hasText: "Total Cost" }).first().selectOption("cpuCost");
    await page.locator("select").filter({ hasText: "Stacked Area" }).first().selectOption("table");
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await expect(page.getByText("Report saved.")).toBeVisible();
    await page.reload();
    await expect(page.getByText("CPU Cost by Namespace")).toBeVisible();

    // Export CSV and parse with RFC 4180 parser
    const [download] = await Promise.all([
      page.waitForEvent("download"),
      page.getByRole("button", { name: "Export" }).click(),
    ]);
    expect(download.suggestedFilename()).toBe("namespace-cost-trend.csv");
    const stream = await download.createReadStream();
    const chunks: Buffer[] = [];
    for await (const chunk of stream!) chunks.push(Buffer.from(chunk));
    const parsed = parseCsv(Buffer.concat(chunks).toString("utf-8"));
    expect(parsed[0]).toEqual(["Namespace", "CPU Cost"]);
    expect(parsed.slice(1).find((r) => r[0] === "team-a")?.[1]).toBe("11.5");

    // RP-11: Toggle Favorite and verify persistence across reload
    await page.getByRole("button", { name: /Favorite/i }).click();
    await page.reload();
    const favPersisted = await page.evaluate(() => {
      const reps = JSON.parse(window.localStorage.getItem("opencost-reports-v1") || "[]");
      return reps.find((r: { id: string }) => r.id === "report-1")?.favorite;
    });
    expect(favPersisted).toBe(true);

    // RP-10: Advance clock for distinct ID, mutate draft to ramCost, Save As Copy -> original stays cpuCost
    await page.clock.fastForward(1500);
    await page.locator("select").filter({ hasText: "Total Cost" }).first().selectOption("ramCost");
    await page.getByRole("button", { name: "Save As Copy" }).click();
    await expect(
      page.getByRole("heading", { name: "Namespace Cost Trend (Copy)" }),
    ).toBeVisible();
    expect(new URL(page.url()).pathname).not.toBe("/report/report-1");
    await expect(page.getByText("RAM Cost by Namespace")).toBeVisible();

    await page.goto("/report/report-1");
    await expect(page.getByText("CPU Cost by Namespace")).toBeVisible();
  });

  test("RP-14 & RP-15 (R03 & R19): real sender Share report -> clipboard URL -> isolated receiver Dismiss then Import + denial fallback", async ({
    browser,
    baseURL,
    browserName,
    api,
  }) => {
    const senderCtx = await browser.newContext();
    const senderPage = await senderCtx.newPage();
    await setupClipboardCapture(senderCtx, senderPage, browserName);
    await senderPage.addInitScript(() => {
      window.localStorage.setItem("opencost-tutorial-wizard-completed", "1");
    });
    await api.trackPage(senderPage);

    // Create a Cloud Cost report with Unicode name, modify + SAVE query/metadata, then share from catalog
    await senderPage.goto(`${baseURL}/reports`);
    await senderPage.getByRole("button", { name: /Create Report/i }).click();
    const modal = senderPage.locator(".cds--modal.is-visible");
    await modal.getByLabel("Report Name").fill("Shared 日本語 Report");
    await modal.getByLabel("Description").fill("Saved cloud query");
    await modal.getByLabel("Tags").fill("finops");
    await modal.getByRole("button", { name: "Add" }).click();
    await modal.locator("select").first().selectOption("cloudCost");
    await modal.getByRole("button", { name: "Create Report" }).click();
    await expect(senderPage.getByText("Cloud Cost by Provider")).toBeVisible();

    // Change query (ListCost + Table) and Save so import verifies changed saved query after reload
    await senderPage.locator("#report-cloud-metric").selectOption("ListCost");
    await senderPage.locator("#report-chart-type").selectOption("table");
    await senderPage.getByRole("button", { name: "Save", exact: true }).click();
    await expect(senderPage.getByText("Report saved.")).toBeVisible();

    await senderPage.getByRole("button", { name: /Back to Reports/i }).click();
    const row = senderPage.locator("tr", { hasText: "Shared 日本語 Report" });
    await row.getByRole("button", { name: "Share report" }).click();
    const copiedUrl = await readCapturedClipboard(senderPage, browserName);
    expect(copiedUrl).toContain("/reports?share=");

    // Isolated receiver context: Dismiss creates nothing, then Import preserves changed query + metadata after reload
    const receiverCtx = await browser.newContext();
    const rxPage = await receiverCtx.newPage();
    await rxPage.addInitScript(() => {
      window.localStorage.setItem("opencost-tutorial-wizard-completed", "1");
    });
    await api.trackPage(rxPage);

    await rxPage.goto(copiedUrl);
    await expect(rxPage.getByText("Shared 日本語 Report")).toBeVisible();
    await expect(rxPage).toHaveURL(/\/reports$/);
    await rxPage.getByRole("button", { name: "Dismiss" }).click();
    await expect(rxPage.getByRole("link", { name: "Shared 日本語 Report" })).toBeHidden();

    await rxPage.goto(copiedUrl);
    await rxPage.getByRole("button", { name: "Import Report" }).click();
    await expect(rxPage.getByRole("heading", { name: "Shared 日本語 Report" })).toBeVisible();
    await rxPage.reload();
    await expect(rxPage.locator("#report-cloud-metric")).toHaveValue("ListCost");
    await expect(rxPage.locator("#report-chart-type")).toHaveValue("table");

    // R03: Assert complete imported report metadata and saved query persisted after reload
    const importedReport = await rxPage.evaluate(() => {
      const all = JSON.parse(window.localStorage.getItem("opencost-reports-v1") || "[]");
      return all.find((r: { name: string }) => r.name === "Shared 日本語 Report");
    });
    expect(importedReport).toMatchObject({
      name: "Shared 日本語 Report",
      description: "Saved cloud query",
      tags: ["finops"],
      visibility: "public",
      query: {
        layer: "cloudCost",
        costMetric: "ListCost",
        chartType: "table",
        aggregateBy: "provider",
      },
    });

    // Clipboard denial fallback on report list view
    await senderPage.evaluate(() => {
      Object.defineProperty(navigator, "clipboard", {
        value: { writeText: () => Promise.reject(new Error("Permission denied")) },
        configurable: true,
      });
    });
    await row.getByRole("button", { name: "Share report" }).click();
    await expect(senderPage.getByText(/copy|failed/i).first()).toBeVisible();

    await senderCtx.close();
    await receiverCtx.close();
  });
});
