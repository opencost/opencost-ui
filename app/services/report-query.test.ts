import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AllocationReportQuery, Report } from "~/types/report";
import { runAllocationReport } from "./report-query";

const fetchAllocation = vi.hoisted(() => vi.fn());

vi.mock("~/services/allocation", () => ({
  default: { fetchAllocation },
}));

function utcMonthDayLabel(iso: string): string {
  return new Date(iso).toLocaleDateString(undefined, {
    month: "short",
    day: "2-digit",
    timeZone: "UTC",
  });
}

function makeAllocationReport(
  overrides: Partial<AllocationReportQuery>,
): Report & { query: AllocationReportQuery } {
  return {
    id: "report-1",
    name: "Test Report",
    description: "",
    tags: [],
    owner: "test",
    visibility: "private",
    favorite: false,
    createdAt: "2026-01-31T00:00:00Z",
    updatedAt: "2026-01-31T00:00:00Z",
    query: {
      layer: "allocation",
      window: "2026-01-31T00:00:00Z,2026-03-31T23:59:59Z",
      accumulate: "month",
      includeIdle: true,
      includeUnallocated: true,
      measures: ["totalCost"],
      groupings: ["namespace"],
      filters: [],
      currency: "USD",
      chartType: "bar",
      ...overrides,
    },
  };
}

describe("runAllocationReport empty bucket dates", () => {
  beforeEach(() => {
    fetchAllocation.mockReset();
  });

  it("clamps empty monthly buckets starting on the 31st to February's last day", async () => {
    fetchAllocation.mockResolvedValueOnce({
      data: [
        { api: { name: "api", totalCost: 10, window: { start: "2026-01-31T00:00:00Z" } } },
        null,
        { api: { name: "api", totalCost: 20, window: { start: "2026-03-01T00:00:00Z" } } },
      ],
    });

    const result = await runAllocationReport(
      makeAllocationReport({
        window: "2026-01-31T00:00:00Z,2026-03-31T23:59:59Z",
        accumulate: "month",
      }),
    );

    expect(result.timeSeries.points.map((p) => p.label)).toEqual([
      utcMonthDayLabel("2026-01-31T00:00:00Z"),
      utcMonthDayLabel("2026-02-28T00:00:00Z"),
      utcMonthDayLabel("2026-03-01T00:00:00Z"),
    ]);
  });

  it("clamps empty monthly buckets to Feb 29 in a leap year", async () => {
    fetchAllocation.mockResolvedValueOnce({
      data: [
        { api: { name: "api", totalCost: 10, window: { start: "2024-01-31T00:00:00Z" } } },
        null,
      ],
    });

    const result = await runAllocationReport(
      makeAllocationReport({
        window: "2024-01-31T00:00:00Z,2024-03-31T23:59:59Z",
        accumulate: "month",
      }),
    );

    expect(result.timeSeries.points.map((p) => p.label)).toEqual([
      utcMonthDayLabel("2024-01-31T00:00:00Z"),
      utcMonthDayLabel("2024-02-29T00:00:00Z"),
    ]);
  });

  it("clamps empty quarterly buckets without overflowing into March", async () => {
    fetchAllocation.mockResolvedValueOnce({
      data: [
        { api: { name: "api", totalCost: 15, window: { start: "2025-11-30T00:00:00Z" } } },
        null,
      ],
    });

    const result = await runAllocationReport(
      makeAllocationReport({
        window: "2025-11-30T00:00:00Z,2026-05-31T23:59:59Z",
        accumulate: "quarter",
      }),
    );

    expect(result.timeSeries.points.map((p) => p.label)).toEqual([
      utcMonthDayLabel("2025-11-30T00:00:00Z"),
      utcMonthDayLabel("2026-02-28T00:00:00Z"),
    ]);
  });
});
