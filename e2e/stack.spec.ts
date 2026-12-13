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

function sumAssetsEnvelope(data: unknown): number {
  // /assets?accumulate=true returns an object map (or array of maps when unaccumulated)
  const maps: Array<Record<string, { totalCost?: number }>> = Array.isArray(data)
    ? (data as Array<Record<string, { totalCost?: number }>>)
    : data && typeof data === "object"
      ? [data as Record<string, { totalCost?: number }>]
      : [];
  let sum = 0;
  for (const m of maps) {
    for (const entry of Object.values(m ?? {})) {
      sum += Number(entry?.totalCost) || 0;
    }
  }
  return sum;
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

  test("E2E-06: Allocation report Total header reconciles with independent API read over completed UTC day", async ({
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
    // Seeded Prometheus TSDB must always produce non-zero Allocation cost
    expect(apiTotal, "Seeded stack must produce non-zero Allocation cost").toBeGreaterThan(0);

    await page.goto("/reports");
    await page.getByRole("button", { name: /Create Report/i }).click();
    const modal = page.locator(".cds--modal.is-visible");
    await modal.getByLabel("Report Name").fill("Stack Allocation Reconciliation");
    await modal.getByRole("button", { name: "Create Report" }).click();

    await expect(page.locator("#report-window-preset")).toHaveValue("yesterday");
    // ReportResultsView renders "Total: $XX.XX" in the result header
    const totalBadge = page.getByText(/Total:\s*\$[\d,]+(?:\.\d+)?/i).first();
    await expect(totalBadge).toBeVisible({ timeout: 15_000 });
    const uiTotal = parseCurrencyText(await totalBadge.innerText());
    expect(Math.abs(uiTotal - apiTotal)).toBeLessThanOrEqual(0.05);
  });

  test("E2E-06: Infra Assets report Total header reconciles with independent /assets object envelope", async ({
    page,
    request,
  }) => {
    const completedWindow = getYesterdayCompletedUtcWindow();
    const apiResp = await request.get(
      `${API_URL}/assets?window=${encodeURIComponent(completedWindow)}&accumulate=true`,
    );
    expect(apiResp.ok()).toBe(true);
    const body = await apiResp.json();
    const apiTotal = sumAssetsEnvelope(body.data);
    expect(apiTotal, "Seeded stack must produce non-zero Infra Assets cost").toBeGreaterThan(0);

    await page.goto("/reports");
    await page.getByRole("button", { name: /Create Report/i }).click();
    const modal = page.locator(".cds--modal.is-visible");
    await modal.getByLabel("Report Name").fill("Stack Assets Reconciliation");
    await modal.locator("select").first().selectOption("infraAssets");
    await modal.getByRole("button", { name: "Create Report" }).click();

    const totalBadge = page.getByText(/Total:\s*\$[\d,]+(?:\.\d+)?/i).first();
    await expect(totalBadge).toBeVisible({ timeout: 15_000 });
    const uiTotal = parseCurrencyText(await totalBadge.innerText());
    expect(Math.abs(uiTotal - apiTotal)).toBeLessThanOrEqual(0.05);
  });

  test("E2E-06: Cloud, External, and Inference enforce mode-specific outcomes with matching windows", async ({
    page,
    request,
  }) => {
    const completedWindow = getYesterdayCompletedUtcWindow();

    // Cloud Cost: match the 7d default window of /dashboard/3
    const cloudResp = await request.get(
      `${API_URL}/cloudCost?window=7d&aggregate=provider&accumulate=day`,
    );
    await page.goto("/dashboard/3");
    await expect(page.getByRole("heading", { name: "Cloud Cost" })).toBeVisible();
    if (STACK_MODE === "integration-off") {
      expect([200, 404, 501]).toContain(cloudResp.status());
      await expect(page.getByText(/No cloud cost data|Totals/i).first()).toBeVisible();
    } else {
      expect(cloudResp.ok()).toBe(true);
      const cloudJson = await cloudResp.json();
      expect(cloudJson).toHaveProperty("data");
    }

    // External Cost: match completed UTC day ("yesterday") on External Cost report
    const extResp = await request.get(
      `${API_URL}/customCost/total?window=${encodeURIComponent(completedWindow)}&aggregate=domain&costType=blended`,
    );
    await page.goto("/reports");
    await page.getByRole("button", { name: /Create Report/i }).click();
    const modal = page.locator(".cds--modal.is-visible");
    await modal.getByLabel("Report Name").fill("Stack External Reconciliation");
    await modal.locator("select").first().selectOption("externalCost");
    await modal.getByRole("button", { name: "Create Report" }).click();

    if (STACK_MODE === "integration-off") {
      expect(extResp.status()).toBe(404);
      await expect(page.getByText(/404|not found/i).first()).toBeVisible();
    } else {
      expect(extResp.ok()).toBe(true);
      const extJson = await extResp.json();
      const apiTotal = Number(extJson?.data?.totalCost ?? 0);
      const totalBadge = page.getByText(/Total:\s*\$[\d,]+(?:\.\d+)?/i).first();
      await expect(totalBadge).toBeVisible({ timeout: 15_000 });
      const uiTotal = parseCurrencyText(await totalBadge.innerText());
      expect(Math.abs(uiTotal - apiTotal)).toBeLessThanOrEqual(0.05);
    }

    // AI Inference Costs: match 7d default window of /dashboard/5
    const infResp = await request.get(
      `${API_URL}/inferenceCost/total?window=7d&aggregate=model_name&costBasis=allocation`,
    );
    await page.goto("/dashboard/5");
    await expect(page.getByRole("heading", { name: "AI Inference Costs" })).toBeVisible();
    if (STACK_MODE === "integration-off") {
      expect(infResp.status()).toBe(501);
      await expect(
        page.getByText("Inference cost tracking is not enabled on this OpenCost instance.").first(),
      ).toBeVisible();
    } else {
      expect(infResp.ok()).toBe(true);
      const infJson = await infResp.json();
      const models = Object.keys(infJson?.data?.inferenceCosts ?? {});
      for (const model of models.slice(0, 3)) {
        await expect(page.getByText(model).first()).toBeVisible();
      }
    }
  });
});
