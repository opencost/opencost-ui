import { test, expect } from "@playwright/test";

// Intent: E2E-06 Real-stack integration test against pinned OpenCost API
// ghcr.io/opencost/opencost:1.121.5@sha256:29e7becb7b04b935d85031c7fb43bb3731b53899b3f05353c83c5850619ade3e
// Requires OPENCOST_API_URL pointing to a disposable seeded OpenCost instance.
// All five sources are reconciled over the same completed UTC day ("yesterday") window
// (or matching window for Inference), with strict mode-specific off/on expectations.
const API_URL = process.env.OPENCOST_API_URL?.replace(/\/+$/, "");
const STACK_MODE = process.env.OPENCOST_STACK_MODE || "integration-off";
const CLOUD_ENABLED =
  process.env.OPENCOST_CLOUD_ENABLED === "true" ||
  (process.env.OPENCOST_CLOUD_ENABLED === undefined && STACK_MODE === "integration-on");
const EXTERNAL_ENABLED =
  process.env.OPENCOST_EXTERNAL_ENABLED === "true" ||
  (process.env.OPENCOST_EXTERNAL_ENABLED === undefined && STACK_MODE === "integration-on");
const INFERENCE_ENABLED =
  process.env.OPENCOST_INFERENCE_ENABLED === "true" ||
  (process.env.OPENCOST_INFERENCE_ENABLED === undefined && STACK_MODE === "integration-on");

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
    expect(apiTotal, "Seeded stack must produce non-zero Allocation cost").toBeGreaterThan(0);

    await page.goto("/reports");
    await page.getByRole("button", { name: /Create Report/i }).click();
    const modal = page.locator(".cds--modal.is-visible");
    await modal.getByLabel("Report Name").fill("Stack Allocation Reconciliation");
    await modal.getByRole("button", { name: "Create Report" }).click();

    await expect(page.locator("#report-window-preset")).toHaveValue("yesterday");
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

  test("E2E-06: Cloud, External, and Inference reconcile completed-UTC-day API totals or strict disabled states", async ({
    page,
    request,
  }) => {
    const completedWindow = getYesterdayCompletedUtcWindow();

    // Cloud Cost over completed UTC day via Cloud Cost report
    const cloudResp = await request.get(
      `${API_URL}/cloudCost?window=${encodeURIComponent(completedWindow)}&aggregate=provider&accumulate=day`,
    );
    await page.goto("/reports");
    await page.getByRole("button", { name: /Create Report/i }).click();
    let modal = page.locator(".cds--modal.is-visible");
    await modal.getByLabel("Report Name").fill("Stack Cloud Reconciliation");
    await modal.locator("select").first().selectOption("cloudCost");
    await modal.getByRole("button", { name: "Create Report" }).click();

    if (!CLOUD_ENABLED) {
      if (cloudResp.status() === 200) {
        const cloudJson = await cloudResp.json();
        expect(
          Array.isArray(cloudJson?.data?.sets),
          "Disabled Cloud Cost 200 response must explicitly provide a data.sets array",
        ).toBe(true);
        const sets = cloudJson.data.sets as Array<Record<string, unknown>>;
        for (const s of sets) {
          expect(
            s && typeof s.cloudCosts === "object" && s.cloudCosts !== null,
            "Disabled Cloud Cost set must provide an explicit cloudCosts object",
          ).toBe(true);
          expect(
            Object.keys(s.cloudCosts as Record<string, unknown>).length,
            "Disabled Cloud Cost must return zero cloudCosts entries",
          ).toBe(0);
        }
      } else {
        expect([404, 501]).toContain(cloudResp.status());
      }
      await expect(page.getByText(/No data|404|not found|Total:\s*\$0\.00/i).first()).toBeVisible({
        timeout: 15_000,
      });
    } else {
      expect(cloudResp.ok()).toBe(true);
      const cloudJson = await cloudResp.json();
      const sets = cloudJson?.data?.sets ?? [];
      const apiCloudTotal = sets.reduce(
        (acc: number, s: { cloudCosts?: Record<string, { amortizedNetCost?: { cost?: number } }> }) =>
          acc +
          Object.values(s.cloudCosts ?? {}).reduce(
            (inner, item) => inner + (Number(item?.amortizedNetCost?.cost) || 0),
            0,
          ),
        0,
      );
      expect(apiCloudTotal, "integration-on Cloud Cost must be non-zero").toBeGreaterThan(0);
      const totalBadge = page.getByText(/Total:\s*\$[\d,]+(?:\.\d+)?/i).first();
      await expect(totalBadge).toBeVisible({ timeout: 15_000 });
      const uiTotal = parseCurrencyText(await totalBadge.innerText());
      expect(Math.abs(uiTotal - apiCloudTotal)).toBeLessThanOrEqual(0.05);
    }

    // External Cost over completed UTC day via External Cost report
    const extResp = await request.get(
      `${API_URL}/customCost/total?window=${encodeURIComponent(completedWindow)}&aggregate=domain&costType=blended`,
    );
    await page.goto("/reports");
    await page.getByRole("button", { name: /Create Report/i }).click();
    modal = page.locator(".cds--modal.is-visible");
    await modal.getByLabel("Report Name").fill("Stack External Reconciliation");
    await modal.locator("select").first().selectOption("externalCost");
    await modal.getByRole("button", { name: "Create Report" }).click();

    if (!EXTERNAL_ENABLED) {
      expect(extResp.status()).toBe(404);
      await expect(page.getByText(/404|not found/i).first()).toBeVisible();
    } else {
      expect(extResp.ok()).toBe(true);
      const extJson = await extResp.json();
      const apiTotal = Number(extJson?.data?.totalCost ?? 0);
      expect(apiTotal, "integration-on External Cost must be non-zero").toBeGreaterThan(0);
      const totalBadge = page.getByText(/Total:\s*\$[\d,]+(?:\.\d+)?/i).first();
      await expect(totalBadge).toBeVisible({ timeout: 15_000 });
      const uiTotal = parseCurrencyText(await totalBadge.innerText());
      expect(Math.abs(uiTotal - apiTotal)).toBeLessThanOrEqual(0.05);
    }

    // AI Inference Costs over completed UTC day ("yesterday") on /dashboard/5
    const infResp = await request.get(
      `${API_URL}/inferenceCost/total?window=yesterday&aggregate=model_name&costBasis=allocation`,
    );
    await page.goto("/dashboard/5");
    await expect(page.getByRole("heading", { name: "AI Inference Costs" })).toBeVisible();
    if (!INFERENCE_ENABLED) {
      expect(infResp.status()).toBe(501);
      await expect(
        page.getByText("Inference cost tracking is not enabled on this OpenCost instance.").first(),
      ).toBeVisible();
    } else {
      expect(infResp.ok()).toBe(true);
      const infJson = await infResp.json();
      const entries = Object.entries(
        (infJson?.data?.inferenceCosts ?? {}) as Record<string, { totalCost?: number }>,
      );
      expect(entries.length, "integration-on Inference must return populated models").toBeGreaterThan(0);
      const apiInfTotal = entries.reduce((acc, [, v]) => acc + (Number(v?.totalCost) || 0), 0);
      expect(apiInfTotal, "integration-on Inference must have non-zero total cost").toBeGreaterThan(0);

      await page.getByRole("button", { name: "Toggle filter options" }).first().click();
      const yesterdayRespPromise = page.waitForResponse(
        (resp) =>
          resp.url().includes("/model/inferenceCost/timeseries") &&
          resp.url().includes("window=yesterday") &&
          resp.status() === 200,
      );
      await page.locator("#inference-trend-window").selectOption("yesterday");
      const yesterdayResp = await yesterdayRespPromise;
      const yesterdayJson = await yesterdayResp.json();
      expect(Array.isArray(yesterdayJson?.data?.inferenceCostSets)).toBe(true);

      // R18: Select the exact InferenceCostWidget <div class="w-full"> wrapper that owns BOTH
      // FilterableWidgetHeader (#inference-trend-window) and its sibling SwitchableChart.
      const trendWidget = page
        .locator("#inference-trend-window")
        .locator('xpath=ancestor::div[contains(@class,"w-full") and .//p[contains(text(),"Inference Cost Trend")]][1]');
      await expect(trendWidget).toBeVisible();
      for (const [model] of entries.slice(0, 3)) {
        await expect(trendWidget.getByText(model).first()).toBeVisible();
      }
      const showTableBtn = trendWidget.locator('button[aria-label="Show as table"]').first();
      await expect(showTableBtn).toBeVisible({ timeout: 15_000 });
      await showTableBtn.click();
      const tableDialog = page.getByRole("dialog", { name: "Tabular representation" });
      await expect(tableDialog).toBeVisible();
      await expect(tableDialog.getByText(entries[0][0]).first()).toBeVisible();
      const tableRows = tableDialog.locator("tbody tr");
      const rowCount = await tableRows.count();
      expect(rowCount).toBeGreaterThan(0);
      // Verify committed completed-UTC-day rows match yesterday's date and sum to apiInfTotal
      const yesterdayIsoPrefix = completedWindow.split(",")[0].slice(0, 10);
      const yDate = new Date(`${yesterdayIsoPrefix}T00:00:00Z`);
      const yMonthShort = yDate.toLocaleString("en-US", { month: "short", timeZone: "UTC" });
      const yDay = String(yDate.getUTCDate());
      const dialogText = await tableDialog.innerText();
      expect(
        dialogText.includes(yesterdayIsoPrefix) ||
          (dialogText.includes(yMonthShort) && dialogText.includes(yDay)),
        `Expected Inference tabular dialog to show completed UTC day ${yesterdayIsoPrefix}, got: ${dialogText.slice(0, 200)}`,
      ).toBe(true);
      let uiTrendSum = 0;
      for (let i = 0; i < rowCount; i++) {
        const valCell = await tableRows.nth(i).locator("td").last().innerText();
        const num = Number(valCell.replace(/[$,\s]/g, ""));
        expect(Number.isFinite(num), `Expected numeric value in Inference table row ${i}, got "${valCell}"`).toBe(true);
        uiTrendSum += num;
      }
      expect(
        Math.abs(uiTrendSum - apiInfTotal),
        `Expected Inference Cost Trend tabular sum $${uiTrendSum.toFixed(2)} to match API total $${apiInfTotal.toFixed(2)}`,
      ).toBeLessThanOrEqual(0.05);
      await page.keyboard.press("Escape");
    }
  });
});
