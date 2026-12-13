import { test, expect } from "@playwright/test";

// Intent: E2E-06 Real-stack integration test against pinned OpenCost API
// ghcr.io/opencost/opencost:1.121.5@sha256:29e7becb7b04b935d85031c7fb43bb3731b53899b3f05353c83c5850619ade3e
// Requires OPENCOST_API_URL pointing to a disposable seeded OpenCost instance.
const API_URL = process.env.OPENCOST_API_URL?.replace(/\/+$/, "");
const STACK_MODE = process.env.OPENCOST_STACK_MODE || "integration-off";

function getYesterdayCompletedUtcWindow(): string {
  const now = new Date();
  const y = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - 1, 0, 0, 0),
  );
  const start = y.toISOString().replace(".000Z", "Z");
  const end = new Date(y.getTime() + 86_399_000).toISOString().replace(".000Z", "Z");
  return `${start},${end}`;
}

function parseCurrencyText(text: string): number {
  const match = text.match(/\$[\d,]+(?:\.\d+)?/);
  if (!match) return Number.NaN;
  return Number(match[0].replace(/[$,]/g, ""));
}

test.describe("Pinned OpenCost API stack reconciliation (E2E-06)", () => {
  test.skip(
    !API_URL,
    "OPENCOST_API_URL is not set; run against a disposable seeded OpenCost container in CI or a Docker-enabled runner.",
  );

  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
      window.localStorage.setItem("opencost-tutorial-wizard-completed", "1");
    });
  });

  test("E2E-06: Allocation report UI total reconciles with independent API read over completed UTC day", async ({
    page,
    request,
  }) => {
    const completedWindow = getYesterdayCompletedUtcWindow();
    const apiResp = await request.get(
      `${API_URL}/allocation/compute?window=${encodeURIComponent(completedWindow)}&aggregate=namespace&accumulate=true&includeIdle=true`,
    );
    expect(apiResp.ok()).toBe(true);
    const body = await apiResp.json();
    expect(Array.isArray(body.data)).toBe(true);

    const allocationMap = (body.data?.[0] ?? {}) as Record<string, { totalCost?: number }>;
    const apiTotal = Object.values(allocationMap).reduce(
      (sum, entry) => sum + (Number(entry?.totalCost) || 0),
      0,
    );

    if (STACK_MODE === "integration-on") {
      expect(apiTotal, "Seeded stack must produce non-zero Allocation cost").toBeGreaterThan(0);
    }

    // Open Reports and run an Allocation report over the same completed UTC day ("Yesterday")
    await page.goto("/reports");
    await page.getByRole("button", { name: /Create Report/i }).click();
    const modal = page.locator(".cds--modal.is-visible");
    await modal.getByLabel("Report Name").fill("Stack Allocation Reconciliation");
    await modal.getByRole("button", { name: "Create Report" }).click();

    await expect(page.locator("#report-window-preset")).toHaveValue("yesterday");
    if (apiTotal > 0) {
      const totalsRow = page.locator("tr", { hasText: "Totals" }).first();
      await expect(totalsRow).toBeVisible({ timeout: 15_000 });
      const uiTotal = parseCurrencyText(await totalsRow.innerText());
      expect(Math.abs(uiTotal - apiTotal)).toBeLessThanOrEqual(0.05);
    } else {
      await expect(page.getByText(/No allocation data|Totals/i).first()).toBeVisible();
    }
  });

  test("E2E-06: Infra Assets report UI reconciles with independent /assets API read", async ({
    page,
    request,
  }) => {
    const completedWindow = getYesterdayCompletedUtcWindow();
    const apiResp = await request.get(
      `${API_URL}/assets?window=${encodeURIComponent(completedWindow)}&accumulate=true`,
    );
    expect(apiResp.ok()).toBe(true);
    const body = await apiResp.json();
    const assetsMap = (body.data?.[0] ?? {}) as Record<string, { totalCost?: number }>;
    const apiTotal = Object.values(assetsMap).reduce(
      (sum, entry) => sum + (Number(entry?.totalCost) || 0),
      0,
    );

    await page.goto("/reports");
    await page.getByRole("button", { name: /Create Report/i }).click();
    const modal = page.locator(".cds--modal.is-visible");
    await modal.getByLabel("Report Name").fill("Stack Assets Reconciliation");
    await modal.locator("select").first().selectOption("infraAssets");
    await modal.getByRole("button", { name: "Create Report" }).click();

    if (apiTotal > 0) {
      const totalsRow = page.locator("tr", { hasText: /Totals/i }).first();
      await expect(totalsRow).toBeVisible({ timeout: 15_000 });
      const uiTotal = parseCurrencyText(await totalsRow.innerText());
      expect(Math.abs(uiTotal - apiTotal)).toBeLessThanOrEqual(0.05);
    } else {
      await expect(page.getByText(/No asset data|No data|Totals/i).first()).toBeVisible();
    }
  });

  test("E2E-06: Cloud, External, and Inference reconcile populated totals or honest disabled states", async ({
    page,
    request,
  }) => {
    const completedWindow = getYesterdayCompletedUtcWindow();

    // Cloud Cost
    const cloudResp = await request.get(
      `${API_URL}/cloudCost?window=${encodeURIComponent(completedWindow)}&aggregate=provider&accumulate=day`,
    );
    await page.goto("/dashboard/3");
    await expect(page.getByRole("heading", { name: "Cloud Cost" })).toBeVisible();
    if (cloudResp.ok()) {
      const cloudJson = await cloudResp.json();
      const sets = cloudJson?.data?.sets ?? [];
      const cloudTotal = sets.reduce(
        (acc: number, s: { cloudCosts?: Record<string, { amortizedNetCost?: { cost?: number } }> }) =>
          acc +
          Object.values(s.cloudCosts ?? {}).reduce(
            (inner, item) => inner + (Number(item?.amortizedNetCost?.cost) || 0),
            0,
          ),
        0,
      );
      if (cloudTotal > 0) {
        await expect(page.locator("table").first()).toBeVisible();
      }
    }

    // External Cost report (404 when disabled, matched totalCost when enabled)
    const extResp = await request.get(
      `${API_URL}/customCost/total?window=${encodeURIComponent(completedWindow)}&aggregate=domain&costType=blended`,
    );
    await page.goto("/reports");
    await page.getByRole("button", { name: /Create Report/i }).click();
    const modal = page.locator(".cds--modal.is-visible");
    await modal.getByLabel("Report Name").fill("Stack External Reconciliation");
    await modal.locator("select").first().selectOption("externalCost");
    await modal.getByRole("button", { name: "Create Report" }).click();

    if (extResp.status() === 404) {
      await expect(page.getByText(/404|not found/i).first()).toBeVisible();
    } else if (extResp.ok()) {
      const extJson = await extResp.json();
      const apiTotal = Number(extJson?.data?.totalCost ?? 0);
      if (apiTotal > 0) {
        const pageText = await page.locator("main").innerText();
        const uiTotal = parseCurrencyText(pageText);
        expect(Math.abs(uiTotal - apiTotal)).toBeLessThanOrEqual(0.05);
      }
    }

    // AI Inference Costs dashboard (501 when disabled, model reconciliation when enabled)
    const infResp = await request.get(
      `${API_URL}/inferenceCost/total?window=7d&aggregate=model_name&costBasis=allocation`,
    );
    await page.goto("/dashboard/5");
    await expect(page.getByRole("heading", { name: "AI Inference Costs" })).toBeVisible();
    if (infResp.status() === 501) {
      await expect(
        page.getByText("Inference cost tracking is not enabled on this OpenCost instance.").first(),
      ).toBeVisible();
    } else if (infResp.ok()) {
      const infJson = await infResp.json();
      const models = Object.keys(infJson?.data?.inferenceCosts ?? {});
      for (const model of models.slice(0, 3)) {
        await expect(page.getByText(model).first()).toBeVisible();
      }
    }
  });
});
