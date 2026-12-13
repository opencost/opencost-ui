import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import client from "./api-client";
import AssetsService from "./assets";

// Intent: AS-02, AS-08, AS-09 AssetsService request parameters,
// 30s cache TTL, in-flight deduplication, and error recovery.
describe("AssetsService", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-12T00:00:00Z"));
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("sends exact /assets params, parses assets, and caches within 30s TTL", async () => {
    const getSpy = vi.spyOn(client, "get").mockResolvedValue({
      data: {
        data: {
          "node-1": {
            type: "Node",
            properties: { name: "worker-1", cluster: "east" },
            totalCost: 14.5,
            end: "2026-12-11T00:00:00Z",
          },
        },
      },
    });

    const res1 = await AssetsService.fetchAssets("7d", "assetType", {
      accumulate: true,
      includeIdle: false,
      step: "1d",
      filters: [{ property: "assetType", value: "node" }],
    });
    expect(res1).toHaveLength(1);
    expect(res1[0].name).toBe("worker-1");
    expect(getSpy).toHaveBeenCalledWith("/assets", {
      params: {
        window: "7d",
        aggregate: "assetType",
        includeIdle: false,
        accumulate: true,
        step: "1d",
        filter: 'assetType:"node"',
      },
    });

    // Cached hit
    await AssetsService.fetchAssets("7d", "assetType", {
      accumulate: true,
      includeIdle: false,
      step: "1d",
      filters: [{ property: "assetType", value: "node" }],
    });
    expect(getSpy).toHaveBeenCalledTimes(1);

    // TTL expiry
    vi.advanceTimersByTime(30_001);
    await AssetsService.fetchAssets("7d", "assetType", {
      accumulate: true,
      includeIdle: false,
      step: "1d",
      filters: [{ property: "assetType", value: "node" }],
    });
    expect(getSpy).toHaveBeenCalledTimes(2);
  });

  it("coalesces in-flight calls and recovers cleanly after a rejected fetch", async () => {
    let resolveFn!: (v: unknown) => void;
    const pending = new Promise((r) => {
      resolveFn = r;
    });
    const getSpy = vi.spyOn(client, "get").mockReturnValueOnce(pending as never);

    const p1 = AssetsService.fetchAssets("14d", "cluster");
    const p2 = AssetsService.fetchAssets("14d", "cluster");
    expect(getSpy).toHaveBeenCalledTimes(1);

    resolveFn({ data: { data: {} } });
    expect(await Promise.all([p1, p2])).toEqual([[], []]);

    getSpy.mockRejectedValueOnce(new Error("503"));
    await expect(AssetsService.fetchAssets("30d", "provider")).rejects.toThrow("503");

    getSpy.mockResolvedValueOnce({ data: { data: {} } });
    expect(await AssetsService.fetchAssets("30d", "provider")).toEqual([]);
  });
});
