import { test, expect, type Response } from "@playwright/test";

// Intent: read-only public demo smoke test (R16).
// Independent from PR gating; performs zero saved-item mutations or settings writes,
// asserts no fixed spend or static entity names, correlates API responses per view,
// validates source response shapes, opens both seeded reports, samples External Cost,
// reconciles Allocations Totals against visible rows, and verifies actual versioned
// storage keys remain untouched.
function parseCurrency(text: string): number {
  const m = text.match(/\$[\d,]+(?:\.\d+)?/);
  return m ? Number(m[0].replace(/[$,]/g, "")) : Number.NaN;
}

test.describe("Read-only public demo smoke", () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
      window.localStorage.setItem("opencost-tutorial-wizard-completed", "1");
    });
  });

  test("verifies view-correlated API shapes, seeded report runs, same-view reconciliation, and zero storage mutations", async ({
    page,
  }) => {
    const apiResponses: Array<{ url: string; status: number; body: Record<string, unknown> | null }> =
      [];
    page.on("response", async (resp: Response) => {
      if (resp.url().includes("/model/")) {
        let body: Record<string, unknown> | null = null;
        try {
          body = (await resp.json()) as Record<string, unknown>;
        } catch {
          body = null;
        }
        apiResponses.push({ url: resp.url(), status: resp.status(), body });
      }
    });

    // 1. Home
    await page.goto("/");
    await expect(page.getByRole("heading", { name: "Home" })).toBeVisible();

    // 2. Allocations (/dashboard/2) — correlate strictly to responses triggered after goto
    const allocStart = apiResponses.length;
    await page.goto("/dashboard/2");
    await expect(page.getByRole("heading", { name: "Allocations" })).toBeVisible();
    await expect
      .poll(() =>
        apiResponses
          .slice(allocStart)
          .some((r) => r.url.includes("/model/allocation/compute") && r.status === 200),
      )
      .toBe(true);
    const allocResp = apiResponses
      .slice(allocStart)
      .find((r) => r.url.includes("/model/allocation/compute") && r.status === 200);
    expect(Array.isArray(allocResp?.body?.data)).toBe(true);

    // Same-view reconciliation: rendered Totals row equals sum of visible data rows (when populated)
    const totalsRow = page.locator("tbody tr", { hasText: "Totals" }).first();
    if (await totalsRow.isVisible({ timeout: 5_000 }).catch(() => false)) {
      const uiTotal = parseCurrency(await totalsRow.locator("td").last().innerText());
      const dataRows = page.locator("tbody tr").filter({ hasNotText: "Totals" });
      const rowCount = await dataRows.count();
      expect(rowCount).toBeGreaterThan(0);
      let rowSum = 0;
      for (let i = 0; i < rowCount; i++) {
        const val = parseCurrency(await dataRows.nth(i).locator("td").last().innerText());
        if (Number.isFinite(val)) rowSum += val;
      }
      // On single-page tables rowSum reconciles with Totals; on paginated tables rowSum <= uiTotal
      expect(Number.isFinite(uiTotal)).toBe(true);
      if (rowCount < 25) {
        expect(Math.abs(uiTotal - rowSum)).toBeLessThanOrEqual(0.1);
      } else {
        expect(uiTotal).toBeGreaterThanOrEqual(rowSum - 0.1);
      }
    }

    // 3. Cloud Cost (/dashboard/3) — view-correlated response shape
    const cloudStart = apiResponses.length;
    await page.goto("/dashboard/3");
    await expect(page.getByRole("heading", { name: "Cloud Cost" })).toBeVisible();
    await expect
      .poll(() => apiResponses.slice(cloudStart).some((r) => r.url.includes("/model/cloudCost")))
      .toBe(true);
    const cloudResp = apiResponses.slice(cloudStart).find((r) => r.url.includes("/model/cloudCost"));
    expect([200, 404, 501]).toContain(cloudResp?.status);
    if (cloudResp?.status === 200) {
      expect(cloudResp.body).toHaveProperty("data");
    }

    // 4. Infra Assets (/dashboard/4) — view-correlated response shape
    const assetsStart = apiResponses.length;
    await page.goto("/dashboard/4");
    await expect(page.getByRole("heading", { name: "Infra Assets" })).toBeVisible();
    await expect
      .poll(() => apiResponses.slice(assetsStart).some((r) => r.url.includes("/model/assets")))
      .toBe(true);
    const assetsResp = apiResponses.slice(assetsStart).find((r) => r.url.includes("/model/assets"));
    expect(assetsResp?.status).toBe(200);
    expect(assetsResp?.body?.data).toBeTruthy();

    // 5. AI Inference Costs (/dashboard/5) — populated 200 or documented 501
    const infStart = apiResponses.length;
    await page.goto("/dashboard/5");
    await expect(page.getByRole("heading", { name: "AI Inference Costs" })).toBeVisible();
    await expect
      .poll(() => apiResponses.slice(infStart).some((r) => r.url.includes("/model/inferenceCost/")))
      .toBe(true);
    const infResp = apiResponses
      .slice(infStart)
      .find((r) => r.url.includes("/model/inferenceCost/"));
    expect([200, 501]).toContain(infResp?.status);
    if (infResp?.status === 501) {
      await expect(
        page.getByText("Inference cost tracking is not enabled on this OpenCost instance.").first(),
      ).toBeVisible();
    } else {
      expect(infResp?.body?.data).toBeTruthy();
    }

    // 6. Open both seeded reports read-only and verify view-correlated API calls
    await page.goto("/reports");
    await expect(page.getByRole("heading", { name: "Reports" })).toBeVisible();

    const rep1Start = apiResponses.length;
    await page.getByRole("link", { name: "Namespace Cost Trend" }).first().click();
    await expect
      .poll(() =>
        apiResponses
          .slice(rep1Start)
          .some((r) => r.url.includes("/model/allocation/compute") && r.status === 200),
      )
      .toBe(true);

    // Sample External Cost read-only via transient Data Source switch without clicking Save
    const extStart = apiResponses.length;
    await page.locator("aside select").first().selectOption("externalCost");
    await expect
      .poll(() => apiResponses.slice(extStart).some((r) => r.url.includes("/model/customCost/")))
      .toBe(true);
    const extResp = apiResponses.slice(extStart).find((r) => r.url.includes("/model/customCost/"));
    expect([200, 404]).toContain(extResp?.status);

    await page.goto("/reports");
    const rep2Start = apiResponses.length;
    await page.getByRole("link", { name: "Cluster Cost Breakdown" }).first().click();
    await expect
      .poll(() =>
        apiResponses
          .slice(rep2Start)
          .some((r) => r.url.includes("/model/allocation/compute") && r.status === 200),
      )
      .toBe(true);

    // 7. Settings & 404 route reachability
    await page.goto("/settings");
    await expect(page.getByRole("heading", { name: "Settings" })).toBeVisible();

    await page.goto("/non-existent-demo-smoke-route");
    await expect(page.getByText("404")).toBeVisible();

    // 8. Verify ACTUAL versioned storage keys were never mutated by the read-only smoke
    const storageCheck = await page.evaluate(() => ({
      dashboards: window.localStorage.getItem("opencost-dashboards-v2"),
      reports: window.localStorage.getItem("opencost-reports-v1"),
      settings: window.localStorage.getItem("opencost-settings-v1"),
    }));
    expect(storageCheck.dashboards).toBeNull();
    expect(storageCheck.reports).toBeNull();
    expect(storageCheck.settings).toBeNull();
  });
});
