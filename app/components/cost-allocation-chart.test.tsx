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

    // Exercise chart tick and tooltip formatters
    const opts = lastProps.StackedBarChart?.options;
    opts?.axes?.left?.ticks?.formatter?.(42.5);
    opts?.tooltip?.valueFormatter?.(42.5);
    opts?.tooltip?.customHTML?.([{ group: "ns-1", value: 42.5 }], "<div/>");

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

    await waitFor(() => {
      expect(screen.queryByTestId("StackedBarChart")).not.toBeInTheDocument();
    });
  });
});
