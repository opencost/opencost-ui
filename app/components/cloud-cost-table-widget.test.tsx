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

  it("loads service breakdown by default, sorts numeric and name columns in both directions, drills down, and clears breadcrumbs", async () => {
    const rows = [
      { name: "service-01", cost: 300, kubernetesPercent: 0.25 },
      { name: "service-02", cost: 100, kubernetesPercent: 0.8 },
      { name: "service-03", cost: -25, kubernetesPercent: 0 },
    ];

    const fetchSpy = vi.spyOn(CloudCostService, "fetchCloudCostData").mockResolvedValue({
      tableRows: rows,
      tableTotal: { cost: 375, kubernetesPercent: 0.35 },
      graphData: [],
    });

    render(
      <SettingsProvider>
        <CloudCostTableWidget />
      </SettingsProvider>,
    );

    await waitFor(() => {
      expect(screen.getByText("service-01")).toBeInTheDocument();
    });
    expect(screen.getByText("$375.00")).toBeInTheDocument();

    const rowOrder = () =>
      screen.getAllByRole("row").slice(2).map((r) => r.querySelector("td")?.textContent);

    // R12: Assert both sort directions immediately for K8s Utilization, Total cost (with credit), and Name
    fireEvent.click(screen.getByRole("button", { name: "K8s Utilization" }));
    expect(rowOrder()).toEqual(["service-02", "service-01", "service-03"]);
    fireEvent.click(screen.getByRole("button", { name: "K8s Utilization" }));
    expect(rowOrder()).toEqual(["service-03", "service-01", "service-02"]);

    fireEvent.click(screen.getByRole("button", { name: "Total cost" }));
    expect(rowOrder()).toEqual(["service-01", "service-02", "service-03"]);
    fireEvent.click(screen.getByRole("button", { name: "Total cost" }));
    expect(rowOrder()).toEqual(["service-03", "service-02", "service-01"]);

    fireEvent.click(screen.getByRole("button", { name: "Name" }));
    expect(rowOrder()).toEqual(["service-03", "service-02", "service-01"]);
    fireEvent.click(screen.getByRole("button", { name: "Name" }));
    expect(rowOrder()).toEqual(["service-01", "service-02", "service-03"]);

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
