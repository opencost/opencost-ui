import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import client from "./api-client";
import CloudCostService from "./cloud-cost";
import CloudCostDayTotalsService from "./cloud-cost-day-totals";

// Intent: CL-03, CL-04, CL-09, CL-10 CloudCostService aggregate vs item
// endpoint routing, 30s cache, in-flight deduplication, and CloudCostDayTotalsService.
describe("CloudCostService & CloudCostDayTotalsService", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-12T00:00:00Z"));
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("queries all four /cloudCost/view/* + status endpoints for aggregate breakdowns and caches", async () => {
    const getSpy = vi.spyOn(client, "get").mockImplementation(async (url: string) => {
      if (url === "/cloudCost/view/table") {
        return { data: { data: [{ name: "AWS", cost: 120, kubernetesPercent: 0.4 }] } };
      }
      if (url === "/cloudCost/view/totals") {
        return { data: { data: { combined: { cost: 120, kubernetesPercent: 0.4 } } } };
      }
      if (url === "/cloudCost/view/graph") {
        return { data: { data: [{ start: "2026-12-10T00:00:00Z", items: [{ name: "AWS", value: 120 }] }] } };
      }
      if (url === "/cloudCost/status") {
        return { data: { data: [{ key: "aws", active: true }] } };
      }
      throw new Error(`Unexpected url ${url}`);
    });

    const result = await CloudCostService.fetchCloudCostData(
      "7d",
      "provider",
      "AmortizedNetCost",
      [{ property: "provider", value: "AWS" }],
      "day",
    );

    expect(result.tableRows).toEqual([{ name: "AWS", cost: 120, kubernetesPercent: 0.4 }]);
    expect(result.tableTotal).toEqual({ cost: 120, kubernetesPercent: 0.4 });
    expect(result.cloudCostStatus).toEqual([{ key: "aws", active: true }]);
    expect(getSpy).toHaveBeenCalledTimes(4);

    // Cache hit within 30s
    await CloudCostService.fetchCloudCostData(
      "7d",
      "provider",
      "AmortizedNetCost",
      [{ property: "provider", value: "AWS" }],
      "day",
    );
    expect(getSpy).toHaveBeenCalledTimes(4);
  });

  it("routes item breakdown to /cloudCost and shapes item graph/table/totals", async () => {
    const getSpy = vi.spyOn(client, "get").mockResolvedValue({
      data: {
        data: {
          sets: [
            {
              window: { start: "2026-12-10T00:00:00Z", end: "2026-12-11T00:00:00Z" },
              cloudCosts: {
                "aws/ec2/i-1": {
                  properties: { providerID: "i-1" },
                  netCost: { cost: 20, kubernetesPercent: 0.5 },
                  listCost: { cost: 30, kubernetesPercent: 0.5 },
                  amortizedNetCost: { cost: 22, kubernetesPercent: 0.5 },
                },
              },
            },
          ],
        },
      },
    });

    const result = await CloudCostService.fetchCloudCostData(
      "7d",
      "item",
      "ListCost",
      [],
      "day",
    );
    expect(getSpy).toHaveBeenCalledWith("/cloudCost", {
      params: { window: "7d", costMetric: "ListCost", filter: "" },
    });
    expect(result.tableTotal.cost).toBe(30);
  });

  it("fetches item day totals and returns [] for non-item aggregates", async () => {
    expect(
      await CloudCostDayTotalsService.fetchCloudCostData("7d", "provider", "AmortizedNetCost", []),
    ).toEqual([]);

    vi.spyOn(client, "get").mockResolvedValue({
      data: {
        data: {
          sets: [
            {
              window: { start: "2026-12-09T00:00:00Z" },
              cloudCosts: {
                a: { invoicedCost: { cost: 11 } },
                b: { invoicedCost: { cost: 4 } },
              },
            },
          ],
        },
      },
    });

    const totals = await CloudCostDayTotalsService.fetchCloudCostData(
      "7d",
      "item",
      "InvoicedCost",
      [{ property: "providerID", value: "i-1" }],
    );
    expect(totals).toEqual({
      data: [{ date: "2026-12-09T00:00:00Z", cost: 15 }],
    });
  });

  // Known product regression (CL-04):
  // costMetricToPropName omits AmortizedCost so CloudCostDayTotalsService silently
  // falls back to amortizedNetCost instead of reading amortizedCost.
  it.fails("CL-04 regression: CloudCostDayTotalsService reads amortizedCost when AmortizedCost is selected", async () => {
    vi.spyOn(client, "get").mockResolvedValueOnce({
      data: {
        data: {
          sets: [
            {
              window: { start: "2026-12-10T00:00:00Z" },
              cloudCosts: {
                a: {
                  amortizedNetCost: { cost: 9 },
                  amortizedCost: { cost: 14 },
                },
              },
            },
          ],
        },
      },
    });
    const res = await CloudCostDayTotalsService.fetchCloudCostData(
      "7d",
      "item",
      "AmortizedCost",
      [],
    );
    expect(res).toEqual({
      data: [{ date: "2026-12-10T00:00:00Z", cost: 14 }],
    });
  });

  it("coalesces concurrent CloudCostService calls and normalizes multi-filter order and null filters", async () => {
    let resolveFn!: (v: unknown) => void;
    const pending = new Promise((r) => {
      resolveFn = r;
    });
    const getSpy = vi.spyOn(client, "get").mockReturnValue(pending as never);

    const p1 = CloudCostService.fetchCloudCostData(
      "14d",
      "service",
      "ListCost",
      [
        { property: "service", value: "S3" },
        { property: "service", value: "EC2" },
        { property: "provider", value: "AWS" },
      ],
    );
    const p2 = CloudCostService.fetchCloudCostData(
      "14d",
      "service",
      "ListCost",
      [
        { property: "provider", value: "AWS" },
        { property: "service", value: "EC2" },
        { property: "service", value: "S3" },
      ],
    );
    // 4 calls for the single coalesced batch, not 8
    expect(getSpy).toHaveBeenCalledTimes(4);
    resolveFn({ data: { data: [] } });
    await Promise.all([p1, p2]);

    // Null filters fallback
    getSpy.mockResolvedValue({ data: { data: [] } });
    const nullRes = await CloudCostService.fetchCloudCostData(
      "48h",
      "category",
      "AmortizedNetCost",
      null as unknown as { property: string; value: string }[],
    );
    expect(nullRes.tableTotal).toBeNull();
  });
});
