import { afterEach, describe, expect, it, vi } from "vitest";
import AllocationService from "./allocation";
import AssetsService from "./assets";
import CloudCostService from "./cloud-cost";
import ExternalCostsService from "./external-costs";
import { runReport } from "./report-query";
import type { Report } from "~/types/report";

// Intent: AL-01..10, AS-09..13, CL-12..16, CC-01..06
// Report execution, worked $24/$22/$23/$21 arithmetic, null buckets, top-8+Other rollup,
// and all four report layers.
function makeReport(query: Report["query"]): Report {
  return {
    id: "r-1",
    name: "Test Report",
    description: "",
    tags: [],
    owner: "You",
    visibility: "public",
    favorite: false,
    query,
    createdAt: "2026-12-10T00:00:00Z",
    updatedAt: "2026-12-10T00:00:00Z",
  };
}

describe("services/report-query", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("reconciles the $24/$22/$23/$21 worked allocation example across idle and unallocated flags", async () => {
    // Worked example from approved plan:
    // Day 1: team-a (cpu 6, ram 4, total 13), team-b (cpu 2, ram 1, total 4), __idle__ (cpu 1, ram 1, total 2)
    // Day 2: team-a (cpu 5.5, ram 2.5, total 10), west/__unallocated__ (cpu 0.75, ram 0.25, total 1)
    // CPU+RAM totals: team-a=18, team-b=3, __idle__=2, west/__unallocated__=1 -> $24 all, $22 no-idle, $23 no-unalloc, $21 neither
    const day1WithIdle = {
      "team-a": { name: "team-a", cpuCost: 6, ramCost: 4, totalCost: 13, window: { start: "2026-12-10T00:00:00Z" } },
      "team-b": { name: "team-b", cpuCost: 2, ramCost: 1, totalCost: 4, window: { start: "2026-12-10T00:00:00Z" } },
      __idle__: { name: "__idle__", cpuCost: 1, ramCost: 1, totalCost: 2, window: { start: "2026-12-10T00:00:00Z" } },
    };
    const day1NoIdle = {
      "team-a": day1WithIdle["team-a"],
      "team-b": day1WithIdle["team-b"],
    };
    const day2 = {
      "team-a": { name: "team-a", cpuCost: 5.5, ramCost: 2.5, totalCost: 10, window: { start: "2026-12-11T00:00:00Z" } },
      "west/__unallocated__": {
        name: "west/__unallocated__",
        cpuCost: 0.75,
        ramCost: 0.25,
        totalCost: 1,
        window: { start: "2026-12-11T00:00:00Z" },
      },
    };

    vi.spyOn(AllocationService, "fetchAllocation").mockImplementation(
      async (_win, _agg, opts) => ({
        data: [opts.includeIdle ? day1WithIdle : day1NoIdle, day2],
      }),
    );

    const baseQuery = {
      layer: "allocation" as const,
      window: "2026-12-10T00:00:00Z,2026-12-11T23:59:59Z",
      accumulate: "day",
      measures: ["cpuCost", "ramCost"] as ("cpuCost" | "ramCost")[],
      groupings: ["namespace"],
      filters: [],
      currency: "USD",
      chartType: "bar" as const,
    };

    // Both on -> $24.00
    const all = await runReport(makeReport({ ...baseQuery, includeIdle: true, includeUnallocated: true }));
    expect(all.layer).toBe("allocation");
    if (all.layer === "allocation") {
      expect(all.totalValue).toBe(24);
      expect(all.totalDisplayValue).toBe("$24.00");
      expect(all.measureLabel).toBe("CPU Cost, RAM Cost");
      expect(all.rows.map((r) => [r.name, r.measureValue])).toEqual([
        ["team-a", 18],
        ["team-b", 3],
        ["__idle__", 2],
        ["west/__unallocated__", 1],
      ]);
    }

    // Idle off -> $22.00
    const noIdle = await runReport(makeReport({ ...baseQuery, includeIdle: false, includeUnallocated: true }));
    expect(noIdle.totalValue).toBe(22);

    // Unallocated off -> $23.00
    const noUnalloc = await runReport(makeReport({ ...baseQuery, includeIdle: true, includeUnallocated: false }));
    expect(noUnalloc.totalValue).toBe(23);

    // Both off -> $21.00
    const neither = await runReport(makeReport({ ...baseQuery, includeIdle: false, includeUnallocated: false }));
    expect(neither.totalValue).toBe(21);

    // Total Cost alone -> $30.00
    const totalOnly = await runReport(
      makeReport({ ...baseQuery, measures: ["totalCost"], includeIdle: true, includeUnallocated: true }),
    );
    expect(totalOnly.totalValue).toBe(30);
  });

  it("handles null buckets, array sets, top-8 + Other rollup, and all granularities", async () => {
    const tenGroups = Array.from({ length: 10 }, (_, i) => ({
      name: `ns-${i + 1}`,
      totalCost: (10 - i) * 10,
      start: "2026-12-10T00:00:00Z",
    }));

    vi.spyOn(AllocationService, "fetchAllocation").mockResolvedValue({
      data: [tenGroups, null, [{ name: "__unallocated__", totalCost: 5, window: { start: "" } }]],
    });

    const res = await runReport(
      makeReport({
        layer: "allocation",
        window: "2026-12-10T00:00:00Z,2026-12-12T23:59:59Z",
        accumulate: "day",
        includeIdle: true,
        includeUnallocated: false,
        measures: ["totalCost"],
        groupings: ["cluster", "namespace"],
        filters: [{ property: "cluster", value: "east" }],
        currency: "EUR",
        chartType: "stackedBar",
      }),
    );

    if (res.layer === "allocation") {
      expect(res.groupingLabel).toBe("Cluster, Namespace");
      expect(res.timeSeries.seriesKeys).toHaveLength(9); // top 8 + Other
      expect(res.timeSeries.seriesKeys[8]).toBe("Other");
      // ns-9 (20) + ns-10 (10) = 30 in Other
      expect(res.timeSeries.points[0].values.Other).toBe(30);
      // Null bucket derives approximate date label and has zero values
      expect(res.timeSeries.points[1].values["ns-1"]).toBe(0);
      expect(res.timeSeries.points[1].label).toContain("Dec");
    }

    // Exercise hour, week, month, quarter, all empty-bucket label derivation
    for (const acc of ["hour", "week", "month", "quarter", "all", "unknown"]) {
      vi.spyOn(AllocationService, "fetchAllocation").mockResolvedValueOnce({ data: [null, null] });
      const r = await runReport(
        makeReport({
          layer: "allocation",
          window: "2026-12-10T00:00:00Z,2026-12-12T23:59:59Z",
          accumulate: acc,
          includeIdle: true,
          includeUnallocated: true,
          measures: ["totalCost"],
          groupings: ["namespace"],
          filters: [],
          currency: "USD",
          chartType: "line",
        }),
      );
      if (r.layer === "allocation") {
        expect(r.timeSeries.points).toHaveLength(2);
      }
    }
  });

  it("runs Cloud Cost reports with top-8+Other timeSeries and combined tableTotal", async () => {
    const graphItems = Array.from({ length: 10 }, (_, i) => ({
      name: `svc-${i + 1}`,
      value: (10 - i) * 5,
    }));
    vi.spyOn(CloudCostService, "fetchCloudCostData").mockResolvedValue({
      tableRows: [
        { name: "aws-ec2", labelName: "EC2", cost: 100, kubernetesPercent: 0.426 },
        { name: "aws-s3", cost: 50, kubernetesPercent: 0 },
      ],
      tableTotal: { cost: 175 },
      graphData: [
        { start: "2026-12-10T00:00:00Z", items: graphItems },
        { end: "2026-12-11T00:00:00Z", items: [] },
      ],
    });

    const res = await runReport(
      makeReport({
        layer: "cloudCost",
        window: "2026-12-10T00:00:00Z,2026-12-11T23:59:59Z",
        aggregateBy: "service",
        accumulate: "day",
        costMetric: "AmortizedNetCost",
        filters: [],
        currency: "USD",
        chartType: "bar",
      }),
    );

    expect(res.layer).toBe("cloudCost");
    if (res.layer === "cloudCost") {
      expect(res.totalValue).toBe(175);
      expect(res.rows[0]).toMatchObject({ name: "EC2", cost: 100, kubernetesPercent: 42.6 });
      expect(res.timeSeries.seriesKeys).toHaveLength(9);
      expect(res.timeSeries.points[0].values.Other).toBe(15); // 10 + 5
    }
  });

  it("runs Infrastructure Assets reports and aggregates typeTotals descending by cost", async () => {
    vi.spyOn(AssetsService, "fetchAssets").mockResolvedValue([
      {
        id: "n1",
        name: "node-1",
        type: "Node",
        provider: "AWS",
        cluster: "east",
        region: "us-east-1",
        category: "Compute",
        cpuCores: 4,
        ramBytes: 8e9,
        cpuCoreHours: 96,
        cpuCost: 10,
        ramCost: 5,
        totalCost: 20,
        cpuUtilization: 50,
        ramUtilization: 60,
        carbonEmissions: 10,
        preemptible: false,
        lastModified: "2026-12-11",
      },
      {
        id: "d1",
        name: "disk-1",
        type: "Disk",
        provider: "AWS",
        cluster: "east",
        region: "us-east-1",
        category: "Storage",
        cpuCores: 0,
        ramBytes: 0,
        cpuCoreHours: 0,
        cpuCost: 0,
        ramCost: 0,
        totalCost: 35,
        cpuUtilization: null,
        ramUtilization: null,
        carbonEmissions: 17.5,
        preemptible: false,
        lastModified: "2026-12-11",
      },
    ]);

    const res = await runReport(
      makeReport({
        layer: "infraAssets",
        window: "2026-12-10T00:00:00Z,2026-12-11T23:59:59Z",
        aggregateBy: "assetType",
        accumulate: true,
        includeIdle: true,
        filters: [],
        currency: "USD",
        chartType: "pie",
      }),
    );

    expect(res.layer).toBe("infraAssets");
    if (res.layer === "infraAssets") {
      expect(res.totalValue).toBe(55);
      expect(res.totalCarbon).toBe(27.5);
      expect(res.typeTotals.map((t) => [t.type, t.totalCost])).toEqual([
        ["Disk", 35],
        ["Node", 20],
      ]);
    }
  });

  it("runs External Cost reports mapping aggregateBy to snake_case fields and top-8+Other", async () => {
    vi.spyOn(ExternalCostsService, "fetchExternalTableCosts").mockResolvedValue({
      totalCost: 90,
      customCosts: [
        { resource_name: "datadog-apm", cost_type: "billed", cost: 60 },
        { cost: 30 },
      ],
    });
    vi.spyOn(ExternalCostsService, "fetchExternalGraphCosts").mockResolvedValue({
      timeseries: [
        {
          window: { start: "2026-12-10T00:00:00Z" },
          customCosts: Array.from({ length: 10 }, (_, i) => ({
            resource_name: `ext-${i + 1}`,
            cost: 10 - i,
          })),
        },
      ],
    });

    const res = await runReport(
      makeReport({
        layer: "externalCost",
        window: "2026-12-10T00:00:00Z,2026-12-11T23:59:59Z",
        aggregateBy: "resourceName",
        costType: "blended",
        sortBy: "cost",
        sortDirection: "desc",
        filters: [],
        currency: "USD",
        chartType: "bar",
      }),
    );

    expect(res.layer).toBe("externalCost");
    if (res.layer === "externalCost") {
      expect(res.totalValue).toBe(90);
      expect(res.rows[0]).toMatchObject({ name: "datadog-apm", costType: "billed", cost: 60 });
      expect(res.rows[1]).toMatchObject({ name: "Unallocated", costType: "blended", cost: 30 });
      expect(res.timeSeries.seriesKeys).toHaveLength(9);
      expect(res.timeSeries.points[0].values.Other).toBe(3); // 2 + 1
    }
  });

  it("handles bare array responses, empty/missing fields, garbage epochs, and fallback totals across layers", async () => {
    // Allocation: bare array response, empty measures/groupings, empty string start, Point label, garbage 1970 date
    vi.spyOn(AllocationService, "fetchAllocation").mockResolvedValueOnce([
      [{ totalCost: 5, window: { start: "1970-01-01T00:00:00Z" } }],
      [{ name: "a", totalCost: 3, start: "   " }],
    ]);
    const allocRes = await runReport(
      makeReport({
        layer: "allocation",
        window: "7d",
        accumulate: "day",
        includeIdle: true,
        includeUnallocated: true,
        measures: [],
        groupings: [""],
        filters: [],
        currency: "USD",
        chartType: "bar",
      }),
    );
    expect(allocRes.totalValue).toBe(8);
    if (allocRes.layer === "allocation") {
      expect(allocRes.rows[0].name).toBe("Unknown");
      expect(allocRes.timeSeries.points[0].label).toBe("Period 1");
    }

    // Allocation: non-array response -> empty result
    vi.spyOn(AllocationService, "fetchAllocation").mockResolvedValueOnce({ unexpected: true });
    const emptyAlloc = await runReport(
      makeReport({
        layer: "allocation",
        window: "2026-12-10T00:00:00Z,2026-12-11T23:59:59Z",
        accumulate: "day",
        includeIdle: true,
        includeUnallocated: true,
        measures: ["totalCost"],
        groupings: ["namespace"],
        filters: [],
        currency: "USD",
        chartType: "table",
      }),
    );
    expect(emptyAlloc.totalValue).toBe(0);

    // Cloud Cost: fallback computedTotal, missing names, item.cost fallback, Point label, empty/missing graph
    vi.spyOn(CloudCostService, "fetchCloudCostData").mockResolvedValueOnce({
      tableRows: [{ cost: 12 }, {}],
      graphData: [
        { start: "Point A", items: [{ cost: 12 }] },
        { start: "   ", items: null },
      ],
    });
    const cloudRes = await runReport(
      makeReport({
        layer: "cloudCost",
        window: "7d",
        aggregateBy: "",
        accumulate: "day",
        costMetric: "ListCost",
        filters: [],
        currency: "USD",
        chartType: "bar",
      }),
    );
    expect(cloudRes.totalValue).toBe(12);
    if (cloudRes.layer === "cloudCost") {
      expect(cloudRes.rows[0].name).toBe("Unknown");
      expect(cloudRes.timeSeries.points[0].label).toBe("Point A");
      expect(cloudRes.timeSeries.points[1].label).toBe("Period 2");
    }

    // Cloud Cost: non-array tableRows/graphData
    vi.spyOn(CloudCostService, "fetchCloudCostData").mockResolvedValueOnce({});
    const emptyCloud = await runReport(
      makeReport({
        layer: "cloudCost",
        window: "7d",
        aggregateBy: "provider",
        accumulate: "day",
        costMetric: "ListCost",
        filters: [],
        currency: "USD",
        chartType: "bar",
      }),
    );
    expect(emptyCloud.totalValue).toBe(0);

    // External Cost: computedTotal fallback, unknown aggregateBy, missing window/customCosts
    vi.spyOn(ExternalCostsService, "fetchExternalTableCosts").mockResolvedValueOnce({
      customCosts: [{ customField: "x" }],
    });
    vi.spyOn(ExternalCostsService, "fetchExternalGraphCosts").mockResolvedValueOnce({
      timeseries: [
        { window: { end: "2026-12-11T00:00:00Z" }, customCosts: [{ customField: "x" }] },
        { window: { start: "   " }, customCosts: null },
      ],
    });
    const extRes = await runReport(
      makeReport({
        layer: "externalCost",
        window: "7d",
        aggregateBy: "customField",
        costType: "list",
        sortBy: "cost",
        sortDirection: "asc",
        filters: [],
        currency: "USD",
        chartType: "bar",
      }),
    );
    expect(extRes.totalValue).toBe(0);
    if (extRes.layer === "externalCost") {
      expect(extRes.timeSeries.points[1].label).toBe("Period 2");
    }

    // External Cost: empty/null payloads
    vi.spyOn(ExternalCostsService, "fetchExternalTableCosts").mockResolvedValueOnce(null);
    vi.spyOn(ExternalCostsService, "fetchExternalGraphCosts").mockResolvedValueOnce(null);
    const emptyExt = await runReport(
      makeReport({
        layer: "externalCost",
        window: "7d",
        aggregateBy: "domain",
        costType: "blended",
        sortBy: "cost",
        sortDirection: "desc",
        filters: [],
        currency: "USD",
        chartType: "bar",
      }),
    );
    expect(emptyExt.totalValue).toBe(0);
  });
});
