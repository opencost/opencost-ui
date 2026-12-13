import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ReportProvider, useReport } from "./report-context";
import { createDefaultReportQuery, type Report } from "~/types/report";
import { createMemoryStorage } from "~/test/memory-storage";

// Intent: RP-01, RP-05, RP-07, RP-08, RP-09, RP-11 report persistence,
// storage normalization, corrupt-storage fallback, and CRUD operations.
describe("ReportProvider", () => {
  let storage: ReturnType<typeof createMemoryStorage>;

  beforeEach(() => {
    storage = createMemoryStorage();
    vi.stubGlobal("localStorage", storage);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("seeds two default reports and persists create, update (with query merge), and delete", () => {
    const { result } = renderHook(() => useReport(), {
      wrapper: ReportProvider,
    });

    expect(result.current.reports.map((r) => r.name)).toEqual([
      "Namespace Cost Trend",
      "Cluster Cost Breakdown",
    ]);

    const newReport: Report = {
      id: "report-custom",
      name: "Cloud Breakdown",
      description: "Service spend",
      tags: ["cloud"],
      owner: "You",
      visibility: "private",
      favorite: false,
      query: createDefaultReportQuery("cloudCost"),
      createdAt: "2026-12-10T00:00:00Z",
      updatedAt: "2026-12-10T00:00:00Z",
    };

    act(() => {
      result.current.createReport(newReport);
    });
    expect(result.current.reports).toHaveLength(3);

    act(() => {
      result.current.updateReport("report-custom", {
        favorite: true,
        query: { ...newReport.query, chartType: "table" },
      });
    });
    const updated = result.current.reports.find((r) => r.id === "report-custom")!;
    expect(updated.favorite).toBe(true);
    expect(updated.query.chartType).toBe("table");

    // Update metadata without query
    act(() => {
      result.current.updateReport("report-custom", { name: "Renamed Cloud" });
    });
    expect(
      result.current.reports.find((r) => r.id === "report-custom")?.name,
    ).toBe("Renamed Cloud");

    act(() => {
      result.current.deleteReport("report-custom");
    });
    expect(result.current.reports).toHaveLength(2);
  });

  it("normalizes stored reports without favorite and recovers from corrupt storage", () => {
    storage.setItem(
      "opencost-reports-v1",
      JSON.stringify([
        {
          id: "stored-1",
          name: "Stored",
          description: "",
          tags: [],
          owner: "Alice",
          visibility: "public",
          query: { layer: "allocation", measure: "cpuCost" },
          createdAt: "2026-12-01T00:00:00Z",
          updatedAt: "2026-12-01T00:00:00Z",
        },
      ]),
    );
    const { result } = renderHook(() => useReport(), { wrapper: ReportProvider });
    expect(result.current.reports).toHaveLength(1);
    expect(result.current.reports[0].favorite).toBe(false);
    expect(result.current.reports[0].query).toMatchObject({
      layer: "allocation",
      measures: ["cpuCost"],
    });

    storage.setItem("opencost-reports-v1", "not-json");
    const { result: fallback } = renderHook(() => useReport(), {
      wrapper: ReportProvider,
    });
    expect(fallback.current.reports).toHaveLength(2);
  });

  it("swallows storage write errors and throws when used outside provider", async () => {
    vi.stubGlobal("localStorage", {
      getItem: () => null,
      setItem: () => {
        throw new Error("QuotaExceeded");
      },
    });
    const { result } = renderHook(() => useReport(), { wrapper: ReportProvider });
    act(() => {
      result.current.deleteReport("report-1");
    });
    expect(result.current.reports).toHaveLength(1);

    expect(() => renderHook(() => useReport())).toThrow(
      "useReport must be used within ReportProvider",
    );

    // Empty array in storage falls back to defaults
    storage.setItem("opencost-reports-v1", "[]");
    vi.stubGlobal("localStorage", storage);
    const { result: emptyArr } = renderHook(() => useReport(), {
      wrapper: ReportProvider,
    });
    expect(emptyArr.current.reports).toHaveLength(2);

    // R24: When window is unavailable during saveReportsToStorage, state updates in memory
    // while localStorage.setItem is NOT called (removing the typeof-window guard fails this).
    const setItemSpy = vi.spyOn(storage, "setItem");
    setItemSpy.mockClear();
    const realWindow = globalThis.window;
    Object.defineProperty(globalThis, "window", {
      configurable: true,
      get: () =>
        new Error().stack?.split("\n")[2]?.includes("report-context.tsx")
          ? undefined
          : realWindow,
    });
    try {
      act(() => {
        emptyArr.current.deleteReport("report-2");
      });
    } finally {
      Object.defineProperty(globalThis, "window", {
        configurable: true,
        writable: true,
        value: realWindow,
      });
    }
    expect(emptyArr.current.reports).toHaveLength(1);
    expect(setItemSpy).not.toHaveBeenCalled();
    expect(storage.getItem("opencost-reports-v1")).toBe("[]");
  });
});
