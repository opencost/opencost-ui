import { afterEach, describe, expect, it, vi } from "vitest";
import client from "./api-client";
import ExternalCostsService from "./external-costs";

// Intent: CC-02, CC-03, CC-04 ExternalCostsService paired endpoint params.
describe("ExternalCostsService", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("calls /customCost/timeseries and /customCost/total with matching params", async () => {
    const getSpy = vi.spyOn(client, "get").mockResolvedValue({
      data: { data: { totalCost: 42, customCosts: [] } },
    });

    const filters = [
      { property: "domain", value: "datadog" },
      { property: "domain", value: "datadog" },
      { property: "zone", value: "us-east-1" },
    ];

    const graph = await ExternalCostsService.fetchExternalGraphCosts(
      "7d",
      "domain",
      filters,
      "blended",
      "cost",
      "desc",
    );
    expect(graph).toEqual({ totalCost: 42, customCosts: [] });
    expect(getSpy).toHaveBeenCalledWith("/customCost/timeseries", {
      params: {
        window: "7d",
        aggregate: "domain",
        costType: "blended",
        filter: 'domain:"datadog"+zone:"us-east-1"',
        sortBy: "cost",
        sortDirection: "desc",
      },
    });

    await ExternalCostsService.fetchExternalTableCosts(
      "7d",
      "domain",
      [],
      "billed",
      "aggregate",
      "asc",
    );
    expect(getSpy).toHaveBeenCalledWith("/customCost/total", {
      params: {
        window: "7d",
        aggregate: "domain",
        costType: "billed",
        filter: "",
        sortBy: "aggregate",
        sortDirection: "asc",
      },
    });

    // String filter passthrough
    await ExternalCostsService.fetchExternalTableCosts(
      "7d",
      "domain",
      'domain:"snowflake"' as unknown as { property: string; value: string }[],
      "list",
      "cost",
      "desc",
    );
    expect(getSpy).toHaveBeenLastCalledWith("/customCost/total", {
      params: {
        window: "7d",
        aggregate: "domain",
        costType: "list",
        filter: 'domain:"snowflake"',
        sortBy: "cost",
        sortDirection: "desc",
      },
    });
  });
});
