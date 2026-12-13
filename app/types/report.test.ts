import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  createDefaultReportQuery,
  mergeReportQuery,
  normalizeReportQuery,
  reportAccumulateLabel,
} from "./report";

// Intent: RP-05, RP-15, RP-17, AL-01, AS-09, CL-12, CC-01
// Report query defaults, compatibility normalization, and layer transitions.
describe("types/report", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-03-10T12:00:00.000Z"));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("maps accumulate option values to labels and falls back to raw value", () => {
    expect(reportAccumulateLabel("day")).toBe("Daily");
    expect(reportAccumulateLabel("weeknow")).toBe("Week (calendar)");
    expect(reportAccumulateLabel("all")).toBe("Whole window");
    expect(reportAccumulateLabel("custom-granularity")).toBe("custom-granularity");
  });

  it("creates layer-specific default queries anchored to yesterday UTC", () => {
    const yesterday = "2026-03-09T00:00:00Z,2026-03-09T23:59:59Z";
    expect(createDefaultReportQuery("allocation")).toMatchObject({
      layer: "allocation",
      window: yesterday,
      accumulate: "day",
      includeIdle: true,
      includeUnallocated: true,
      measures: ["totalCost"],
      groupings: ["namespace"],
      chartType: "bar",
    });
    expect(createDefaultReportQuery("cloudCost")).toMatchObject({
      layer: "cloudCost",
      window: yesterday,
      aggregateBy: "provider",
      costMetric: "AmortizedNetCost",
      accumulate: "day",
    });
    expect(createDefaultReportQuery("infraAssets")).toMatchObject({
      layer: "infraAssets",
      window: yesterday,
      aggregateBy: "assetType",
      accumulate: true,
      includeIdle: true,
    });
    expect(createDefaultReportQuery("externalCost")).toMatchObject({
      layer: "externalCost",
      window: yesterday,
      aggregateBy: "domain",
      costType: "blended",
      sortBy: "cost",
      sortDirection: "desc",
    });
  });

  it("normalizes allocation queries including legacy single measure and boolean accumulate", () => {
    const normalized = normalizeReportQuery({
      layer: "allocation",
      measure: "cpuCost",
      accumulate: true,
      includeIdle: false,
      includeUnallocated: false,
      groupings: ["cluster", "namespace", ""],
      filters: [
        { property: "cluster", value: "east" },
        { property: "", value: "ignored" },
        null,
      ],
      currency: "EUR",
      chartType: "stackedArea",
    });

    expect(normalized).toMatchObject({
      layer: "allocation",
      measures: ["cpuCost"],
      accumulate: "all",
      includeIdle: false,
      includeUnallocated: false,
      groupings: ["cluster", "namespace"],
      filters: [{ property: "cluster", value: "east" }],
      currency: "EUR",
      chartType: "stackedArea",
    });

    const boolFalse = normalizeReportQuery({
      layer: "allocation",
      measures: ["invalidMeasure"],
      accumulate: false,
      chartType: "bogus",
    });
    expect(boolFalse).toMatchObject({
      measures: ["totalCost"],
      accumulate: "day",
      chartType: "bar",
    });

    // Non-object falls back to default allocation query
    expect(normalizeReportQuery(null).layer).toBe("allocation");
  });

  it("normalizes cloudCost, infraAssets, and externalCost queries with invalid field fallbacks", () => {
    expect(
      normalizeReportQuery({
        layer: "cloudCost",
        aggregateBy: "service",
        costMetric: "ListCost",
        accumulate: "week",
      }),
    ).toMatchObject({
      layer: "cloudCost",
      aggregateBy: "service",
      costMetric: "ListCost",
      accumulate: "week",
    });

    expect(
      normalizeReportQuery({
        layer: "cloudCost",
        aggregateBy: "bad",
        costMetric: "bad",
        accumulate: "bad",
      }),
    ).toMatchObject({
      aggregateBy: "provider",
      costMetric: "AmortizedNetCost",
      accumulate: "day",
    });

    expect(
      normalizeReportQuery({
        layer: "infraAssets",
        aggregateBy: "cluster",
        accumulate: false,
        includeIdle: false,
      }),
    ).toMatchObject({
      layer: "infraAssets",
      aggregateBy: "cluster",
      accumulate: false,
      includeIdle: false,
    });

    expect(
      normalizeReportQuery({
        layer: "externalCost",
        aggregateBy: "resourceName",
        costType: "billed",
        sortBy: "aggregate",
        sortDirection: "asc",
      }),
    ).toMatchObject({
      layer: "externalCost",
      aggregateBy: "resourceName",
      costType: "billed",
      sortBy: "aggregate",
      sortDirection: "asc",
    });

    expect(
      normalizeReportQuery({
        layer: "externalCost",
        aggregateBy: "bad",
        costType: "bad",
        sortBy: "bad",
        sortDirection: "sideways",
      }),
    ).toMatchObject({
      aggregateBy: "domain",
      costType: "blended",
      sortBy: "cost",
      sortDirection: "desc",
    });
  });

  it("merges same-layer updates and resets defaults when switching layers", () => {
    const base = createDefaultReportQuery("allocation");
    const updated = mergeReportQuery(base, {
      chartType: "table",
    });
    expect(updated.layer).toBe("allocation");
    expect(updated.chartType).toBe("table");

    const switched = mergeReportQuery(base, {
      layer: "cloudCost",
      aggregateBy: "service",
    });
    expect(switched).toMatchObject({
      layer: "cloudCost",
      aggregateBy: "service",
      costMetric: "AmortizedNetCost",
    });
  });
});
