import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import CloudCostWidget from "./cloud-cost-widget";
import CloudCostService from "~/services/cloud-cost";
import { lastProps } from "~/test/carbon-charts-stub";

vi.mock("@carbon/charts-react", () => import("~/test/carbon-charts-stub"));
vi.mock("@carbon/charts", () => ({
  ScaleTypes: { LINEAR: "linear", LABELS: "labels" },
}));
vi.mock("~/components/settings-context", () => ({
  useSettings: () => ({ defaultCurrency: "USD" }),
}));
vi.mock("~/components/theme-context", () => ({
  useAppTheme: () => ({ theme: "g100" }),
}));
vi.mock("~/services/cloud-cost", () => ({
  default: { fetchCloudCostData: vi.fn() },
}));
vi.mock("~/services/cloud-cost-day-totals", () => ({
  default: { fetchCloudCostData: vi.fn() },
}));

describe("CloudCostWidget chart", () => {
  it("scales the y-axis to stacked totals (#294)", async () => {
    // Many services per day: each stack is far taller than its largest
    // segment.
    const items = Array.from({ length: 8 }, (_, i) => ({
      name: `service-${i}`,
      cost: 10,
    }));
    vi.mocked(CloudCostService.fetchCloudCostData).mockResolvedValue({
      graphData: [
        { start: "2026-12-01T00:00:00Z", items },
        { start: "2026-12-02T00:00:00Z", items },
      ],
      tableRows: [],
      tableTotal: null,
    });

    render(<CloudCostWidget window="7d" aggregateBy="service" />);
    await screen.findByTestId("StackedBarChart");

    const { data, options } = lastProps.StackedBarChart;
    expect(data).toHaveLength(16);
    expect(options.axes.left.stacked).toBe(true);
  });
});
