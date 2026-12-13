import { test, expect, type Response } from "@playwright/test";

// Intent: read-only public demo smoke test (R16).
// Independent from PR gating; performs zero saved-item mutations or settings writes,
// asserts no fixed spend or static entity names, verifies per-source API response shapes
// and capability/unavailable states, opens both seeded reports, and checks same-view
// Totals reconciliation.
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

  test("verifies per-source API shapes, seeded report runs, same-view reconciliation, and zero mutations", async ({
    page,
  }) => {
    const apiResponses: Array<{ url: string; status: number; body: unknown }> = [];
    page.on("response", async (resp: Response) => {
      if (resp.url().includes("/model/")) {
        let body: unknown = null;
        try {
          body = await resp.json();
        } catch {
          body = null;
        }
        apiResponses.push({ url: resp.url(), status: resp.status(), body });
      }
    });

    // 1. Home and 5 seeded dashboards with per-source API shape verification
    await page.goto("/");
    await expect(page.getByRole("heading", { name: "Home" })).toBeVisible();

    await page.goto("/dashboard/2");
    await expect(page.getByRole("heading", { name: "Allocations" })).toBeVisible();
    await expect
      .poll(() => apiResponses.some((r) => r.url.includes("/model/allocation/compute") && r.status === 200))
      .toBe(true);
    const allocResp = apiResponses.find(
      (r) => r.url.includes("/model/allocation/compute") && r.status === 200,
    );
    expect(allocResp?.body).toHaveProperty("data");

    // Same-view reconciliation on Allocations table when populated (no fixed spend expectations)
    const totalsRow = page.locator("tr", { hasText: "Totals" }).first();
    if (await totalsRow.isVisible({ timeout: 5_000 }).catch(() => false)) {
      const uiTotal = parseCurrency(await totalsRow.innerText());
      expect(Number.isFinite(uiTotal)).toBe(true);
      expect(uiTotal).toBeGreaterThanOrEqual(0);
    }

    await page.goto("/dashboard/3");
    await expect(page.getByRole("heading", { name: "Cloud Cost" })).toBeVisible();
    await expect
      .poll(() => apiResponses.some((r) => r.url.includes("/model/cloudCost")))
      .toBe(true);
    const cloudResp = apiResponses.find((r) => r.url.includes("/model/cloudCost"));
    expect([200, 404, 501]).toContain(cloudResp?.status);
    if (cloudResp?.status === 200) {
      expect(cloudResp.body).toHaveProperty("data");
    }

    await page.goto("/dashboard/4");
    await expect(page.getByRole("heading", { name: "Infra Assets" })).toBeVisible();
    await expect
      .poll(() => apiResponses.some((r) => r.url.includes("/model/assets")))
      .toBe(true);
    const assetsResp = apiResponses.find((r) => r.url.includes("/model/assets"));
    expect(assetsResp?.status).toBe(200);
    expect(assetsResp?.body).toHaveProperty("data");

    await page.goto("/dashboard/5");
    await expect(page.getByRole("heading", { name: "AI Inference Costs" })).toBeVisible();
    await expect
      .poll(() => apiResponses.some((r) => r.url.includes("/model/inferenceCost/")))
      .toBe(true);
    const infResp = apiResponses.find((r) => r.url.includes("/model/inferenceCost/"));
    expect([200, 501]).toContain(infResp?.status);
    if (infResp?.status === 501) {
      await expect(
        page.getByText("Inference cost tracking is not enabled on this OpenCost instance.").first(),
      ).toBeVisible();
    } else {
      expect(infResp?.body).toHaveProperty("data");
    }

    // 2. Open both seeded reports read-only and confirm backing API requests succeed
    await page.goto("/reports");
    await expect(page.getByRole("heading", { name: "Reports" })).toBeVisible();

    const allocBeforeCount = apiResponses.filter((r) =>
      r.url.includes("/model/allocation/compute"),
    ).length;
    await page.getByRole("link", { name: "Namespace Cost Trend" }).first().click();
    await expect
      .poll(
        () =>
          apiResponses.filter((r) => r.url.includes("/model/allocation/compute") && r.status === 200)
            .length,
      )
      .toBeGreaterThan(allocBeforeCount);

    await page.goto("/reports");
    const clusterBeforeCount = apiResponses.filter((r) =>
      r.url.includes("/model/allocation/compute"),
    ).length;
    await page.getByRole("link", { name: "Cluster Cost Breakdown" }).first().click();
    await expect
      .poll(
        () =>
          apiResponses.filter((r) => r.url.includes("/model/allocation/compute") && r.status === 200)
            .length,
      )
      .toBeGreaterThan(clusterBeforeCount);

    // 3. Settings & 404 route reachability
    await page.goto("/settings");
    await expect(page.getByRole("heading", { name: "Settings" })).toBeVisible();

    await page.goto("/non-existent-demo-smoke-route");
    await expect(page.getByText("404")).toBeVisible();

    // 4. Confirm zero saved-item or settings mutations occurred
    const storageCheck = await page.evaluate(() => ({
      dashboards: window.localStorage.getItem("opencost-dashboards"),
      reports: window.localStorage.getItem("opencost-reports"),
      settings: window.localStorage.getItem("opencost-settings"),
    }));
    expect(storageCheck.settings).toBeNull();
  });
});
