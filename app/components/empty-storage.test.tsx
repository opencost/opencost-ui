import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DashboardProvider, useDashboard } from "./dashboard-context";
import { ReportProvider, useReport } from "./report-context";

beforeEach(() => {
  // Node's experimental localStorage shadows jsdom's, so stub a working store.
  const store = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => store.set(key, value),
  });
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("deleting every saved item", () => {
  it("keeps the report list empty after a reload", () => {
    const first = renderHook(() => useReport(), { wrapper: ReportProvider });
    const ids = first.result.current.reports.map((r) => r.id);
    expect(ids.length).toBeGreaterThan(0);
    act(() => ids.forEach((id) => first.result.current.deleteReport(id)));
    first.unmount();

    const second = renderHook(() => useReport(), { wrapper: ReportProvider });
    expect(second.result.current.reports).toEqual([]);
  });

  it("keeps the dashboard list empty after a reload", () => {
    const first = renderHook(() => useDashboard(), { wrapper: DashboardProvider });
    const ids = first.result.current.dashboards.map((d) => d.id);
    expect(ids.length).toBeGreaterThan(0);
    act(() => ids.forEach((id) => first.result.current.deleteDashboard(id)));
    first.unmount();

    const second = renderHook(() => useDashboard(), { wrapper: DashboardProvider });
    expect(second.result.current.dashboards).toEqual([]);
  });
});
