import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  bytesToString,
  checkCustomWindow,
  cumulativeToTotals,
  formatSampleItemsForGraph,
  parseFilters,
  parseFiltersFromUrl,
  rangeToCumulative,
  toCurrency,
  toVerboseTimeRange,
} from "./legacy-util";

// Intent: AW-05, AW-08, CL-04, CL-06, ST-04 financial arithmetic
// ($41/$32/$38/$29 worked example), efficiency weighting, filter escaping,
// currency formatting, and cloud item shaping.
describe("legacy-util", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-03-15T12:00:00.000Z"));
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("accumulates the $41/$32/$38/$29 worked allocation example and weighted efficiencies", () => {
    // Two completed UTC days matching the approved plan's worked arithmetic:
    // apps: 10+12=22, batch: 3+4=7, __idle__: 4+5=9, __unallocated__: 2+1=3 -> $41 total
    // Components: CPU 19, GPU 2, RAM 12, PV 5, network/shared 3 -> $41
    const day1 = {
      apps: {
        name: "apps",
        minutes: 60,
        cpuCost: 5,
        gpuCost: 1,
        ramCost: 3,
        pvCost: 1,
        networkCost: 0,
        sharedCost: 0,
        externalCost: 0,
        totalCost: 10,
        cpuCoreUsageAverage: 2,
        cpuCoreRequestAverage: 4,
        ramByteUsageAverage: 100,
        ramByteRequestAverage: 200,
      },
      batch: {
        name: "batch",
        minutes: 60,
        cpuCost: 1,
        gpuCost: 0,
        ramCost: 1,
        pvCost: 1,
        totalCost: 3,
        cpuCoreUsageAverage: 1,
        cpuCoreRequestAverage: 0, // positive usage at zero request -> 1.0 efficiency
        ramByteUsageAverage: 50,
        ramByteRequestAverage: 0,
      },
      __idle__: {
        name: "__idle__",
        minutes: 60,
        cpuCost: 2,
        ramCost: 2,
        totalCost: 4,
      },
      __unallocated__: {
        name: "__unallocated__",
        minutes: 60,
        cpuCost: 1,
        ramCost: 0,
        pvCost: 0,
        networkCost: 1,
        totalCost: 2,
      },
    };
    const day2 = {
      apps: {
        name: "apps",
        minutes: 60,
        cpuCost: 6,
        gpuCost: 1,
        ramCost: 3,
        pvCost: 1,
        sharedCost: 1,
        totalCost: 12,
        cpuCoreUsageAverage: 3,
        cpuCoreRequestAverage: 6,
        ramByteUsageAverage: 150,
        ramByteRequestAverage: 300,
      },
      batch: {
        name: "batch",
        minutes: 60,
        cpuCost: 1,
        ramCost: 1,
        pvCost: 2,
        totalCost: 4,
        cpuCoreUsageAverage: 1,
        cpuCoreRequestAverage: 0,
        ramByteUsageAverage: 50,
        ramByteRequestAverage: 0,
      },
      __idle__: {
        name: "__idle__",
        minutes: 60,
        cpuCost: 3,
        ramCost: 2,
        totalCost: 5,
      },
      __unallocated__: {
        name: "__unallocated__",
        minutes: 60,
        cpuCost: 0,
        ramCost: 0,
        networkCost: 1,
        totalCost: 1,
      },
    };

    expect(rangeToCumulative([], "namespace")).toBeNull();

    const cumulative = rangeToCumulative([day1, day2], "namespace")!;
    expect(cumulative.apps.totalCost).toBe(22);
    expect(cumulative.batch.totalCost).toBe(7);
    expect(cumulative.__idle__.totalCost).toBe(9);
    expect(cumulative.__unallocated__.totalCost).toBe(3);

    // apps: cpuUse=5, cpuReq=10 -> 0.5; ramUse=250, ramReq=500 -> 0.5; totalEff=0.5
    expect(cumulative.apps.cpuEfficiency).toBeCloseTo(0.5, 6);
    expect(cumulative.apps.ramEfficiency).toBeCloseTo(0.5, 6);
    expect(cumulative.apps.totalEfficiency).toBeCloseTo(0.5, 6);

    // batch: positive usage with zero request -> 1.0 efficiency
    expect(cumulative.batch.cpuEfficiency).toBe(1.0);
    expect(cumulative.batch.ramEfficiency).toBe(1.0);
    expect(cumulative.batch.totalEfficiency).toBe(1.0);

    // Totals with all rows ($41)
    const totalsAll = cumulativeToTotals(cumulative);
    expect(totalsAll.totalCost).toBe(41);
    expect(totalsAll.cpuCost).toBe(19);
    expect(totalsAll.gpuCost).toBe(2);
    expect(totalsAll.ramCost).toBe(12);
    expect(totalsAll.pvCost).toBe(5);
    expect(totalsAll.networkCost + totalsAll.sharedCost).toBe(3);

    // Without idle ($32)
    const { __idle__: _idle, ...noIdle } = cumulative;
    expect(cumulativeToTotals(noIdle).totalCost).toBe(32);

    // Without unallocated ($38)
    const { __unallocated__: _unalloc, ...noUnalloc } = cumulative;
    expect(cumulativeToTotals(noUnalloc).totalCost).toBe(38);

    // Without both ($29)
    const { __unallocated__: _u2, ...neither } = noIdle;
    expect(cumulativeToTotals(neither).totalCost).toBe(29);

    // Positive usage with zero request in cumulativeToTotals
    const zeroReqTotals = cumulativeToTotals({
      only: {
        cpuCost: 4,
        ramCost: 6,
        totalCost: 10,
        cpuReqCoreHrs: 0,
        cpuUseCoreHrs: 2,
        ramReqByteHrs: 0,
        ramUseByteHrs: 10,
      },
    });
    expect(zeroReqTotals.cpuEfficiency).toBe(1.0);
    expect(zeroReqTotals.ramEfficiency).toBe(1.0);
    expect(zeroReqTotals.totalEfficiency).toBe(1.0);
  });

  it("formats verbose time ranges for named windows and custom UTC windows", () => {
    expect(toVerboseTimeRange("today")).toBe("15 March 2026");
    expect(toVerboseTimeRange("yesterday")).toBe("14 March 2026");
    expect(toVerboseTimeRange("week")).toBe("15 March 2026 until now");
    expect(toVerboseTimeRange("month")).toBe("1 March 2026 until now");
    expect(toVerboseTimeRange("lastweek")).toBe("8 March 2026 through 14 March 2026");
    expect(toVerboseTimeRange("lastmonth")).toBe("1 February 2026 through 28 February 2026");
    expect(toVerboseTimeRange("6d")).toBe("9 March 2026 through now");
    expect(toVerboseTimeRange("29d")).toBe("14 February 2026 through now");
    expect(toVerboseTimeRange("59d")).toBe("15 January 2026 through now");
    expect(toVerboseTimeRange("89d")).toBe("16 December 2025 through now");
    expect(
      toVerboseTimeRange("2026-03-01T00:00:00Z,2026-03-01T23:59:59Z"),
    ).toBe("1 March 2026");
    expect(
      toVerboseTimeRange("2026-03-01T00:00:00Z,2026-03-05T23:59:59Z"),
    ).toBe("1 March 2026 through 5 March 2026");
    expect(toVerboseTimeRange("invalid")).toBeNull();
  });

  it("formats byte sizes across binary units and formats currencies with precision", () => {
    expect(bytesToString(512)).toBe("512 B");
    expect(bytesToString(2048)).toBe("2 KiB");
    expect(bytesToString(5 * 1024 ** 2)).toBe("5 MiB");
    expect(bytesToString(3.5 * 1024 ** 3)).toBe("3.5 GiB");
    expect(bytesToString(2 * 1024 ** 4)).toBe("2 TiB");

    expect(toCurrency(41.5, "USD")).toBe("$41.50");
    expect(toCurrency(41.5, "")).toBe("$41.50");
    expect(toCurrency(12.3456, "EUR", 3)).toBe("€12.346");
    expect(toCurrency(1000, "JPY", 0)).toBe("¥1,000");

    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(toCurrency("bad" as unknown as number)).toBe("");
    expect(warnSpy).toHaveBeenCalledOnce();
  });

  it("validates custom windows and round-trips escaped filter expressions", () => {
    expect(
      checkCustomWindow("2026-03-01T00:00:00Z,2026-03-02T23:59:59Z"),
    ).toBe(true);
    expect(checkCustomWindow("7d")).toBe(false);

    expect(parseFilters('namespace:"apps"')).toBe('namespace:"apps"');
    const serialized = parseFilters([
      { property: "cluster", value: "east" },
      { property: "cluster", value: "east" },
      { property: "namespace", value: 'team "alpha"' },
      { property: "pod", value: "   " },
    ]);
    expect(serialized).toBe('cluster:"east"+namespace:"team \\"alpha\\""');
    expect(parseFiltersFromUrl(serialized)).toEqual([
      { property: "cluster", value: "east" },
      { property: "namespace", value: 'team "alpha"' },
    ]);
    expect(parseFiltersFromUrl("")).toEqual([]);
    expect(parseFiltersFromUrl("malformed")).toEqual([]);
  });

  it("shapes raw cloudCost items for table rows and totals under the selected metric", () => {
    const shaped = formatSampleItemsForGraph({
      costMetric: "ListCost",
      data: {
        sets: [
          {
            window: {
              start: "2026-12-09T00:00:00Z",
              end: "2026-12-10T00:00:00Z",
            },
            cloudCosts: {
              "aws/ec2/i-1": {
                properties: {
                  providerID: "i-1",
                  labels: { name: "web-1" },
                },
                netCost: { cost: 10, kubernetesPercent: 0.5 },
                listCost: { cost: 15, kubernetesPercent: 0.6 },
                amortizedNetCost: { cost: 12, kubernetesPercent: 0.5 },
              },
              "aws/s3/b-1": {
                properties: { providerID: "b-1" },
                netCost: { cost: 25, kubernetesPercent: 0 },
                listCost: { cost: 30, kubernetesPercent: 0 },
                amortizedNetCost: { cost: 26, kubernetesPercent: 0 },
              },
            },
          },
        ],
      },
    });

    // Sorted descending by selected metric (ListCost: 30 then 15)
    expect(shaped.tableRows.map((r) => [r.name, r.cost])).toEqual([
      ["aws/s3/b-1", 30],
      ["aws/ec2/i-1", 15],
    ]);
    expect(shaped.tableTotal.cost).toBe(45);
    expect(shaped.tableTotal.kubernetesCost).toBeCloseTo(9, 6);

    // Default metric fallback (AmortizedNetCost)
    const fallback = formatSampleItemsForGraph({
      data: {
        sets: [
          {
            window: { start: "2026-12-09T00:00:00Z", end: "2026-12-10T00:00:00Z" },
            cloudCosts: {
              a: {
                properties: { providerID: "p1" },
                netCost: { cost: 1, kubernetesPercent: 0 },
                amortizedNetCost: { cost: 7, kubernetesPercent: 0.5 },
              },
            },
          },
        ],
      },
    });
    expect(fallback.tableTotal.cost).toBe(7);
  });

  // Known product regression (CL-04, upstream PR #315):
  // formatSampleItemsForGraph hardcodes item.netCost.cost in graphData instead of
  // reading the selected costMetric property (e.g. listCost.cost under ListCost).
  it.fails("CL-04 regression (PR #315): graphData uses the selected ListCost metric rather than netCost", () => {
    const shaped = formatSampleItemsForGraph({
      costMetric: "ListCost",
      data: {
        sets: [
          {
            window: {
              start: "2026-12-09T00:00:00Z",
              end: "2026-12-10T00:00:00Z",
            },
            cloudCosts: {
              "aws/ec2/i-1": {
                properties: { providerID: "i-1" },
                netCost: { cost: 10, kubernetesPercent: 0.5 },
                listCost: { cost: 15, kubernetesPercent: 0.6 },
                amortizedNetCost: { cost: 12, kubernetesPercent: 0.5 },
              },
            },
          },
        ],
      },
    });

    expect(shaped.graphData[0].items).toEqual([{ name: "aws/ec2/i-1", value: 15 }]);
  });
});
