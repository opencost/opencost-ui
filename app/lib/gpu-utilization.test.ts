import { describe, expect, it } from "vitest";
import {
  DCGM_EXPORTER_HINT,
  GPU_MISSING_VALUE,
  GPU_SORT_DIRECTION_OPTIONS,
  GPU_SORT_OPTIONS,
  allocationGroupKey,
  buildGpuUtilization,
  computeGpuEfficiency,
  extractAllocationSets,
  formatGpuCount,
  formatGpuHours,
  formatGpuPercent,
  hasGpuWorkload,
  isIdleAllocationName,
  readFiniteNumber,
  readGpuRequestAverage,
  readGpuUsageAverage,
  readGpuUsageMax,
  sortGpuRows,
  summarizeGpuUtilization,
  type GpuAllocationLike,
  type GpuUtilizationRow,
} from "./gpu-utilization";

function alloc(partial: GpuAllocationLike): GpuAllocationLike {
  return {
    minutes: 60,
    gpuCost: 0,
    gpuHours: 0,
    gpuCount: 0,
    ...partial,
  };
}

function row(partial: Partial<GpuUtilizationRow> & { name: string }): GpuUtilizationRow {
  return {
    gpuCost: 0,
    gpuHours: 0,
    gpuCount: 0,
    gpuUsageAverage: null,
    gpuUsageMax: null,
    gpuRequestAverage: null,
    gpuEfficiency: null,
    hasUsageData: false,
    ...partial,
  };
}

describe("read helpers", () => {
  it("keeps genuine zero and treats nullish values as missing", () => {
    expect(readFiniteNumber(0)).toBe(0);
    expect(readFiniteNumber(0.42)).toBe(0.42);
    expect(readFiniteNumber(null)).toBeNull();
    expect(readFiniteNumber(undefined)).toBeNull();
    expect(readFiniteNumber(Number.NaN)).toBeNull();
    expect(readFiniteNumber("0")).toBeNull();
  });

  it("reads nested DCGM fields and top-level fallbacks", () => {
    expect(
      readGpuUsageAverage(
        alloc({ gpuAllocation: { gpuUsageAverage: 0.4 }, gpuUsageAverage: 0.9 }),
      ),
    ).toBe(0.4);
    expect(readGpuUsageAverage(alloc({ gpuUsageAverage: 0 }))).toBe(0);
    expect(readGpuUsageAverage(alloc({ gpuAllocation: { gpuUsageAverage: null } }))).toBeNull();
    expect(readGpuRequestAverage(alloc({ gpuAllocation: { gpuRequestAverage: 1 } }))).toBe(1);
    expect(readGpuUsageMax(alloc({ rawAllocationOnly: { gpuUsageMax: 0.8 } }))).toBe(0.8);
    expect(readGpuUsageMax(alloc({ gpuUsageMax: 0.55 }))).toBe(0.55);
    expect(readGpuUsageMax(alloc({}))).toBeNull();
  });

  it("detects idle names and GPU workloads", () => {
    expect(isIdleAllocationName("__idle__")).toBe(true);
    expect(isIdleAllocationName("team-a")).toBe(false);
    expect(hasGpuWorkload(alloc({ gpuCost: 1 }))).toBe(true);
    expect(hasGpuWorkload(alloc({ gpuHours: 2 }))).toBe(true);
    expect(hasGpuWorkload(alloc({ gpuCount: 1 }))).toBe(true);
    expect(hasGpuWorkload(alloc({ gpuCost: 0, gpuHours: 0, gpuCount: 0 }))).toBe(false);
  });
});

