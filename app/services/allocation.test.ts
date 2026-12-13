import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import client from "./api-client";
import AllocationService from "./allocation";

// Intent: AW-11, AL-01, AL-05 AllocationService request params,
// 30s cache TTL, filter-order-independent key, in-flight coalescing, and error cleanup.
describe("AllocationService", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-12T00:00:00Z"));
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("serializes params, caches for 30s regardless of filter array order, and refetches after TTL", async () => {
    const getSpy = vi.spyOn(client, "get").mockResolvedValue({
      data: { data: [{ apps: { name: "apps", totalCost: 10 } }] },
    });

    const first = await AllocationService.fetchAllocation("7d", "namespace", {
      accumulate: "day",
      includeIdle: true,
      metrics: "totalCost,cpuCost",
      filters: [
        { property: "namespace", value: "apps" },
        { property: "cluster", value: "east" },
      ],
    });
    expect(first.data).toHaveLength(1);
    expect(getSpy).toHaveBeenCalledWith("/allocation/compute", {
      params: {
        window: "7d",
        aggregate: "namespace",
        includeIdle: true,
        metrics: "totalCost,cpuCost",
        accumulate: "day",
        filter: 'namespace:"apps"+cluster:"east"',
      },
    });

    // Reversed filter order with same-property tie-breaker hits the same cache entry
    await AllocationService.fetchAllocation("7d", "namespace", {
      accumulate: "day",
      includeIdle: true,
      metrics: "totalCost,cpuCost",
      filters: [
        { property: "cluster", value: "east" },
        { property: "namespace", value: "apps" },
      ],
    });
    expect(getSpy).toHaveBeenCalledTimes(1);

    // Same-property multiple values and empty filter array
    await AllocationService.fetchAllocation("14d", "namespace", {
      filters: [
        { property: "namespace", value: "b" },
        { property: "namespace", value: "a" },
      ],
    });
    await AllocationService.fetchAllocation("14d", "namespace", {
      filters: [],
    });
    expect(getSpy).toHaveBeenCalledTimes(3);

    // After 30s TTL expires, fetches again
    vi.advanceTimersByTime(30_001);
    await AllocationService.fetchAllocation("7d", "namespace", {
      accumulate: "day",
      includeIdle: true,
      metrics: "totalCost,cpuCost",
      filters: [
        { property: "cluster", value: "east" },
        { property: "namespace", value: "apps" },
      ],
    });
    expect(getSpy).toHaveBeenCalledTimes(4);
  });

  it("coalesces identical in-flight requests and cleans up in-flight map on error", async () => {
    let resolveFn!: (v: unknown) => void;
    const pending = new Promise((res) => {
      resolveFn = res;
    });
    const getSpy = vi.spyOn(client, "get").mockReturnValueOnce(pending as never);

    const p1 = AllocationService.fetchAllocation("24h", "pod", {
      accumulate: true,
      filters: 'cluster:"west"',
    });
    const p2 = AllocationService.fetchAllocation("24h", "pod", {
      accumulate: true,
      filters: 'cluster:"west"',
    });
    expect(getSpy).toHaveBeenCalledTimes(1);

    resolveFn({ data: { data: [] } });
    expect(await Promise.all([p1, p2])).toEqual([{ data: [] }, { data: [] }]);

    // Error must not poison cache or leave in-flight stuck
    getSpy.mockRejectedValueOnce(new Error("HTTP 500"));
    await expect(
      AllocationService.fetchAllocation("48h", "node", {}),
    ).rejects.toThrow("HTTP 500");

    getSpy.mockResolvedValueOnce({ data: { data: [{ n1: { name: "n1" } }] } });
    const recovered = await AllocationService.fetchAllocation("48h", "node", {});
    expect(recovered.data).toHaveLength(1);
  });

  it("falls back to mock data on Network Error when VITE_REACT_APP_USE_MOCK_DATA is enabled", async () => {
    vi.stubEnv("VITE_REACT_APP_USE_MOCK_DATA", "true");
    vi.resetModules();
    const freshClient = (await import("./api-client")).default;
    const freshService = (await import("./allocation")).default;
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.spyOn(freshClient, "get").mockRejectedValueOnce(new Error("Network Error"));

    const fallback = await freshService.fetchAllocation("7d", "namespace", {
      filters: [{ property: "namespace", value: "default" }],
    });
    expect(fallback).toHaveProperty("data");
    expect(warnSpy).toHaveBeenCalled();

    vi.unstubAllEnvs();
    vi.resetModules();
  });
});
