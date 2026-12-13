import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import CostSummaryCards from "./cost-summary-cards";
import { SettingsProvider } from "./settings-context";
import AllocationService from "~/services/allocation";
import CloudCostService from "~/services/cloud-cost";
import ExternalCostsService from "~/services/external-costs";
import { createMemoryStorage } from "~/test/memory-storage";

// Intent: AW-06, CL-11, CC-08 CostSummaryCards independent three-source loading,
// partial failure resilience, currency formatting, and filter controls.
describe("CostSummaryCards", () => {
  beforeEach(() => {
    vi.stubGlobal("localStorage", createMemoryStorage());
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("displays totals from allocation, cloud, and external services and updates on filter change", async () => {
    const allocSpy = vi.spyOn(AllocationService, "fetchAllocation").mockResolvedValue({
      data: [
        {
          apps: {
            name: "apps",
            minutes: 60,
            cpuCost: 10,
            ramCost: 10,
            totalCost: 41,
            cpuCoreUsageAverage: 2,
            cpuCoreRequestAverage: 4,
            ramByteUsageAverage: 100,
            ramByteRequestAverage: 200,
            totalEfficiency: 0.5,
          },
        },
      ],
    });
    vi.spyOn(CloudCostService, "fetchCloudCostData").mockResolvedValue({
      tableTotal: { cost: 125.5 },
    });
    vi.spyOn(ExternalCostsService, "fetchExternalTableCosts").mockResolvedValue([
      { cost: 15.25 },
      { cost: 4.75 },
    ]);

    render(
      <SettingsProvider>
        <CostSummaryCards />
      </SettingsProvider>,
    );

    await waitFor(() => {
      expect(screen.getByText("$41.00")).toBeInTheDocument();
    });
    expect(screen.getByText("$125.50")).toBeInTheDocument();
    expect(screen.getByText("$20.00")).toBeInTheDocument();
    expect(screen.getByText("50.0%")).toBeInTheDocument();

    // Expand filter panel and change window
    fireEvent.click(screen.getByRole("button", { name: "Toggle filter options" }));
    fireEvent.change(screen.getByLabelText("Window"), { target: { value: "14d" } });

    await waitFor(() => {
      expect(allocSpy).toHaveBeenCalledWith(
        "14d",
        "namespace",
        expect.objectContaining({ accumulate: "day", includeIdle: true }),
      );
    });
  });

  it("keeps healthy sources intact when one backend source fails", async () => {
    vi.spyOn(AllocationService, "fetchAllocation").mockRejectedValue(new Error("500"));
    vi.spyOn(CloudCostService, "fetchCloudCostData").mockResolvedValue({
      tableTotal: { cost: 88.2 },
    });
    vi.spyOn(ExternalCostsService, "fetchExternalTableCosts").mockRejectedValue(
      new Error("404"),
    );

    render(
      <SettingsProvider>
        <CostSummaryCards />
      </SettingsProvider>,
    );

    await waitFor(() => {
      expect(screen.getByText("$88.20")).toBeInTheDocument();
    });
    expect(screen.getAllByText("$0.00")).toHaveLength(2);
    expect(screen.getByText("0.0%")).toBeInTheDocument();
  });
});