describe("computeGpuEfficiency", () => {
  it("returns null when DCGM usage is missing", () => {
    expect(
      computeGpuEfficiency({
        gpuUsageAverage: null,
        gpuRequestAverage: 1,
        gpuCost: 10,
      }),
    ).toBeNull();
  });

  it("uses usage over request when both are positive", () => {
    expect(
      computeGpuEfficiency({
        gpuUsageAverage: 0.25,
        gpuRequestAverage: 1,
        gpuCost: 10,
      }),
    ).toBe(0.25);
  });

  it("treats genuine 0% usage as 0 efficiency", () => {
    expect(
      computeGpuEfficiency({
        gpuUsageAverage: 0,
        gpuRequestAverage: 1,
        gpuCost: 10,
      }),
    ).toBe(0);
  });

  it("returns 100% when there is usage and cost but no request", () => {
    expect(
      computeGpuEfficiency({
        gpuUsageAverage: 0.4,
        gpuRequestAverage: 0,
        gpuCost: 8,
      }),
    ).toBe(1);
  });
});

describe("extractAllocationSets", () => {
  const set = { train: alloc({ name: "train", gpuCost: 4 }) };

  it("unwraps envelopes, ranges, cumulative objects, and arrays", () => {
    expect(extractAllocationSets({ data: [set] })).toEqual([set]);
    expect(extractAllocationSets([set, null, set])).toEqual([set, set]);
    expect(extractAllocationSets(set)).toEqual([set]);
    expect(extractAllocationSets({ data: set })).toEqual([set]);
    expect(extractAllocationSets([alloc({ name: "train", gpuCost: 4 })])).toEqual([
      [alloc({ name: "train", gpuCost: 4 })],
    ]);
    expect(extractAllocationSets(null)).toEqual([]);
    expect(extractAllocationSets({ data: [] })).toEqual([]);
  });
});

describe("allocationGroupKey", () => {
  it("groups by property, label, and controller kind", () => {
    const item = alloc({
      name: "trainer",
      properties: {
        namespace: "ml",
        controller: "trainer",
        controllerKind: "deployment",
        labels: { app: "llm" },
      },
    });
    expect(allocationGroupKey(item, "namespace")).toBe("ml");
    expect(allocationGroupKey(item, "label:app")).toBe("llm");
    expect(allocationGroupKey(item, "deployment")).toBe("trainer");
    expect(allocationGroupKey(item, "controller")).toBe("deployment:trainer");
    expect(allocationGroupKey(item, "statefulset")).toBeNull();
    expect(
      allocationGroupKey(alloc({ name: "job:trainer" }), "controller"),
    ).toBe("job:trainer");
    expect(
      allocationGroupKey(
        alloc({ name: "svc", properties: { services: ["frontend"] } }),
        "service",
      ),
    ).toBe("frontend");
    expect(allocationGroupKey(alloc({ name: "fallback" }), "namespace")).toBe("fallback");
    expect(allocationGroupKey(alloc({ name: "ml/trainer" }), "namespace")).toBe("ml");
    expect(allocationGroupKey(alloc({ name: "plain" }))).toBe("plain");
  });
});

