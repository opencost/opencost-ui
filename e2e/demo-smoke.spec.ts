import { test, expect, type Request, type Response } from "@playwright/test";

// Intent: read-only public demo smoke test (R16).
// Independent from PR gating; performs zero saved-item mutations or settings writes,
// asserts no fixed spend or static entity names, correlates every API request directly
// to the active view via request-start tagging, awaits terminal UI states, validates
// per-source response shapes, runs both seeded reports + transient External Cost probe,
// reconciles Allocations Totals against visible rows, and verifies actual versioned
// storage keys remain untouched.
function parseCurrency(text: string): number {
  const m = text.match(/-?\s*\$[\d,]+(?:\.\d+)?/);
  return m ? Number(m[0].replace(/[$,\s]/g, "")) : Number.NaN;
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
    const inFlight = new Set<Request>();
    const responses: TaggedApiResponse[] = [];
    const failedRequests: Array<{ view: string; url: string; errorText: string }> = [];
    const pendingParses: Promise<void>[] = [];

    page.on("request", (req: Request) => {
      if (req.url().includes("/model/")) {
        requestViewMap.set(req, currentView);
        inFlight.add(req);
      }
    });
    page.on("requestfailed", (req: Request) => {
      if (req.url().includes("/model/")) {
        const view = requestViewMap.get(req) ?? "unknown";
        failedRequests.push({
          view,
          url: req.url(),
          errorText: req.failure()?.errorText ?? "unknown network error",
        });
      }
      inFlight.delete(req);
    });
    page.on("response", (resp: Response) => {
      if (resp.url().includes("/model/")) {
        const req = resp.request();
        const view = requestViewMap.get(req) ?? "unknown";
        const p = (async () => {
          let body: Record<string, unknown> | null = null;
          try {
            body = (await resp.json()) as Record<string, unknown>;
          } catch {
            body = null;
          }
          responses.push({ view, url: resp.url(), status: resp.status(), body });
          inFlight.delete(req);
        })();
        pendingParses.push(p);
      }
    });

    const waitForViewIdle = async () => {
      await expect.poll(() => inFlight.size, { timeout: 15_000 }).toBe(0);
      await Promise.all(pendingParses.splice(0, pendingParses.length));
    };

    const forView = (view: string, pathPart: string) =>
      responses.filter((r) => r.view === view && r.url.includes(pathPart));

    // 1. Home — wait for correlated /model/allocation/compute and terminal summary render
    currentView = "home";
    await page.goto("/");
    await expect(page.getByRole("heading", { name: "Home" })).toBeVisible();
    await expect(
      page.locator("tbody tr").first().or(page.getByText(/No allocation data|No data/i).first()),
    ).toBeVisible({ timeout: 15_000 });
    await expect
      .poll(() => forView("home", "/model/allocation/compute").length)
      .toBeGreaterThan(0);
    await waitForViewIdle();
    for (const r of forView("home", "/model/allocation/compute")) {
      expect(r.status, `Unexpected Home Allocation status on ${r.url}`).toBe(200);
      expect(Array.isArray(r.body?.data), `Expected Home array data on ${r.url}`).toBe(true);
      const sets = (r.body?.data ?? []) as Array<Record<string, { totalCost?: unknown }>>;
      for (const s of sets) {
        for (const row of Object.values(s ?? {})) {
          expect(typeof row?.totalCost).toBe("number");
        }
      }
    }
    expect(failedRequests.filter((f) => f.view === "home")).toEqual([]);

    // 2. Allocations (/dashboard/2) — await terminal UI FIRST, then validate ALL correlated responses
    currentView = "allocations";
    await page.goto("/dashboard/2");
    await expect(page.getByRole("heading", { name: "Allocations" })).toBeVisible();

    // Wait for terminal table state (Totals row or explicit empty state)
    const totalsRow = page.locator("tbody tr", { hasText: "Totals" }).first();
    const emptyAlloc = page.getByText("No allocation data available.");
    await expect(totalsRow.or(emptyAlloc)).toBeVisible({ timeout: 15_000 });
    await expect
      .poll(() => forView("allocations", "/model/allocation/compute").length)
      .toBeGreaterThan(0);
    await waitForViewIdle();

    const allocResps = forView("allocations", "/model/allocation/compute");
    for (const r of allocResps) {
      expect(r.status, `Unexpected Allocation status on ${r.url}`).toBe(200);
      expect(Array.isArray(r.body?.data), `Expected array data on ${r.url}`).toBe(true);
    }
    const allocResp = allocResps[allocResps.length - 1];
    const sets = (allocResp?.body?.data ?? []) as Array<Record<string, { totalCost?: number }>>;
    const apiTotal = sets.reduce(
      (acc, s) =>
        acc +
        Object.values(s ?? {}).reduce((inner, row) => inner + (Number(row?.totalCost) || 0), 0),
      0,
    );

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
      expect(Math.abs(uiTotal - apiTotal)).toBeLessThanOrEqual(0.1);
      if (rowCount < 25) {
        expect(Math.abs(uiTotal - rowSum)).toBeLessThanOrEqual(0.1);
      }
    } else {
      // Empty UI branch must match empty API data
      expect(apiTotal).toBe(0);
      expect(sets.every((s) => Object.keys(s ?? {}).length === 0)).toBe(true);
    }

    // 3. Cloud Cost (/dashboard/3) — await terminal UI + ALL sibling responses before validating envelopes
    currentView = "cloud";
    await page.goto("/dashboard/3");
    await expect(page.getByRole("heading", { name: "Cloud Cost" })).toBeVisible();
    await expect(
      page
        .locator("table")
        .first()
        .or(page.getByText(/No cloud cost data|not enabled|404|error/i).first()),
    ).toBeVisible({ timeout: 15_000 });
    await expect
      .poll(async () => {
        const c = forView("cloud", "/model/cloudCost");
        const aggSet = (substr: string) =>
          new Set(
            c
              .filter((r) => r.url.includes(substr))
              .map((r) => new URL(r.url).searchParams.get("aggregate") ?? "provider"),
          );
        const tableAggs = aggSet("/view/table");
        const graphAggs = aggSet("/view/graph");
        const totalsAggs = aggSet("/view/totals");
        return (
          c.filter((r) => r.url.includes("/status")).length >= 2 &&
          tableAggs.has("provider") &&
          tableAggs.has("service") &&
          graphAggs.has("provider") &&
          graphAggs.has("service") &&
          totalsAggs.has("provider") &&
          totalsAggs.has("service")
        );
      })
      .toBe(true);
    await waitForViewIdle();

    const cloudResps = forView("cloud", "/model/cloudCost");
    expect(failedRequests.filter((f) => f.view === "cloud")).toEqual([]);
    type CloudTableRow = { name?: string; labelName?: string; cost?: number };
    const cloudTableByAggregate = new Map<
      string,
      { status: number; rows: CloudTableRow[] }
    >();
    const cloudGraphByAggregate = new Map<string, number>();
    const cloudTotalsByAggregate = new Map<string, number>();
    const cloudStatusResps: number[] = [];

    for (const r of cloudResps) {
      expect([200, 404, 501], `Unexpected Cloud Cost status on ${r.url}`).toContain(r.status);
      const agg = new URL(r.url).searchParams.get("aggregate") ?? "provider";
      if (r.url.includes("/status")) {
        cloudStatusResps.push(r.status);
      }
      if (r.status === 200) {
        if (r.url.includes("/view/table")) {
          expect(Array.isArray(r.body?.data), `Expected array data on ${r.url}`).toBe(true);
          const rows = (r.body?.data as Array<{ name?: string; labelName?: string; cost?: unknown }>) ?? [];
          for (const row of rows) {
            expect(typeof row?.cost).toBe("number");
          }
          cloudTableByAggregate.set(agg, { status: r.status, rows: rows as CloudTableRow[] });
        } else if (r.url.includes("/view/graph")) {
          cloudGraphByAggregate.set(agg, r.status);
          expect(Array.isArray(r.body?.data), `Expected array data on ${r.url}`).toBe(true);
          for (const bucket of (r.body?.data as Array<{ start?: unknown; items?: Array<{ value?: unknown; cost?: unknown }> }>) ?? []) {
            expect(typeof bucket?.start).toBe("string");
            expect(Array.isArray(bucket?.items)).toBe(true);
            for (const item of bucket.items ?? []) {
              expect(typeof (item?.value ?? item?.cost)).toBe("number");
            }
          }
        } else if (r.url.includes("/view/totals")) {
          cloudTotalsByAggregate.set(agg, r.status);
          const totalsData = r.body?.data as { combined?: { cost?: unknown } } | undefined;
          expect(
            totalsData !== null &&
              typeof totalsData === "object" &&
              totalsData.combined !== null &&
              typeof totalsData.combined === "object" &&
              typeof totalsData.combined.cost === "number",
            `Expected non-null data.combined.cost number on ${r.url}`,
          ).toBe(true);
        } else if (!r.url.includes("/status")) {
          const cloudData = r.body?.data as { sets?: unknown } | undefined;
          expect(Array.isArray(cloudData?.sets), `Expected data.sets array on ${r.url}`).toBe(true);
        }
      } else if (r.url.includes("/view/table")) {
        cloudTableByAggregate.set(agg, { status: r.status, rows: [] });
      } else if (r.url.includes("/view/graph")) {
        cloudGraphByAggregate.set(agg, r.status);
      } else if (r.url.includes("/view/totals")) {
        cloudTotalsByAggregate.set(agg, r.status);
      }
    }

    // Correlate each decoded Cloud aggregate query ("provider" -> combined CloudCostWidget,
    // "service" -> standalone CloudCostTableWidget) and its full endpoint set to its owning card.
    const providerCard = page
      .locator(".v2-widget-card")
      .filter({ hasText: /Cloud Cost/i })
      .filter({ hasNotText: "Cloud Costs Table" })
      .first();
    const serviceCard = page
      .locator(".v2-widget-card")
      .filter({ hasText: "Cloud Costs Table" })
      .first();
    // Retain every /cloudCost/status outcome across both consumers and reject mixed/unassignable status sets.
    expect(cloudStatusResps.length).toBeGreaterThanOrEqual(2);
    expect(
      new Set(cloudStatusResps).size,
      `Mixed /cloudCost/status outcomes across Cloud consumers: ${cloudStatusResps.join(",")}`,
    ).toBe(1);
    const allStatusOk = cloudStatusResps.every((s) => s === 200);

    const cloudConsumers = [
      {
        agg: "provider",
        card: providerCard,
        allOk:
          cloudTableByAggregate.get("provider")?.status === 200 &&
          cloudGraphByAggregate.get("provider") === 200 &&
          cloudTotalsByAggregate.get("provider") === 200 &&
          allStatusOk,
      },
      {
        agg: "service",
        card: serviceCard,
        allOk:
          cloudTableByAggregate.get("service")?.status === 200 &&
          cloudGraphByAggregate.get("service") === 200 &&
          cloudTotalsByAggregate.get("service") === 200 &&
          allStatusOk,
      },
    ];
    const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    for (const { agg, card, allOk } of cloudConsumers) {
      const tableOutcome = cloudTableByAggregate.get(agg);
      expect(tableOutcome, `Missing /view/table response for aggregate=${agg}`).toBeDefined();
      const owningDataRows = card
        .locator("table tbody tr")
        .filter({ hasNot: page.getByRole("cell", { name: "Totals", exact: true }) });
      if (allOk && tableOutcome!.rows.length > 0) {
        const topRow = [...tableOutcome!.rows].sort((a, b) => (b.cost ?? 0) - (a.cost ?? 0))[0];
        const expectedName = String(topRow.labelName || topRow.name || "");
        const expectedCost = new Intl.NumberFormat("en-US", {
          style: "currency",
          currency: "USD",
          minimumFractionDigits: 2,
          maximumFractionDigits: 2,
        }).format(topRow.cost ?? 0);
        await expect(owningDataRows.first()).toBeVisible();
        if (expectedName) {
          await expect(owningDataRows.first().getByRole("cell").first()).toHaveText(
            new RegExp(`^\\s*${escapeRegExp(expectedName)}\\s*$`),
          );
        }
        await expect(
          owningDataRows
            .first()
            .getByRole("cell", { name: new RegExp(`^\\s*${escapeRegExp(expectedCost)}\\s*$`) }),
        ).toBeVisible();
      } else {
        await expect(
          card.getByText(/No cloud cost data|No data|No rows|not enabled|error/i).first(),
        ).toBeVisible();
      }
    }

    // 4. Infra Assets (/dashboard/4) — await terminal UI FIRST, then validate ALL responses
    currentView = "assets";
    await page.goto("/dashboard/4");
    await expect(page.getByRole("heading", { name: "Infra Assets" })).toBeVisible();
    await expect(
      page
        .getByRole("tablist", { name: "Asset type tabs" })
        .or(page.getByText(/No asset data|No data|No assets/i).first()),
    ).toBeVisible({ timeout: 15_000 });
    await expect
      .poll(() => forView("assets", "/model/assets").length)
      .toBeGreaterThan(0);
    await waitForViewIdle();

    const assetsResps = forView("assets", "/model/assets");
    for (const r of assetsResps) {
      expect(r.status, `Unexpected Assets status on ${r.url}`).toBe(200);
      expect(r.body?.data && typeof r.body.data === "object").toBe(true);
      const maps = Array.isArray(r.body?.data)
        ? (r.body?.data as Array<Record<string, { totalCost?: unknown }>>)
        : [r.body?.data as Record<string, { totalCost?: unknown }>];
      for (const m of maps) {
        for (const entry of Object.values(m ?? {})) {
          expect(typeof entry?.totalCost).toBe("number");
        }
      }
    }

    // 5. AI Inference Costs (/dashboard/5) — await terminal UI + BOTH sibling endpoints before validating
    currentView = "inference";
    await page.goto("/dashboard/5");
    await expect(page.getByRole("heading", { name: "AI Inference Costs" })).toBeVisible();
    await expect(
      page
        .getByText("Inference cost tracking is not enabled on this OpenCost instance.")
        .first()
        .or(page.locator(".cds--cc--chart-wrapper, table").first())
        .or(page.getByText(/No inference|No data/i).first()),
    ).toBeVisible({ timeout: 15_000 });
    await expect
      .poll(async () => {
        const inf = forView("inference", "/model/inferenceCost/");
        return (
          inf.filter((r) => r.url.includes("/inferenceCost/total")).length >= 2 &&
          inf.some((r) => r.url.includes("/inferenceCost/timeseries"))
        );
      })
      .toBe(true);
    await waitForViewIdle();

    const infResps = forView("inference", "/model/inferenceCost/");
    let trend200Populated = false;
    let trend501 = false;
    let allocTotal501 = false;
    let usageTotal501 = false;
    let allocTotalPositiveCost = false;
    let allocTotalEligibleRate = false;
    for (const r of infResps) {
      expect([200, 501], `Unexpected Inference status on ${r.url}`).toContain(r.status);
      if (r.url.includes("/inferenceCost/timeseries")) {
        if (r.status === 501) {
          trend501 = true;
          continue;
        }
        const data = r.body?.data as {
          inferenceCostSets?: Array<{ inferenceCosts?: Record<string, { totalCost?: unknown }> }>;
        } | undefined;
        expect(
          Array.isArray(data?.inferenceCostSets),
          `Expected data.inferenceCostSets array on ${r.url}`,
        ).toBe(true);
        for (const set of data?.inferenceCostSets ?? []) {
          expect(set?.inferenceCosts && typeof set.inferenceCosts === "object").toBe(true);
          for (const entry of Object.values(set?.inferenceCosts ?? {})) {
            expect(typeof entry?.totalCost).toBe("number");
            if (typeof entry?.totalCost === "number" && entry.totalCost > 0) {
              trend200Populated = true;
            }
          }
        }
      } else if (r.url.includes("/inferenceCost/total")) {
        const costBasis = new URL(r.url).searchParams.get("costBasis") ?? "allocation";
        if (r.status === 501) {
          if (costBasis === "usage") usageTotal501 = true;
          else allocTotal501 = true;
          continue;
        }
        const data = r.body?.data as {
          inferenceCosts?: Record<
            string,
            { totalCost?: unknown; totalTokens?: unknown; costPerMillionTokens?: unknown }
          >;
        } | undefined;
        expect(
          data !== null &&
            typeof data === "object" &&
            data.inferenceCosts !== null &&
            typeof data.inferenceCosts === "object",
        ).toBe(true);
        for (const entry of Object.values(data?.inferenceCosts ?? {})) {
          expect(typeof entry?.totalCost).toBe("number");
          if (costBasis === "allocation") {
            if (typeof entry?.totalCost === "number" && entry.totalCost > 0) {
              allocTotalPositiveCost = true;
            }
            if (
              typeof entry?.totalTokens === "number" &&
              entry.totalTokens > 0 &&
              typeof entry?.costPerMillionTokens === "number" &&
              entry.costPerMillionTokens > 0
            ) {
              allocTotalEligibleRate = true;
            }
          }
        }
      }
    }
    // Use stable heading-scoped widget cards across all terminal states (populated, empty, or 501 disabled)
    const rateCard = page
      .locator(".section-card, .v2-widget-card, .dashboard-grid > div")
      .filter({ has: page.getByText("AI Inference Cost per 1M Tokens", { exact: true }) })
      .last();
    const idleCard = page
      .locator(".section-card, .v2-widget-card, .dashboard-grid > div")
      .filter({ has: page.getByText("AI Inference Idle Cost", { exact: true }) })
      .last();
    const trendCard = page
      .locator(".section-card, .v2-widget-card, .dashboard-grid > div")
      .filter({ has: page.getByText("AI Inference Costs", { exact: true }) })
      .last();

    if (trend501) {
      await expect(trendCard).toContainText(
        "Inference cost tracking is not enabled on this OpenCost instance.",
      );
    } else if (trend200Populated) {
      await expect(trendCard.locator(".cds--cc--chart-wrapper").first()).toBeVisible();
    } else {
      await expect(trendCard).toContainText(/No inference|No data/i);
    }

    if (allocTotal501) {
      await expect(rateCard).toContainText(
        "Inference cost tracking is not enabled on this OpenCost instance.",
      );
    } else if (allocTotalEligibleRate) {
      await expect(rateCard.getByTestId("inference-cost-per-million")).toBeVisible();
      await expect(rateCard.getByTestId("inference-cost-per-million")).toContainText(/\$\d/);
    } else {
      await expect(rateCard).toContainText(
        /No token-serving inference costs in this window|No tokens|No inference|No data/i,
      );
    }

    if (allocTotal501 || usageTotal501) {
      await expect(idleCard).toContainText(
        "Inference cost tracking is not enabled on this OpenCost instance.",
      );
    } else if (allocTotalPositiveCost) {
      await expect(idleCard.getByTestId("inference-idle-ranking")).toBeVisible();
    } else {
      await expect(idleCard).toContainText(/No inference|No data/i);
    }

    // 6. Both seeded reports + transient External Cost sampling (no Save)
    currentView = "reports-catalog";
    await page.goto("/reports");
    await expect(page.getByRole("heading", { name: "Reports" })).toBeVisible();

    const verifySeededAllocationReport = async (viewName: string, reportName: string) => {
      currentView = viewName;
      await page.getByRole("link", { name: reportName }).first().click();
      const totalBadge = page.getByText(/Total:\s*\$[\d,]+(?:\.\d+)?/i).first();
      const emptyState = page.getByText(/No data|No allocation data/i).first();
      await expect(totalBadge.or(emptyState)).toBeVisible({ timeout: 15_000 });
      await expect
        .poll(() => forView(viewName, "/model/allocation/compute").length)
        .toBeGreaterThan(0);
      await waitForViewIdle();
      const reportResps = forView(viewName, "/model/allocation/compute");
      for (const r of reportResps) {
        expect(r.status, `Unexpected status in ${reportName}`).toBe(200);
        expect(Array.isArray(r.body?.data)).toBe(true);
      }
      const latest = reportResps[reportResps.length - 1];
      const rSets = (latest?.body?.data ?? []) as Array<Record<string, { totalCost?: number }>>;
      const rApiTotal = rSets.reduce(
        (acc, s) =>
          acc +
          Object.values(s ?? {}).reduce((inner, row) => inner + (Number(row?.totalCost) || 0), 0),
        0,
      );
      if (await totalBadge.isVisible()) {
        const uiTotal = parseCurrency(await totalBadge.innerText());
        expect(Number.isFinite(uiTotal)).toBe(true);
        expect(Math.abs(uiTotal - rApiTotal)).toBeLessThanOrEqual(0.1);
      } else {
        expect(rApiTotal).toBe(0);
      }
    };

    await verifySeededAllocationReport("report-1", "Namespace Cost Trend");

    currentView = "external-sample";
    await page.locator("aside select").first().selectOption("externalCost");
    await expect
      .poll(() => forView("external-sample", "/model/customCost/").length)
      .toBeGreaterThan(0);
    await waitForViewIdle();
    expect(failedRequests.filter((f) => f.view === "external-sample")).toEqual([]);
    const extResps = forView("external-sample", "/model/customCost/");
    for (const r of extResps) {
      expect([200, 404], `Unexpected External Cost status on ${r.url}`).toContain(r.status);
    }
    if (extResps.some((r) => r.status === 404)) {
      await expect(page.getByText(/404|not found/i).first()).toBeVisible();
    } else {
      const totalExt = extResps.find((r) => r.url.includes("/customCost/total"));
      if (totalExt) {
        expect(typeof (totalExt.body?.data as { totalCost?: unknown })?.totalCost).toBe("number");
      }
      await expect(
        page
          .getByText(/Total:\s*\$[\d,]+(?:\.\d+)?/i)
          .first()
          .or(page.getByText(/No data/i).first()),
      ).toBeVisible({ timeout: 15_000 });
    }

    await page.goto("/reports");
    await verifySeededAllocationReport("report-2", "Cluster Cost Breakdown");

    // 7. Settings & 404
    currentView = "settings";
    await page.goto("/settings");
    await expect(page.getByRole("heading", { name: "Settings" })).toBeVisible();

    currentView = "not-found";
    await page.goto("/non-existent-demo-smoke-route");
    await expect(page.getByText("404")).toBeVisible();

    // 8. Verify zero network failures across all views and ACTUAL versioned storage keys untouched
    expect(failedRequests).toEqual([]);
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
