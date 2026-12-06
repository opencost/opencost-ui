import { beforeEach, describe, expect, it, vi } from "vitest";

const get = vi.hoisted(() => vi.fn());
vi.mock("./api-client", () => ({ default: { get } }));

// The module keeps a cache across calls, so each test loads a fresh copy.
async function loadService() {
  vi.resetModules();
  return (await import("./assets")).default;
}

const assetsBody = {
  code: 200,
  data: {
    "node-a": { type: "Node", totalCost: 10, end: "2026-12-01T00:00:00Z" },
  },
};

function respond(carbon: () => Promise<unknown>) {
  get.mockImplementation((path: string) =>
    path === "/assets/carbon"
      ? carbon()
      : Promise.resolve({ data: assetsBody }),
  );
}

beforeEach(() => {
  get.mockReset();
});

describe("AssetsService carbon", () => {
  it("still returns assets when the carbon request times out", async () => {
    respond(() =>
      Promise.reject(
        Object.assign(new Error("timeout of 30000ms exceeded"), {
          code: "ECONNABORTED",
        }),
      ),
    );
    const svc = await loadService();

    const assets = await svc.fetchAssets("7d", "type");

    expect(assets).toHaveLength(1);
    expect(assets[0].carbonEmissions).toBeNull();
  });

  it("joins /assets/carbon estimates in kg", async () => {
    respond(() =>
      Promise.resolve({
        data: { code: 200, data: { "node-a": { co2e: 0.003 } } },
      }),
    );
    const svc = await loadService();

    const assets = await svc.fetchAssets("7d", "type", {
      filters: [{ property: "cluster", value: "c1" }],
    });

    expect(assets[0].carbonEmissions).toBeCloseTo(3);
    const carbonCall = get.mock.calls.find(
      ([path]) => path === "/assets/carbon",
    );
    const assetsCall = get.mock.calls.find(([path]) => path === "/assets");
    expect(carbonCall?.[1].params).toEqual({
      window: "7d",
      filter: assetsCall?.[1].params.filter,
    });
    expect(carbonCall?.[1].params.filter).toBeTruthy();
    expect(carbonCall?.[1].timeout).toBeGreaterThan(0);
    // Only the optional carbon request is bounded.
    expect(assetsCall?.[1].timeout).toBeUndefined();
  });

  it("still returns assets when carbon estimates are disabled (404)", async () => {
    respond(() =>
      Promise.reject(
        Object.assign(new Error("Not Found"), { response: { status: 404 } }),
      ),
    );
    const svc = await loadService();

    const assets = await svc.fetchAssets("7d", "type");

    expect(assets).toHaveLength(1);
    expect(assets[0].totalCost).toBe(10);
    expect(assets[0].carbonEmissions).toBeNull();
  });
});
