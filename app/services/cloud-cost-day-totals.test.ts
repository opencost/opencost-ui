import { beforeEach, describe, expect, it, vi } from "vitest";
import { parseFilters } from "~/lib/legacy-util";
import service from "./cloud-cost-day-totals";

const get = vi.hoisted(() => vi.fn());
vi.mock("./api-client", () => ({ default: { get } }));

const filters = [{ property: "provider", value: "aws" }];

// One cloudCosts set per day, with two services and two cost metrics each.
const sets = [
  {
    window: { start: "2026-01-01T00:00:00Z" },
    cloudCosts: {
      ec2: { netCost: { cost: 1 }, amortizedNetCost: { cost: 10 } },
      s3: { netCost: { cost: 3 }, amortizedNetCost: { cost: 20 } },
    },
  },
  {
    window: { start: "2026-01-02T00:00:00Z" },
    cloudCosts: {
      ec2: { netCost: { cost: 5 }, amortizedNetCost: { cost: 50 } },
    },
  },
];

beforeEach(() => {
  get.mockReset();
  get.mockResolvedValue({ data: { data: { sets } } });
});

describe("CloudCostDayTotalsService", () => {
  it("does not call the API when the aggregate is not item", async () => {
    const result = await service.fetchCloudCostData(
      "7d",
      "provider",
      "NetCost",
      filters,
    );
    expect(get).not.toHaveBeenCalled();
    expect(result).toEqual([]);
  });

  it("calls /cloudCost with window, costMetric and parsed filters for item aggregate", async () => {
    await service.fetchCloudCostData("7d", "item", "NetCost", filters);
    expect(get).toHaveBeenCalledWith("/cloudCost", {
      params: {
        window: "7d",
        costMetric: "NetCost",
        filter: parseFilters(filters),
      },
    });
  });

  it("sums the costs of all services for each day using the chosen metric", async () => {
    const result = await service.fetchCloudCostData(
      "7d",
      "item",
      "NetCost",
      filters,
    );
    expect(result).toEqual({
      data: [
        { date: "2026-01-01T00:00:00Z", cost: 4 },
        { date: "2026-01-02T00:00:00Z", cost: 5 },
      ],
    });
  });

  it("falls back to amortizedNetCost when the cost metric is not recognised", async () => {
    const result = await service.fetchCloudCostData(
      "7d",
      "item",
      "SomethingElse",
      filters,
    );
    expect(result).toEqual({
      data: [
        { date: "2026-01-01T00:00:00Z", cost: 30 },
        { date: "2026-01-02T00:00:00Z", cost: 50 },
      ],
    });
  });
});
