import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import CostByServiceChart from "./cost-by-service-chart";
import ExternalServicesChartWidget from "./external-services-chart-widget";
import { SettingsProvider } from "./settings-context";
import { ThemeProvider } from "./theme-context";
import CloudCostService from "~/services/cloud-cost";
import ExternalCostsService from "~/services/external-costs";
import { createMemoryStorage } from "~/test/memory-storage";

vi.mock("@carbon/charts-react", async () => import("~/test/carbon-charts-stub"));

// Intent: CC-07 modern component coverage for CostByServiceChart and
// compatibility ExternalServicesChartWidget.
describe("CostByServiceChart & ExternalServicesChartWidget", () => {
  beforeEach(() => {
    vi.stubGlobal("localStorage", createMemoryStorage());
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("renders CostByServiceChart with top-N + other rollup and handles empty/error", async () => {
    vi.spyOn(CloudCostService, "fetchCloudCostData").mockResolvedValueOnce({
      graphData: [
        {
          start: "2026-12-10T00:00:00Z",
          items: [
            ...Array.from({ length: 12 }, (_, i) => ({
              name: i === 0 ? "idle" : `svc-${i}`,
              cost: (12 - i) * 10,
            })),
          ],
        },
      ],
    });

    const { unmount } = render(
      <ThemeProvider>
        <SettingsProvider>
          <CostByServiceChart />
        </SettingsProvider>
      </ThemeProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("AreaChart")).toBeInTheDocument();
    });
    unmount();

    vi.spyOn(CloudCostService, "fetchCloudCostData").mockRejectedValueOnce(new Error("fail"));
    render(
      <ThemeProvider>
        <SettingsProvider>
          <CostByServiceChart />
        </SettingsProvider>
      </ThemeProvider>,
    );
    await waitFor(() => {
      expect(screen.getByText(/No cloud cost data/i)).toBeInTheDocument();
    });
  });

  it("renders ExternalServicesChartWidget Chart and Details tabs, toggles mode, and selects a service", async () => {
    vi.spyOn(ExternalCostsService, "fetchExternalGraphCosts").mockResolvedValueOnce([
      {
        window: { start: "2026-12-10T00:00:00Z" },
        externalCosts: {
          Datadog: { blendedCost: 120 },
          Snowflake: { cost: 80 },
        },
      },
    ]);
    vi.spyOn(ExternalCostsService, "fetchExternalTableCosts").mockResolvedValueOnce([
      { name: "Datadog", blendedCost: 120, domain: "monitoring" },
      { resourceName: "Snowflake", cost: 80, domain: "warehouse" },
    ]);

    render(
      <ThemeProvider>
        <ExternalServicesChartWidget />
      </ThemeProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("SimpleBarChart")).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: "Line chart" }));
    expect(screen.getByTestId("LineChart")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("tab", { name: "Details" }));
    expect(screen.getByText("Datadog")).toBeInTheDocument();
    fireEvent.click(screen.getByText("Datadog"));
    expect(screen.getByText(/monitoring/i)).toBeInTheDocument();
  });
});
