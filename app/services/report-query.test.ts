import { describe, expect, it, vi } from "vitest";
import ExternalCostsService from "~/services/external-costs";
import { createDefaultExternalCostReportQuery } from "~/types/report";
import { runExternalCostReport } from "./report-query";

vi.mock("~/services/external-costs", () => ({
  default: {
    fetchExternalGraphCosts: vi.fn(),
    fetchExternalTableCosts: vi.fn(),
  },
}));

describe("report time series", () => {
  it.each(["Other", "Compute"])(
    "keeps %s separate from the grouped costs",
    async (name) => {
      const customCosts = [
        name,
        "Other (grouped)",
        "A",
        "B",
        "C",
        "D",
        "E",
        "F",
        "G",
        "H",
      ].map((domain, i) => ({ domain, cost: 10 - i }));
      vi.mocked(ExternalCostsService.fetchExternalGraphCosts).mockResolvedValue(
        {
          timeseries: [{ customCosts }],
        },
      );
      vi.mocked(ExternalCostsService.fetchExternalTableCosts).mockResolvedValue(
        { customCosts },
      );

      const { timeSeries, totalValue } = await runExternalCostReport({
        id: "1",
        name: "Cost by domain",
        description: "",
        tags: [],
        owner: "",
        visibility: "private",
        favorite: false,
        createdAt: "",
        updatedAt: "",
        query: createDefaultExternalCostReportQuery(),
      });

      const { seriesKeys, points } = timeSeries;
      const { values } = points[0];
      expect(new Set(seriesKeys).size).toBe(9);
      expect(values[name]).toBe(10);
      expect(values["Other (grouped)"]).toBe(9);
      expect(values[seriesKeys[8]]).toBe(3);
      expect(seriesKeys.reduce((sum, key) => sum + values[key], 0)).toBe(
        totalValue,
      );
      if (name !== "Other") expect(seriesKeys[8]).toBe("Other");
    },
  );
});
