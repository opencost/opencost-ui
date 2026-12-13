import { afterEach, describe, expect, it, vi } from "vitest";
import client from "./api-client";
import {
  fetchReportFilterAutocomplete,
  supportsReportFilterAutocomplete,
} from "./report-filter-autocomplete";

// Intent: AL-07, AS-10, CL-14, CC-04 filter autocomplete endpoint resolution,
// field aliases, excludeFilterIndex scoping, and response shape parsing.
describe("report-filter-autocomplete", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("identifies supported vs manual-only properties across all four layers", () => {
    expect(supportsReportFilterAutocomplete("allocation", "namespace")).toBe(true);
    expect(supportsReportFilterAutocomplete("allocation", "controller")).toBe(true);
    expect(supportsReportFilterAutocomplete("allocation", "deployment")).toBe(true);
    expect(supportsReportFilterAutocomplete("allocation", "label:team")).toBe(true);
    expect(supportsReportFilterAutocomplete("allocation", "namespacelabel:env")).toBe(true);
    expect(supportsReportFilterAutocomplete("allocation", "service")).toBe(false);

    expect(supportsReportFilterAutocomplete("cloudCost", "provider")).toBe(true);
    expect(supportsReportFilterAutocomplete("cloudCost", "item")).toBe(false);

    expect(supportsReportFilterAutocomplete("infraAssets", "assetType")).toBe(true);
    expect(supportsReportFilterAutocomplete("infraAssets", "project")).toBe(false);

    expect(supportsReportFilterAutocomplete("externalCost", "domain")).toBe(false);
  });

  it("resolves aliases, excludes current filter index, and parses flat or nested data envelopes", async () => {
    const getSpy = vi
      .spyOn(client, "get")
      .mockResolvedValueOnce({ data: { data: ["api", "worker", 123] } })
      .mockResolvedValueOnce({ data: { data: { data: ["node", "disk"] } } })
      .mockResolvedValueOnce({ data: ["aws", "gcp"] });

    // Allocation controller -> controllerName, excluding index 1
    const allocSuggestions = await fetchReportFilterAutocomplete({
      layer: "allocation",
      window: "7d",
      field: "controller",
      search: "  ap ",
      filters: [
        { property: "cluster", value: "east" },
        { property: "controller", value: "ap" },
        { property: "namespace", value: "   " },
      ],
      excludeFilterIndex: 1,
    });
    expect(allocSuggestions).toEqual(["api", "worker"]);
    expect(getSpy).toHaveBeenCalledWith("/allocation/autocomplete", {
      params: {
        window: "7d",
        field: "controllerName",
        limit: 25,
        search: "ap",
        filter: 'cluster:"east"',
      },
    });

    // Infra Assets assetType -> type
    const assetSuggestions = await fetchReportFilterAutocomplete({
      layer: "infraAssets",
      window: "7d",
      field: "assetType",
    });
    expect(assetSuggestions).toEqual(["node", "disk"]);
    expect(getSpy).toHaveBeenCalledWith("/assets/autocomplete", {
      params: { window: "7d", field: "type", limit: 25 },
    });

    // Cloud Cost direct array payload
    const cloudSuggestions = await fetchReportFilterAutocomplete({
      layer: "cloudCost",
      window: "7d",
      field: "provider",
    });
    expect(cloudSuggestions).toEqual(["aws", "gcp"]);

    // Unsupported layer returns [] without calling API
    expect(
      await fetchReportFilterAutocomplete({
        layer: "externalCost",
        window: "7d",
        field: "domain",
      }),
    ).toEqual([]);
    expect(getSpy).toHaveBeenCalledTimes(3);
  });
});
