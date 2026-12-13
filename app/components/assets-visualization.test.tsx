import { StrictMode } from "react";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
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

  // R29 (component-boundary component-boundary scope): AssetsVisualization unmounts its filter panel
  // while loading, so overlapping-response cancellation is verified at the component boundary via
  // StrictMode effect re-execution for both late success and late rejection.
  it("AS-08 (R29): ignores late out-of-order fetchAssets success and rejection after cleanup", async () => {
    let resolveStale!: (assets: Asset[]) => void;
    let resolveFresh!: (assets: Asset[]) => void;
    const stalePromise = new Promise<Asset[]>((r) => {
      resolveStale = r;
    });
    const freshPromise = new Promise<Asset[]>((r) => {
      resolveFresh = r;
    });

    const fetchSpy = vi
      .spyOn(AssetsService, "fetchAssets")
      .mockReturnValueOnce(stalePromise)
      .mockReturnValueOnce(freshPromise);

    const { unmount } = render(
      <StrictMode>
        <ThemeProvider>
          <AssetsVisualization />
        </ThemeProvider>
      </StrictMode>,
    );

    expect(fetchSpy).toHaveBeenCalledTimes(2);

    // Resolve fresh (second) call first
    await act(async () => {
      resolveFresh([
        {
          ...sampleAssets[0],
          id: "fresh-1",
          name: "fresh-node",
          totalCost: 15,
        },
      ]);
      await freshPromise;
    });
    await waitFor(() => {
      expect(screen.getAllByText("fresh-node").length).toBeGreaterThanOrEqual(1);
    });
    expect(screen.getAllByText("$15.00").length).toBeGreaterThanOrEqual(1);

    // Now resolve stale (cancelled) call out-of-order and confirm fresh state is preserved
    await act(async () => {
      resolveStale([
        {
          ...sampleAssets[0],
          id: "stale-1",
          name: "stale-node",
          totalCost: 999,
        },
      ]);
      await stalePromise;
    });
    expect(screen.getAllByText("fresh-node").length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText("$15.00").length).toBeGreaterThanOrEqual(1);
    expect(screen.queryByText("stale-node")).not.toBeInTheDocument();
    expect(screen.queryByText("$999.00")).not.toBeInTheDocument();
    unmount();

    // Also verify late out-of-order rejection from a cancelled call does not overwrite fresh data
    let rejectStale!: (err: Error) => void;
    let resolveFresh2!: (assets: Asset[]) => void;
    const staleRejectPromise = new Promise<Asset[]>((_res, rej) => {
      rejectStale = rej;
    });
    const freshPromise2 = new Promise<Asset[]>((r) => {
      resolveFresh2 = r;
    });
    fetchSpy.mockReturnValueOnce(staleRejectPromise).mockReturnValueOnce(freshPromise2);

    render(
      <StrictMode>
        <ThemeProvider>
          <AssetsVisualization />
        </ThemeProvider>
      </StrictMode>,
    );

    await act(async () => {
      resolveFresh2([
        {
          ...sampleAssets[0],
          id: "fresh-2",
          name: "fresh-after-error",
          totalCost: 25,
        },
      ]);
      await freshPromise2;
    });
    await waitFor(() => {
      expect(screen.getAllByText("fresh-after-error").length).toBeGreaterThanOrEqual(1);
    });

    await act(async () => {
      rejectStale(new Error("late stale failure"));
      await staleRejectPromise.catch(() => {});
    });
    expect(screen.getAllByText("fresh-after-error").length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText("$25.00").length).toBeGreaterThanOrEqual(1);
    expect(screen.queryByText(/Could not load assets/i)).not.toBeInTheDocument();
  });
});
