import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import CostAllocationChart from "./cost-allocation-chart";
import { AllocationFiltersProvider } from "./allocation-filters-context";
import { SettingsProvider } from "./settings-context";
import { ThemeProvider } from "./theme-context";
import AllocationService from "~/services/allocation";
import { createMemoryStorage } from "~/test/memory-storage";
import { lastProps } from "~/test/carbon-charts-stub";

vi.mock("@carbon/charts-react", async () => import("~/test/carbon-charts-stub"));

// Intent: AW-02, AW-03, AW-04, AW-05, AW-07, AW-11 CostAllocationChart
// top-10+other+idle bucketing, unallocated filtering, chart mode toggle, filter panel, and error/empty states.
describe("CostAllocationChart", () => {
  beforeEach(() => {
    vi.stubGlobal("localStorage", createMemoryStorage());
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("renders stacked bar by default, toggles to line, handles top-10+other+idle, and updates filters", async () => {
    const daySet: Record<string, unknown> = {
      __idle__: { name: "__idle__", totalCost: 9, window: { start: "2026-12-10T00:00:00Z" } },
      __unallocated__: { name: "__unallocated__", totalCost: 3, window: { start: "2026-12-10T00:00:00Z" } },
    };
    for (let i = 1; i <= 12; i++) {
      daySet[`ns-${i}`] = {
        name: `ns-${i}`,
        totalCost: (13 - i) * 5,
        window: { start: "2026-12-10T00:00:00Z" },
      };
    }

    const fetchSpy = vi.spyOn(AllocationService, "fetchAllocation").mockResolvedValue({
      data: [daySet, null],
    });

    render(
      <ThemeProvider>
        <SettingsProvider>
          <AllocationFiltersProvider>
            <CostAllocationChart useSharedFilters />
          </AllocationFiltersProvider>
        </SettingsProvider>
      </ThemeProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("StackedBarChart")).toBeInTheDocument();
    });

    // R12: assert top-10 + other + __idle__ chart data and formatter return values
    const chartData = lastProps.StackedBarChart?.data as Array<{
      group: string;
      key: string;
      value: number;
    }>;
    const keys = chartData.map((p) => p.key);
    expect(keys).toContain("ns-1");
    expect(keys).toContain("ns-10");
    expect(keys).not.toContain("ns-11");
    expect(keys).not.toContain("ns-12");
    expect(keys).toContain("other");
    expect(keys).toContain("idle");
    // ns-11 (10) + ns-12 (5) + __unallocated__ (3) = 18 in other
    expect(chartData.find((p) => p.key === "other")?.value).toBe(18);
    expect(chartData.find((p) => p.key === "idle")?.value).toBe(9);

    const opts = lastProps.StackedBarChart?.options;
    expect(opts?.axes?.left?.ticks?.formatter?.(42.5)).toBe("$42.50");
    expect(opts?.tooltip?.valueFormatter?.(42.5)).toBe("$42.50");
    const tooltipHtml = opts?.tooltip?.customHTML?.(
      [{ group: "ns-1", value: 42.5 }],
      "<div/>",
    );
    expect(tooltipHtml).toContain("$42.50");

    fireEvent.click(screen.getByRole("button", { name: "Line chart" }));
    expect(screen.getByTestId("StackedAreaChart")).toBeInTheDocument();

    // Open filter panel, change window and toggle unallocated & idle
    fireEvent.click(screen.getByRole("button", { name: "Toggle filter options" }));
    fireEvent.change(screen.getByLabelText("Window"), { target: { value: "14d" } });
    fireEvent.click(screen.getByLabelText("Include unallocated costs"));
    fireEvent.click(screen.getByLabelText("Include idle costs"));

    await waitFor(() => {
      expect(fetchSpy).toHaveBeenCalledWith(
        "14d",
        "namespace",
        expect.objectContaining({ includeIdle: false }),
      );
    });
  });

  it("renders empty state when API fails or returns empty sets", async () => {
    vi.spyOn(AllocationService, "fetchAllocation").mockRejectedValueOnce(new Error("500"));
    render(
      <ThemeProvider>
        <SettingsProvider>
          <CostAllocationChart />
        </SettingsProvider>
      </ThemeProvider>,
    );

    const chart = await screen.findByTestId("StackedBarChart");
    expect(chart).toHaveAttribute("data-points", "0");
  });
});
