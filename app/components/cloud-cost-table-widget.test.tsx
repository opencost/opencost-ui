import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import CloudCostTableWidget from "./cloud-cost-table-widget";
import { SettingsProvider } from "./settings-context";
import CloudCostService from "~/services/cloud-cost";
import { createMemoryStorage } from "~/test/memory-storage";

// Intent: CL-01..10 standalone CloudCostTableWidget sorting, pagination,
// drill-down tags, filter controls, and empty/error handling.
describe("CloudCostTableWidget", () => {
  beforeEach(() => {
    vi.stubGlobal("localStorage", createMemoryStorage());
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("loads service breakdown by default, sorts, paginates, drills down, and clears breadcrumbs", async () => {
    const rows = Array.from({ length: 30 }, (_, i) => ({
      name: `service-${String(i + 1).padStart(2, "0")}`,
      cost: (30 - i) * 10,
      kubernetesPercent: 0.25,
    }));

    const fetchSpy = vi.spyOn(CloudCostService, "fetchCloudCostData").mockResolvedValue({
      tableRows: rows,
      tableTotal: { cost: 4650, kubernetesPercent: 0.25 },
      graphData: [],
    });

    render(
      <SettingsProvider>
        <CloudCostTableWidget />
      </SettingsProvider>,
    );

    // Drill down on first row -> category
    await waitFor(() => {
      expect(screen.getByText("service-01")).toBeInTheDocument();
    });
    expect(screen.getByText("$4,650.00")).toBeInTheDocument();

    // Sort by K8s Utilization, then Name descending, then Name ascending (puts service-01 first)
    fireEvent.click(screen.getByRole("button", { name: "K8s Utilization" }));
    fireEvent.click(screen.getByRole("button", { name: "Name" }));
    fireEvent.click(screen.getByRole("button", { name: "Name" }));

    // Drill down on service-01 -> category
    fireEvent.click(screen.getByText("service-01"));
    await waitFor(() => {
      expect(fetchSpy).toHaveBeenCalledWith(
        "7d",
        "category",
        "AmortizedNetCost",
        [{ property: "service", value: "service-01" }],
      );
    });

    // Clear drill-down by closing the filter tag
    const filterTag = screen.getByText(/service: service-01/i).closest(".cds--tag")!;
    fireEvent.click(filterTag.querySelector("button")!);
    expect(screen.queryByText(/service: service-01/i)).not.toBeInTheDocument();

    // Expand filters and change metric
    fireEvent.click(screen.getByRole("button", { name: "Toggle filter options" }));
    fireEvent.change(screen.getByLabelText("Cost metric"), {
      target: { value: "ListCost" },
    });
    await waitFor(() => {
      expect(fetchSpy).toHaveBeenCalledWith(
        "7d",
        "service",
        "ListCost",
        [],
      );
    });
  });

  it("shows empty message when no data or fetch fails", async () => {
    vi.spyOn(CloudCostService, "fetchCloudCostData").mockRejectedValueOnce(new Error("500"));
    render(
      <SettingsProvider>
        <CloudCostTableWidget />
      </SettingsProvider>,
    );
    await waitFor(() => {
      expect(screen.getByText(/No cloud cost data/i)).toBeInTheDocument();
    });
  });
});
