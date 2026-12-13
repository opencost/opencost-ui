import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import CostAllocationTable from "./cost-allocation-table";
import { AllocationFiltersProvider } from "./allocation-filters-context";
import { SettingsProvider } from "./settings-context";
import AllocationService from "~/services/allocation";
import { createMemoryStorage } from "~/test/memory-storage";

// Intent: AW-08, AW-09, AW-10, AW-11 CostAllocationTable totals row,
// sorting, pagination, drill-down breadcrumbs, clear all, and standalone filters.
describe("CostAllocationTable", () => {
  beforeEach(() => {
    vi.stubGlobal("localStorage", createMemoryStorage());
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("renders totals and rows, sorts columns, drills down Namespace -> Controller Kind, and clears chips", async () => {
    const fetchSpy = vi.spyOn(AllocationService, "fetchAllocation").mockResolvedValue({
      data: [
        {
          apps: {
            name: "apps",
            minutes: 60,
            cpuCost: 11,
            gpuCost: 2,
            ramCost: 6,
            pvCost: 2,
            sharedCost: 1,
            totalCost: 22,
            cpuCoreUsageAverage: 2,
            cpuCoreRequestAverage: 4,
            ramByteUsageAverage: 100,
            ramByteRequestAverage: 200,
            totalEfficiency: 0.5,
          },
          __idle__: { name: "__idle__", minutes: 60, cpuCost: 5, ramCost: 4, totalCost: 9 },
          __unmounted__: { name: "__unmounted__", minutes: 60, pvCost: 3, totalCost: 3 },
        },
      ],
    });

    render(
      <SettingsProvider>
        <AllocationFiltersProvider>
          <CostAllocationTable useSharedFilters={false} />
        </AllocationFiltersProvider>
      </SettingsProvider>,
    );

    await waitFor(() => {
      expect(screen.getByText("$34.00")).toBeInTheDocument();
    });
    expect(screen.getByText("Unmounted PVs")).toBeInTheDocument();
    expect(screen.getByText("Totals")).toBeInTheDocument();

    // Sort by CPU, GPU, RAM, PV, Efficiency, Total cost, and Name — asserting DOM row order
    fireEvent.click(screen.getByRole("button", { name: "CPU" }));
    fireEvent.click(screen.getByRole("button", { name: "GPU" }));
    fireEvent.click(screen.getByRole("button", { name: "RAM" }));
    fireEvent.click(screen.getByRole("button", { name: "PV" }));
    fireEvent.click(screen.getByRole("button", { name: "Efficiency" }));
    fireEvent.click(screen.getByRole("button", { name: "Total cost" }));
    fireEvent.click(screen.getByRole("button", { name: "Name" }));
    const descNames = screen.getAllByRole("row").slice(2).map((r) => r.querySelector("td")?.textContent);
    expect(descNames).toEqual(["apps", "Unmounted PVs", "__idle__"]);
    fireEvent.click(screen.getByRole("button", { name: "Name" }));
    const ascNames = screen.getAllByRole("row").slice(2).map((r) => r.querySelector("td")?.textContent);
    expect(ascNames).toEqual(["__idle__", "Unmounted PVs", "apps"]);

    // Drill down on apps -> controllerKind -> controller (kind:name) -> pod
    fireEvent.click(screen.getByText("apps"));
    await waitFor(() => {
      expect(fetchSpy).toHaveBeenCalledWith(
        "7d",
        "controllerKind",
        expect.objectContaining({
          filters: [{ property: "namespace", value: "apps" }],
        }),
      );
    });

    fetchSpy.mockResolvedValueOnce({
      data: [{ "deployment:api": { name: "deployment:api", minutes: 60, cpuCost: 5, ramCost: 5, totalCost: 10 } }],
    });
    fireEvent.click(screen.getByText("apps"));
    await waitFor(() => {
      expect(screen.getByText("deployment:api")).toBeInTheDocument();
    });
    fireEvent.click(screen.getByText("deployment:api"));
    await waitFor(() => {
      expect(fetchSpy).toHaveBeenCalledWith(
        "7d",
        "pod",
        expect.objectContaining({
          filters: expect.arrayContaining([
            { property: "controllerName", value: "api" },
          ]),
        }),
      );
    });

    // Clear all drill-down chips
    fireEvent.click(screen.getByRole("button", { name: /Clear all/i }));
    expect(screen.queryByRole("button", { name: /Clear all/i })).not.toBeInTheDocument();

    // Standalone filter controls (window, granularity, includeIdle, includeUnallocated)
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Toggle filter options" })).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole("button", { name: "Toggle filter options" }));
    fireEvent.change(screen.getByLabelText("Window"), { target: { value: "24h" } });
    await waitFor(() => {
      expect(screen.getByLabelText("Granularity")).toBeInTheDocument();
    });
    fireEvent.change(screen.getByLabelText("Granularity"), { target: { value: "hour" } });
    await waitFor(() => {
      expect(screen.getByLabelText("Include idle costs")).toBeInTheDocument();
    });
    fireEvent.click(screen.getByLabelText("Include idle costs"));
    await waitFor(() => {
      expect(screen.getByLabelText("Include unallocated costs")).toBeInTheDocument();
    });
    fireEvent.click(screen.getByLabelText("Include unallocated costs"));
    await waitFor(() => {
      expect(fetchSpy).toHaveBeenCalledWith(
        "24h",
        "namespace",
        expect.objectContaining({ accumulate: "hour", includeIdle: false }),
      );
    });
  });

  it("paginates 30+ rows and supports page navigation", async () => {
    const many: Record<string, unknown> = {};
    for (let i = 1; i <= 30; i++) {
      many[`ns-${String(i).padStart(2, "0")}`] = {
        name: `ns-${String(i).padStart(2, "0")}`,
        minutes: 60,
        cpuCost: 10,
        ramCost: 5,
        totalCost: (31 - i) * 10,
      };
    }
    vi.spyOn(AllocationService, "fetchAllocation").mockResolvedValue({
      data: [many],
    });

    render(
      <SettingsProvider>
        <CostAllocationTable />
      </SettingsProvider>,
    );

    await waitFor(() => {
      expect(screen.getByText("ns-01")).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole("button", { name: /^Next/i }));
    expect(screen.getByText("ns-26")).toBeInTheDocument();
  });

  it("shows empty message when API returns no rows", async () => {
    vi.spyOn(AllocationService, "fetchAllocation").mockResolvedValueOnce({ data: [] });
    render(
      <SettingsProvider>
        <CostAllocationTable />
      </SettingsProvider>,
    );
    await waitFor(() => {
      expect(screen.getByText("No allocation data available.")).toBeInTheDocument();
    });
  });
});