describe("buildGpuUtilization", () => {
  it("aggregates a cumulative allocation set and skips CPU-only rows", () => {
    const result = buildGpuUtilization({
      data: [
        {
          train: alloc({
            name: "train",
            gpuCost: 12,
            gpuHours: 24,
            gpuCount: 1,
            minutes: 1440,
            gpuAllocation: { gpuUsageAverage: 0.5, gpuRequestAverage: 1 },
            rawAllocationOnly: { gpuUsageMax: 0.9 },
          }),
          web: alloc({ name: "web", gpuCost: 0, gpuHours: 0, gpuCount: 0 }),
        },
      ],
    });

    expect(result.rows).toHaveLength(1);
    expect(result.rows[0]).toMatchObject({
      name: "train",
      gpuCost: 12,
      gpuHours: 24,
      gpuUsageAverage: 0.5,
      gpuUsageMax: 0.9,
      gpuEfficiency: 0.5,
      hasUsageData: true,
    });
    expect(result.summary.totalGpuCost).toBe(12);
    expect(result.summary.averageEfficiency).toBe(0.5);
    expect(result.summary.peakUsage).toBe(0.9);
  });

  it("combines multi-window rows with minutes-weighted usage and peak max", () => {
    const result = buildGpuUtilization([
      {
        train: alloc({
          name: "train",
          minutes: 60,
          gpuCost: 4,
          gpuHours: 1,
          gpuAllocation: { gpuUsageAverage: 0.2, gpuRequestAverage: 1 },
          rawAllocationOnly: { gpuUsageMax: 0.4 },
        }),
      },
      {
        train: alloc({
          name: "train",
          minutes: 180,
          gpuCost: 6,
          gpuHours: 3,
          gpuAllocation: { gpuUsageAverage: 0.6, gpuRequestAverage: 1 },
          rawAllocationOnly: { gpuUsageMax: 0.95 },
        }),
      },
    ]);

    expect(result.rows[0].gpuCost).toBe(10);
    expect(result.rows[0].gpuHours).toBe(4);
    expect(result.rows[0].gpuUsageAverage).toBeCloseTo((0.2 * 60 + 0.6 * 180) / 240);
    expect(result.rows[0].gpuUsageMax).toBe(0.95);
    expect(result.rows[0].gpuEfficiency).toBeCloseTo(0.5);
  });

  it("does not treat a window without DCGM data as 0% usage", () => {
    const result = buildGpuUtilization([
      {
        train: alloc({
          name: "train",
          minutes: 60,
          gpuCost: 4,
          gpuHours: 1,
          gpuAllocation: { gpuUsageAverage: null, gpuRequestAverage: 1 },
          gpuEfficiency: 0,
        }),
      },
      {
        train: alloc({
          name: "train",
          minutes: 60,
          gpuCost: 4,
          gpuHours: 1,
          gpuAllocation: { gpuUsageAverage: 0.8, gpuRequestAverage: 1 },
        }),
      },
    ]);

    expect(result.rows[0].gpuUsageAverage).toBe(0.8);
    expect(result.rows[0].hasUsageData).toBe(true);
    expect(result.rows[0].gpuEfficiency).toBe(0.8);
  });

  it("ignores request averages from windows that have no usage telemetry", () => {
    const result = buildGpuUtilization([
      {
        train: alloc({
          name: "train",
          minutes: 60,
          gpuCost: 4,
          gpuHours: 1,
          gpuAllocation: { gpuUsageAverage: null, gpuRequestAverage: 4 },
        }),
      },
      {
        train: alloc({
          name: "train",
          minutes: 60,
          gpuCost: 4,
          gpuHours: 1,
          gpuAllocation: { gpuUsageAverage: 0.8, gpuRequestAverage: 1 },
        }),
      },
    ]);

    expect(result.rows[0].gpuUsageAverage).toBe(0.8);
    expect(result.rows[0].gpuRequestAverage).toBe(1);
    expect(result.rows[0].gpuEfficiency).toBeCloseTo(0.8);
  });

  it("keeps Deployment and Job controllers with the same name as separate rows", () => {
    const result = buildGpuUtilization(
      {
        data: [
          {
            "deployment:trainer/main": alloc({
              name: "deployment:trainer/main",
              gpuCost: 4,
              gpuHours: 1,
              properties: {
                controller: "trainer",
                controllerKind: "deployment",
                container: "main",
              },
            }),
            "job:trainer/main": alloc({
              name: "job:trainer/main",
              gpuCost: 6,
              gpuHours: 1,
              properties: {
                controller: "trainer",
                controllerKind: "job",
                container: "main",
              },
            }),
          },
        ],
      },
      { groupBy: "controller" },
    );

    expect(result.rows.map((r) => r.name).sort()).toEqual([
      "deployment:trainer",
      "job:trainer",
    ]);
    expect(result.rows.find((r) => r.name === "deployment:trainer")?.gpuCost).toBe(4);
    expect(result.rows.find((r) => r.name === "job:trainer")?.gpuCost).toBe(6);
  });

  it("counts concurrent GPUs from window duration rather than summed allocation minutes", () => {
    const window = {
      start: "2026-10-01T00:00:00Z",
      end: "2026-10-01T01:00:00Z",
    };
    const result = buildGpuUtilization({
      data: [
        {
          a: alloc({
            name: "train",
            minutes: 60,
            gpuCost: 2,
            gpuHours: 1,
            gpuCount: 1,
            window,
          }),
          b: alloc({
            name: "train",
            minutes: 60,
            gpuCost: 2,
            gpuHours: 1,
            gpuCount: 1,
            window,
          }),
        },
      ],
    });

    expect(result.rows[0].gpuHours).toBe(2);
    expect(result.rows[0].gpuCount).toBeCloseTo(2);
  });

  it("averages GPU count over partial runtime and windows where the workload is absent", () => {
    const day1 = {
      start: "2026-10-01T00:00:00Z",
      end: "2026-10-01T01:00:00Z",
    };
    const day2 = {
      start: "2026-10-02T00:00:00Z",
      end: "2026-10-02T01:00:00Z",
    };
    const result = buildGpuUtilization([
      {
        train: alloc({
          name: "train",
          minutes: 30,
          gpuCost: 1,
          gpuHours: 0.5,
          gpuCount: 1,
          window: day1,
        }),
      },
      {
        other: alloc({
          name: "other",
          minutes: 60,
          gpuCost: 1,
          gpuHours: 1,
          gpuCount: 1,
          window: day2,
        }),
      },
    ]);

    const train = result.rows.find((r) => r.name === "train");
    expect(train?.gpuHours).toBe(0.5);
    // 0.5 GPU-hours over 2 elapsed hours.
    expect(train?.gpuCount).toBeCloseTo(0.25);
  });

  it("keeps genuine 0% usage distinct from missing telemetry", () => {
    const idleGpu = buildGpuUtilization({
      data: [
        {
          idlejob: alloc({
            name: "idlejob",
            gpuCost: 5,
            gpuHours: 2,
            gpuAllocation: { gpuUsageAverage: 0, gpuRequestAverage: 1 },
            gpuEfficiency: 0,
          }),
        },
      ],
    });
    expect(idleGpu.rows[0].gpuUsageAverage).toBe(0);
    expect(idleGpu.rows[0].gpuEfficiency).toBe(0);
    expect(idleGpu.rows[0].hasUsageData).toBe(true);

    const missing = buildGpuUtilization({
      data: [
        {
          mystery: alloc({
            name: "mystery",
            gpuCost: 5,
            gpuHours: 2,
            gpuAllocation: { gpuUsageAverage: null },
            gpuEfficiency: 0,
          }),
        },
      ],
    });
    expect(missing.rows[0].gpuUsageAverage).toBeNull();
    expect(missing.rows[0].gpuEfficiency).toBeNull();
    expect(missing.rows[0].hasUsageData).toBe(false);
    expect(missing.summary.hasAnyUsageData).toBe(false);
    expect(missing.summary.averageEfficiency).toBeNull();
  });

  it("separates __idle__ from workload rows and includes idle GPU cost in totals", () => {
    const result = buildGpuUtilization({
      data: [
        {
          train: alloc({
            name: "train",
            gpuCost: 10,
            gpuHours: 4,
            gpuAllocation: { gpuUsageAverage: 0.5, gpuRequestAverage: 1 },
          }),
          __idle__: alloc({
            name: "__idle__",
            gpuCost: 3,
            gpuHours: 2,
            gpuCount: 1,
          }),
        },
      ],
    });

    expect(result.rows.map((r) => r.name)).toEqual(["train"]);
    expect(result.idle?.gpuCost).toBe(3);
    expect(result.summary.idleGpuCost).toBe(3);
    expect(result.summary.totalGpuCost).toBe(13);
    expect(result.summary.totalGpuHours).toBe(6);
  });

  it("regroups container allocations and preserves peak usage", () => {
    const result = buildGpuUtilization(
      {
        data: [
          {
            "ml/train/a": alloc({
              name: "ml/train/a",
              gpuCost: 4,
              gpuHours: 1,
              minutes: 60,
              properties: { namespace: "ml" },
              gpuAllocation: { gpuUsageAverage: 0.2, gpuRequestAverage: 1 },
              rawAllocationOnly: { gpuUsageMax: 0.3 },
            }),
            "ml/train/b": alloc({
              name: "ml/train/b",
              gpuCost: 6,
              gpuHours: 1,
              minutes: 60,
              properties: { namespace: "ml" },
              gpuAllocation: { gpuUsageAverage: 0.8, gpuRequestAverage: 1 },
              rawAllocationOnly: { gpuUsageMax: 0.95 },
            }),
          },
        ],
      },
      { groupBy: "namespace" },
    );

    expect(result.rows).toHaveLength(1);
    expect(result.rows[0].name).toBe("ml");
    expect(result.rows[0].gpuCost).toBe(10);
    expect(result.rows[0].gpuUsageAverage).toBeCloseTo(0.5);
    expect(result.rows[0].gpuUsageMax).toBe(0.95);
  });

  it("sorts by cost, efficiency, and peak usage with missing values last", () => {
    const response = {
      data: [
        {
          cheap: alloc({
            name: "cheap",
            gpuCost: 2,
            gpuHours: 1,
            gpuAllocation: { gpuUsageAverage: 0.9, gpuRequestAverage: 1 },
            rawAllocationOnly: { gpuUsageMax: 0.95 },
          }),
          pricey: alloc({
            name: "pricey",
            gpuCost: 20,
            gpuHours: 4,
            gpuAllocation: { gpuUsageAverage: 0.1, gpuRequestAverage: 1 },
            rawAllocationOnly: { gpuUsageMax: 0.2 },
          }),
          unknown: alloc({
            name: "unknown",
            gpuCost: 8,
            gpuHours: 2,
            gpuAllocation: { gpuUsageAverage: null },
          }),
        },
      ],
    };

    expect(buildGpuUtilization(response, { sortBy: "gpuCost" }).rows.map((r) => r.name)).toEqual([
      "pricey",
      "unknown",
      "cheap",
    ]);
    expect(
      buildGpuUtilization(response, { sortBy: "gpuEfficiency", direction: "desc" }).rows.map(
        (r) => r.name,
      ),
    ).toEqual(["cheap", "pricey", "unknown"]);
    expect(
      buildGpuUtilization(response, { sortBy: "gpuUsageMax", direction: "asc" }).rows.map(
        (r) => r.name,
      ),
    ).toEqual(["pricey", "cheap", "unknown"]);
  });
});

