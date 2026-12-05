import { describe, expect, it } from "vitest";
import {
  cumulativeToTotals,
  gpuEfficiency,
  rangeToCumulative,
} from "~/lib/legacy-util";

// alloc builds an allocation as returned by /allocation. Passing null for
// usage leaves out GPU usage data, as when the DCGM exporter is missing.
function alloc(
  name: string,
  opts: {
    minutes?: number;
    gpuCost?: number;
    gpuCostAdjustment?: number;
    gpuHours?: number;
    request?: number | null;
    usage?: number | null;
  } = {},
) {
  const {
    minutes = 60,
    gpuCost = 0,
    gpuCostAdjustment = 0,
    gpuHours = 0,
  } = opts;
  const a: Record<string, unknown> = {
    name,
    minutes,
    gpuCost,
    gpuCostAdjustment,
    gpuHours,
    totalCost: gpuCost,
  };
  if (opts.usage !== undefined || opts.request !== undefined) {
    a.gpuAllocation = {
      gpuRequestAverage: opts.request ?? null,
      gpuUsageAverage: opts.usage ?? null,
    };
  }
  return a;
}

describe("gpuEfficiency", () => {
  it("is usage over request", () => {
    expect(gpuEfficiency(4, 1, 10)).toBe(0.25);
  });
  it("is 0 for a requested GPU with no usage", () => {
    expect(gpuEfficiency(4, 0, 10)).toBe(0);
  });
  it("is 1 with usage and cost but no request", () => {
    expect(gpuEfficiency(0, 2, 10)).toBe(1);
  });
  it("is 0 with no request, usage or cost", () => {
    expect(gpuEfficiency(0, 0, 0)).toBe(0);
    expect(gpuEfficiency(0, 2, 0)).toBe(0);
  });
});

describe("rangeToCumulative GPU efficiency", () => {
  it("uses request and usage for a single window", () => {
    const result = rangeToCumulative(
      [{ a: alloc("a", { gpuCost: 10, gpuHours: 2, request: 2, usage: 0.5 }) }],
      "namespace",
    )!;
    expect(result.a.gpuEfficiency).toBe(0.25);
    expect(result.a.gpuHours).toBe(2);
  });

  it("is null without usage data", () => {
    const result = rangeToCumulative(
      [
        { a: alloc("a", { gpuCost: 10, gpuHours: 1 }) },
        {
          a: alloc("a", { gpuCost: 10, gpuHours: 1, request: 1, usage: null }),
        },
      ],
      "namespace",
    )!;
    expect(result.a.gpuEfficiency).toBeNull();
    expect(result.a.gpuHours).toBe(2);
  });

  it("weights windows by their duration", () => {
    const result = rangeToCumulative(
      [
        { a: alloc("a", { minutes: 60, gpuCost: 5, request: 1, usage: 1 }) },
        { a: alloc("a", { minutes: 180, gpuCost: 15, request: 1, usage: 0 }) },
      ],
      "namespace",
    )!;
    // 1 GPU-hour used out of 4 requested.
    expect(result.a.gpuEfficiency).toBe(0.25);
  });

  it("ignores windows without usage data", () => {
    const result = rangeToCumulative(
      [
        { a: alloc("a", { gpuCost: 10, request: 1 }) },
        { a: alloc("a", { gpuCost: 10, request: 1, usage: 0.5 }) },
      ],
      "namespace",
    )!;
    expect(result.a.gpuEfficiency).toBe(0.5);
  });

  it("is 0 for an idle requested GPU", () => {
    const result = rangeToCumulative(
      [{ a: alloc("a", { gpuCost: 10, request: 1, usage: 0 }) }],
      "namespace",
    )!;
    expect(result.a.gpuEfficiency).toBe(0);
  });

  it("uses cost including adjustments when there is no request", () => {
    const opts = { gpuCost: 10, request: 0, usage: 1 };
    const adjustedToZero = rangeToCumulative(
      [{ a: alloc("a", { ...opts, gpuCostAdjustment: -10 }) }],
      "namespace",
    )!;
    expect(adjustedToZero.a.gpuEfficiency).toBe(0);
    // The cost column itself is unchanged.
    expect(adjustedToZero.a.gpuCost).toBe(10);
    expect(cumulativeToTotals(adjustedToZero).gpuEfficiency).toBe(0);

    const unadjusted = rangeToCumulative(
      [{ a: alloc("a", opts) }],
      "namespace",
    )!;
    expect(unadjusted.a.gpuEfficiency).toBe(1);
  });

  it("is null for rows without GPUs", () => {
    const result = rangeToCumulative([{ a: alloc("a") }], "namespace")!;
    expect(result.a.gpuEfficiency).toBeNull();
    expect(result.a.gpuHours).toBe(0);
  });
});

describe("cumulativeToTotals GPU efficiency", () => {
  it("combines rows with usage data and skips idle", () => {
    const cumulative = rangeToCumulative(
      [
        {
          a: alloc("a", { gpuCost: 10, gpuHours: 1, request: 1, usage: 1 }),
          b: alloc("b", { gpuCost: 30, gpuHours: 3, request: 3, usage: 0 }),
          c: alloc("c", { gpuCost: 10, gpuHours: 1 }),
          __idle__: alloc("__idle__", { gpuCost: 50, request: 4, usage: 0 }),
        },
      ],
      "namespace",
    )!;
    const totals = cumulativeToTotals(cumulative);
    // a and b: 1 of 4 requested GPU-hours used. c has no data; idle is skipped.
    expect(totals.gpuEfficiency).toBe(0.25);
    expect(totals.gpuHours).toBe(5);
    expect(totals.gpuCost).toBe(100);
  });

  it("is null when no row has usage data", () => {
    const cumulative = rangeToCumulative(
      [{ a: alloc("a", { gpuCost: 10, gpuHours: 1 }) }],
      "namespace",
    )!;
    expect(cumulativeToTotals(cumulative).gpuEfficiency).toBeNull();
  });
});
