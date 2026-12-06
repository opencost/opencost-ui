import { describe, expect, it } from "vitest";
import {
  parseAssetsResponse,
  parseCarbonResponse,
  totalCarbon,
} from "./assets-api";

const assetsBody = {
  data: {
    "node-a": { type: "Node", totalCost: 10, end: "2026-12-01T00:00:00Z" },
    "disk-b": { type: "Disk", totalCost: 4, end: "2026-12-01T00:00:00Z" },
  },
};

describe("parseCarbonResponse", () => {
  it("converts tonnes CO2e to kg", () => {
    expect(
      parseCarbonResponse({
        data: { "node-a": { co2e: 0.0025 }, "disk-b": { co2e: 0 } },
      }),
    ).toEqual({ "node-a": 2.5, "disk-b": 0 });
  });

  it("skips rows without a numeric co2e", () => {
    expect(
      parseCarbonResponse({
        data: { a: {}, b: { co2e: "1" }, c: { co2e: Number.NaN } },
      }),
    ).toEqual({});
  });

  it("handles a missing data field", () => {
    expect(parseCarbonResponse({})).toEqual({});
    expect(parseCarbonResponse({ data: null })).toEqual({});
  });
});

describe("parseAssetsResponse carbon", () => {
  it("uses the carbon estimate for each asset key", () => {
    const assets = parseAssetsResponse(assetsBody, {
      "node-a": 2.5,
      "disk-b": 0,
    });
    const byId = Object.fromEntries(
      assets.map((a) => [a.id, a.carbonEmissions]),
    );
    expect(byId).toEqual({ "node-a": 2.5, "disk-b": 0 });
  });

  it("leaves carbon null for an asset with no estimate", () => {
    const assets = parseAssetsResponse(assetsBody, { "node-a": 2.5 });
    const disk = assets.find((a) => a.id === "disk-b");
    expect(disk?.carbonEmissions).toBeNull();
  });

  it("does not derive carbon from cost when there are no estimates", () => {
    const assets = parseAssetsResponse(assetsBody);
    expect(assets.map((a) => a.carbonEmissions)).toEqual([null, null]);
  });
});

describe("totalCarbon", () => {
  it("sums assets that have an estimate", () => {
    const assets = parseAssetsResponse(assetsBody, { "node-a": 2.5 });
    expect(totalCarbon(assets)).toBe(2.5);
  });

  it("counts a real zero as data", () => {
    const assets = parseAssetsResponse(assetsBody, { "disk-b": 0 });
    expect(totalCarbon(assets)).toBe(0);
  });

  it("is null when no asset has an estimate", () => {
    expect(totalCarbon(parseAssetsResponse(assetsBody))).toBeNull();
    expect(totalCarbon([])).toBeNull();
  });
});
