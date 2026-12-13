import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import AssetsVisualization from "./assets-visualization";
import { ThemeProvider } from "./theme-context";
import AssetsService from "~/services/assets";
import type { Asset } from "~/lib/assets-api";
import { createMemoryStorage } from "~/test/memory-storage";

vi.mock("@carbon/charts-react", async () => import("~/test/carbon-charts-stub"));

// Intent: AS-01..08 AssetsVisualization summary cards, type tabs,
// chart mode toggle, CSV export, filter changes, empty and error states.
describe("AssetsVisualization", () => {
  const sampleAssets: Asset[] = [
    {
      id: "n1",
      name: "worker-alpha",
      type: "Node",
      provider: "AWS",
      cluster: "east",
      region: "us-east-1",
      category: "Compute",
      nodeType: "m6i.xlarge",
      cpuCores: 4,
      ramBytes: 16 * 1024 ** 3,
      cpuCoreHours: 96,
      cpuCost: 14,
      ramCost: 6,
      totalCost: 20,
      cpuUtilization: 60,
      ramUtilization: 40,
      carbonEmissions: 10,
      preemptible: true,
      lastModified: "2026-12-11",
      ip: "10.0.1.1",
    },
    {
      id: "d1",
      name: "pvc-orders",
      type: "Disk",
      provider: "AWS",
      cluster: "east",
      region: "us-east-1",
      category: "Storage",
      cpuCores: 0,
      ramBytes: 4.5 * 1024 ** 3,
      cpuCoreHours: 0,
      cpuCost: 0,
      ramCost: 0,
      totalCost: 10,
      cpuUtilization: null,
      ramUtilization: null,
      carbonEmissions: 5,
      preemptible: false,
      lastModified: "2026-12-11",
    },
  ];

  beforeEach(() => {
    vi.stubGlobal("localStorage", createMemoryStorage());
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("renders summary cards, filters by type tab, toggles chart mode, exports CSV, and changes filters", async () => {
    const fetchSpy = vi
      .spyOn(AssetsService, "fetchAssets")
      .mockResolvedValue(sampleAssets);

    const createUrlSpy = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:assets");
    const revokeSpy = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});

    render(
      <ThemeProvider>
        <AssetsVisualization />
      </ThemeProvider>,
    );

    await waitFor(() => {
      expect(screen.getAllByText("worker-alpha").length).toBeGreaterThanOrEqual(1);
    });
    expect(screen.getByText("$30.00")).toBeInTheDocument();
    expect(screen.getByText("50%")).toBeInTheDocument();
    expect(screen.getAllByText("Preemptible").length).toBeGreaterThanOrEqual(1);

    // Switch to Disk tab
    fireEvent.click(screen.getByRole("tab", { name: /Disk/i }));
    expect(screen.getAllByText("$10.00").length).toBeGreaterThanOrEqual(1);

    // Switch chart mode
    fireEvent.click(screen.getByRole("button", { name: "Line chart" }));
    expect(screen.getByTestId("LineChart")).toBeInTheDocument();

    // Export CSV
    fireEvent.click(screen.getByRole("button", { name: /Export CSV/i }));
    expect(createUrlSpy).toHaveBeenCalledTimes(1);
    expect(revokeSpy).toHaveBeenCalledWith("blob:assets");

    // Expand filters and change window
    fireEvent.click(screen.getByRole("button", { name: "Toggle filter options" }));
    fireEvent.change(screen.getByLabelText("Window"), { target: { value: "14d" } });
    await waitFor(() => {
      expect(fetchSpy).toHaveBeenCalledWith("14d", "assetType", expect.any(Object));
    });
  });

  it("shows empty state and connection error state cleanly", async () => {
    vi.spyOn(AssetsService, "fetchAssets").mockResolvedValueOnce([]);
    const { unmount } = render(
      <ThemeProvider>
        <AssetsVisualization />
      </ThemeProvider>,
    );
    await waitFor(() => {
      expect(screen.getByText(/No assets returned for this window/i)).toBeInTheDocument();
    });
    unmount();

    vi.spyOn(AssetsService, "fetchAssets").mockRejectedValueOnce(new Error("boom"));
    render(
      <ThemeProvider>
        <AssetsVisualization />
      </ThemeProvider>,
    );
    await waitFor(() => {
      expect(screen.getByText(/Could not load assets/i)).toBeInTheDocument();
    });
  });
});
