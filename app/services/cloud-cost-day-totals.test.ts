import { beforeEach, describe, expect, it, vi } from "vitest";
import { parseFilters } from "~/lib/legacy-util";
import service from "./cloud-cost-day-totals";

const get = vi.hoisted(() => vi.fn());
vi.mock("./api-client", () => ({ default: { get } }));

const filters = [{ property: "provider", value: "aws" }];

// One cloudCosts set per day, with every cost metric the UI can request.
// Each metric uses a different magnitude so a wrong lookup cannot pass.
const sets = [
  {
    window: { start: "2026-01-01T00:00:00Z" },
    cloudCosts: {
      ec2: {
        netCost: { cost: 1 },
        amortizedNetCost: { cost: 10 },
        listCost: { cost: 100 },
        invoicedCost: { cost: 1000 },
      },
      s3: {
        netCost: { cost: 3 },
        amortizedNetCost: { cost: 20 },
        listCost: { cost: 200 },
        invoicedCost: { cost: 2000 },
      },
    },
  },
  {
    window: { start: "2026-01-02T00:00:00Z" },
    cloudCosts: {
      ec2: {
        netCost: { cost: 5 },
        amortizedNetCost: { cost: 50 },
        listCost: { cost: 500 },
        invoicedCost: { cost: 5000 },
      },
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

  it.each<[string, number[]]>([
    ["NetCost", [4, 5]],
    ["AmortizedNetCost", [30, 50]],
    ["ListCost", [300, 500]],
    ["InvoicedCost", [3000, 5000]],
  ])(
    "sums the costs of all services for each day using %s",
    async (metric, [day1, day2]) => {
      const result = await service.fetchCloudCostData(
        "7d",
        "item",
        metric,
        filters,
      );
      expect(result).toEqual({
        data: [
          { date: "2026-01-01T00:00:00Z", cost: day1 },
          { date: "2026-01-02T00:00:00Z", cost: day2 },
        ],
      });
    },
  );

  it.each(["AmortizedCost", "SomethingElse"])(
    "falls back to amortizedNetCost when the cost metric is %s",
    async (metric) => {
      const result = await service.fetchCloudCostData(
        "7d",
        "item",
        metric,
        filters,
      );
      expect(result).toEqual({
        data: [
          { date: "2026-01-01T00:00:00Z", cost: 30 },
          { date: "2026-01-02T00:00:00Z", cost: 50 },
        ],
      });
    },
  );
});
