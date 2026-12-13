import { test, expect, type Request, type Response } from "@playwright/test";

// Intent: read-only public demo smoke test (R16).
// Independent from PR gating; performs zero saved-item mutations or settings writes,
// asserts no fixed spend or static entity names, correlates every API request directly
// to the active view via request-start tagging, awaits terminal UI states, validates
// per-source response shapes, runs both seeded reports + transient External Cost probe,
// reconciles Allocations Totals against visible rows, and verifies actual versioned
// storage keys remain untouched.
function parseCurrency(text: string): number {
  const m = text.match(/\$[\d,]+(?:\.\d+)?/);
  return m ? Number(m[0].replace(/[$,]/g, "")) : Number.NaN;
}

interface TaggedApiResponse {
  view: string;
  url: string;
  status: number;
  body: Record<string, unknown> | null;
}

test.describe("Read-only public demo smoke", () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
      window.localStorage.setItem("opencost-tutorial-wizard-completed", "1");
    });
  });

  test("verifies request-correlated source shapes, seeded reports, same-view reconciliation, and zero storage mutations", async ({
    page,
  }) => {
    let currentView = "init";
    const requestViewMap = new WeakMap<Request, string>();
    const responses: TaggedApiResponse[] = [];

    page.on("request", (req: Request) => {
      if (req.url().includes("/model/")) {
        requestViewMap.set(req, currentView);
      }
    });
    page.on("response", async (resp: Response) => {
      if (resp.url().includes("/model/")) {
        const view = requestViewMap.get(resp.request()) ?? "unknown";
        let body: Record<string, unknown> | null = null;
        try {
          body = (await resp.json()) as Record<string, unknown>;
        } catch {
          body = null;
        }
        responses.push({ view, url: resp.url(), status: resp.status(), body });
      }
    });

    const forView = (view: string, pathPart: string) =>
      responses.filter((r) => r.view === view && r.url.includes(pathPart));

    // 1. Home
    currentView = "home";
    await page.goto("/");
    await expect(page.getByRole("heading", { name: "Home" })).toBeVisible();

    // 2. Allocations (/dashboard/2) — request-correlated shape + terminal UI reconciliation
    currentView = "allocations";
    await page.goto("/dashboard/2");
    await expect(page.getByRole("heading", { name: "Allocations" })).toBeVisible();
    await expect
      .poll(() => forView("allocations", "/model/allocation/compute").some((r) => r.status === 200))
      .toBe(true);
    const allocResp = forView("allocations", "/model/allocation/compute").find(
      (r) => r.status === 200,
    );
    expect(Array.isArray(allocResp?.body?.data)).toBe(true);

    // Wait for terminal table state (Totals row or explicit empty state)
    const totalsRow = page.locator("tbody tr", { hasText: "Totals" }).first();
    const emptyAlloc = page.getByText("No allocation data available.");
    await expect(totalsRow.or(emptyAlloc)).toBeVisible({ timeout: 15_000 });

    if (await totalsRow.isVisible()) {
      const uiTotal = parseCurrency(await totalsRow.locator("td").last().innerText());
      const dataRows = page.locator("tbody tr").filter({ hasNotText: "Totals" });
      const rowCount = await dataRows.count();
      expect(rowCount).toBeGreaterThan(0);
      let rowSum = 0;
      for (let i = 0; i < rowCount; i++) {
        const val = parseCurrency(await dataRows.nth(i).locator("td").last().innerText());
        if (Number.isFinite(val)) rowSum += val;
      }
      expect(Number.isFinite(uiTotal)).toBe(true);
      // Compare against API-computed total from the same view's allocation response
      const sets = (allocResp?.body?.data ?? []) as Array<Record<string, { totalCost?: number }>>;
      const apiTotal = sets.reduce(
        (acc, s) =>
          acc +
          Object.values(s ?? {}).reduce((inner, row) => inner + (Number(row?.totalCost) || 0), 0),
        0,
      );
      expect(Math.abs(uiTotal - apiTotal)).toBeLessThanOrEqual(0.1);
      if (rowCount < 25) {
        expect(Math.abs(uiTotal - rowSum)).toBeLessThanOrEqual(0.1);
      }
    }

    // 3. Cloud Cost (/dashboard/3)
    currentView = "cloud";
    await page.goto("/dashboard/3");
    await expect(page.getByRole("heading", { name: "Cloud Cost" })).toBeVisible();
    await expect
      .poll(() => forView("cloud", "/model/cloudCost").length)
      .toBeGreaterThan(0);
    const cloudResp = forView("cloud", "/model/cloudCost")[0];
    expect([200, 404, 501]).toContain(cloudResp.status);
    if (cloudResp.status === 200) {
      expect(cloudResp.body).toHaveProperty("data");
      await expect(
        page.locator("table").first().or(page.getByText(/No cloud cost data/i).first()),
      ).toBeVisible({ timeout: 15_000 });
    }

    // 4. Infra Assets (/dashboard/4)
    currentView = "assets";
    await page.goto("/dashboard/4");
    await expect(page.getByRole("heading", { name: "Infra Assets" })).toBeVisible();
    await expect
      .poll(() => forView("assets", "/model/assets").length)
      .toBeGreaterThan(0);
    const assetsResp = forView("assets", "/model/assets")[0];
    expect(assetsResp.status).toBe(200);
    expect(assetsResp.body?.data && typeof assetsResp.body.data === "object").toBe(true);

    // 5. AI Inference Costs (/dashboard/5)
    currentView = "inference";
    await page.goto("/dashboard/5");
    await expect(page.getByRole("heading", { name: "AI Inference Costs" })).toBeVisible();
    await expect
      .poll(() => forView("inference", "/model/inferenceCost/").length)
      .toBeGreaterThan(0);
    const infResp = forView("inference", "/model/inferenceCost/")[0];
    expect([200, 501]).toContain(infResp.status);
    if (infResp.status === 501) {
      await expect(
        page.getByText("Inference cost tracking is not enabled on this OpenCost instance.").first(),
      ).toBeVisible();
    } else {
      expect(infResp.body?.data && typeof infResp.body.data === "object").toBe(true);
    }

    // 6. Both seeded reports + transient External Cost sampling (no Save)
    currentView = "reports-catalog";
    await page.goto("/reports");
    await expect(page.getByRole("heading", { name: "Reports" })).toBeVisible();

    currentView = "report-1";
    await page.getByRole("link", { name: "Namespace Cost Trend" }).first().click();
    await expect
      .poll(() => forView("report-1", "/model/allocation/compute").some((r) => r.status === 200))
      .toBe(true);

    currentView = "external-sample";
    await page.locator("aside select").first().selectOption("externalCost");
    await expect
      .poll(() => forView("external-sample", "/model/customCost/").length)
      .toBeGreaterThan(0);
    const extResp = forView("external-sample", "/model/customCost/")[0];
    expect([200, 404]).toContain(extResp.status);
    if (extResp.status === 404) {
      await expect(page.getByText(/404|not found/i).first()).toBeVisible();
    }

    currentView = "report-2";
    await page.goto("/reports");
    await page.getByRole("link", { name: "Cluster Cost Breakdown" }).first().click();
    await expect
      .poll(() => forView("report-2", "/model/allocation/compute").some((r) => r.status === 200))
      .toBe(true);

    // 7. Settings & 404
    currentView = "settings";
    await page.goto("/settings");
    await expect(page.getByRole("heading", { name: "Settings" })).toBeVisible();

    currentView = "not-found";
    await page.goto("/non-existent-demo-smoke-route");
    await expect(page.getByText("404")).toBeVisible();

    // 8. Verify ACTUAL versioned storage keys were never mutated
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