describe("sortGpuRows and summarizeGpuUtilization", () => {
  it("averages efficiency only across rows with DCGM data", () => {
    const rows = [
      row({ name: "a", gpuCost: 4, gpuEfficiency: 0.2, hasUsageData: true, gpuUsageAverage: 0.2 }),
      row({ name: "b", gpuCost: 6, gpuEfficiency: 0.8, hasUsageData: true, gpuUsageAverage: 0.8 }),
      row({ name: "c", gpuCost: 9 }),
    ];
    const summary = summarizeGpuUtilization(rows);
    expect(summary.averageEfficiency).toBeCloseTo(0.5);
    expect(summary.rowsWithUsage).toBe(2);
    expect(summary.rowsWithoutUsage).toBe(1);
    expect(summary.peakUsage).toBeNull();
    expect(sortGpuRows(rows, "gpuCost", "asc").map((r) => r.name)).toEqual(["a", "b", "c"]);
  });
});

describe("formatters and option lists", () => {
  it("renders missing telemetry as an em dash", () => {
    expect(formatGpuPercent(null)).toBe(GPU_MISSING_VALUE);
    expect(formatGpuPercent(0)).toBe("0.0%");
    expect(formatGpuPercent(0.256)).toBe("25.6%");
    expect(formatGpuHours(12.34)).toBe("12.3 h");
    expect(formatGpuCount(1)).toBe("1.00");
    expect(DCGM_EXPORTER_HINT).toMatch(/NVIDIA DCGM exporter/);
    expect(GPU_SORT_OPTIONS.map((o) => o.value)).toEqual([
      "gpuCost",
      "gpuEfficiency",
      "gpuUsageMax",
      "gpuUsageAverage",
      "gpuHours",
    ]);
    expect(GPU_SORT_DIRECTION_OPTIONS.map((o) => o.value)).toEqual(["desc", "asc"]);
  });
});
