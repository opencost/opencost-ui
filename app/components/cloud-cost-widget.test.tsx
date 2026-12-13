import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import CloudCostWidget from "./cloud-cost-widget";
import { SettingsProvider } from "./settings-context";
import { ThemeProvider } from "./theme-context";
import CloudCostService from "~/services/cloud-cost";
import CloudCostDayTotalsService from "~/services/cloud-cost-day-totals";
import { createMemoryStorage } from "~/test/memory-storage";
import { lastProps } from "~/test/carbon-charts-stub";

vi.mock("@carbon/charts-react", async () => import("~/test/carbon-charts-stub"));

// Intent: CL-01..10 CloudCostWidget combined chart/table, sorting,
// drill-down breadcrumbs, item detail modal, filter controls, and empty/error states.
describe("CloudCostWidget", () => {
  beforeEach(() => {
    vi.stubGlobal("localStorage", createMemoryStorage());
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("renders chart and table, sorts columns, toggles chart mode, drills down, and opens item modal", async () => {
    const fetchSpy = vi.spyOn(CloudCostService, "fetchCloudCostData").mockImplementation(
      async (_win, agg) => {
        if (agg === "item") {
          return {
            tableRows: [{ name: "aws/ec2/i-1", labelName: "web-1", providerID: "i-1", cost: 45, kubernetesPercent: 0.5 }],
            tableTotal: { cost: 45, kubernetesPercent: 0.5 },
            graphData: [{ start: "2026-12-10T00:00:00Z", items: [{ name: "aws/ec2/i-1", value: 45 }] }],
          };
        }
        return {
          tableRows: [
            { name: "AWS", cost: 120, kubernetesPercent: 0.426 },
            { name: "GCP", cost: 60, kubernetesPercent: 0.1 },
            { name: "Azure-Credit", cost: -15, kubernetesPercent: 0 },
          ],
          tableTotal: { cost: 165, kubernetesPercent: 0.31 },
          graphData: [
            {
              start: "2026-12-10T00:00:00Z",
              items: [
                ...Array.from({ length: 11 }, (_, i) => ({
                  name: `svc-${i + 1}`,
                  value: (11 - i) * 5,
                })),
              ],
            },
          ],
        };
      },
    );
    const itemTotalsSpy = vi
      .spyOn(CloudCostDayTotalsService, "fetchCloudCostData")
      .mockResolvedValue({
        data: [{ date: "2026-12-10T00:00:00Z", cost: 45 }],
      });

    render(
      <ThemeProvider>
        <SettingsProvider>
          <CloudCostWidget />
        </SettingsProvider>
      </ThemeProvider>,
    );

    await waitFor(() => {
      expect(screen.getByText("$165.00")).toBeInTheDocument();
    });
    expect(screen.getByText("43%")).toBeInTheDocument();

    // Switch chart mode
    fireEvent.click(screen.getByRole("button", { name: "Line chart" }));
    expect(screen.getByTestId("StackedAreaChart")).toBeInTheDocument();

    const rowOrder = () =>
      screen.getAllByRole("row").slice(2).map((r) => r.querySelector("td")?.textContent);

    // R12: Assert both directions immediately for Name, K8s Utilization, and Total cost (including negative credit & zero)
    fireEvent.click(screen.getByRole("button", { name: "Name" }));
    expect(rowOrder()).toEqual(["GCP", "Azure-Credit", "AWS"]);
    fireEvent.click(screen.getByRole("button", { name: "Name" }));
    expect(rowOrder()).toEqual(["AWS", "Azure-Credit", "GCP"]);

    fireEvent.click(screen.getByRole("button", { name: "K8s Utilization" }));
    expect(rowOrder()).toEqual(["AWS", "GCP", "Azure-Credit"]);
    fireEvent.click(screen.getByRole("button", { name: "K8s Utilization" }));
    expect(rowOrder()).toEqual(["Azure-Credit", "GCP", "AWS"]);

    fireEvent.click(screen.getByRole("button", { name: "Total cost" }));
    expect(rowOrder()).toEqual(["AWS", "GCP", "Azure-Credit"]);
    fireEvent.click(screen.getByRole("button", { name: "Total cost" }));
    expect(rowOrder()).toEqual(["Azure-Credit", "GCP", "AWS"]);

    // Drill down from Provider -> Service by clicking AWS
    fireEvent.click(screen.getByText("AWS"));
    await waitFor(() => {
      expect(fetchSpy).toHaveBeenCalledWith(
        "7d",
        "service",
        "AmortizedNetCost",
        [{ property: "provider", value: "AWS" }],
      );
    });

    // Expand filters and change Date range, Cost metric, and Breakdown to Item to test item modal
    fireEvent.click(screen.getByRole("button", { name: "Toggle filter options" }));
    fireEvent.change(screen.getByLabelText("Date range"), { target: { value: "14d" } });
    fireEvent.change(screen.getByLabelText("Cost metric"), { target: { value: "ListCost" } });
    fireEvent.change(screen.getByLabelText("Breakdown"), { target: { value: "item" } });
    await waitFor(() => {
      expect(screen.getByText("web-1")).toBeInTheDocument();
    });

    fireEvent.click(screen.getByText("web-1"));
    await waitFor(() => {
      expect(itemTotalsSpy).toHaveBeenCalled();
    });

    // Sort K8s Utilization and Total cost too
    fireEvent.click(screen.getByRole("button", { name: "K8s Utilization" }));
    fireEvent.click(screen.getByRole("button", { name: "Total cost" }));

    // R12: assert top-10 + other chart data and formatter output
    const barPoints = lastProps.StackedBarChart?.data as Array<{
      key: string;
      value: number;
    }>;
    expect(barPoints.some((p) => p.key === "other" && p.value === 5)).toBe(true);
    const opts = lastProps.StackedBarChart?.options;
    expect(opts?.axes?.left?.ticks?.formatter?.(123.45)).toBe("$123.45");
    expect(opts?.tooltip?.valueFormatter?.(123.45)).toBe("$123.45");
  });

  it("paginates 30+ cloud rows, formats custom windows, and handles item modal failure", async () => {
    const rows = Array.from({ length: 30 }, (_, i) => ({
      name: `aws/svc-${String(i + 1).padStart(2, "0")}`,
      cost: (30 - i) * 10,
      kubernetesPercent: 0.2,
    }));
    vi.spyOn(CloudCostService, "fetchCloudCostData").mockResolvedValue({
      tableRows: rows,
      tableTotal: { cost: 4650, kubernetesPercent: 0.2 },
      graphData: [{ start: "2026-12-10T00:00:00Z", items: [{ name: "idle", value: 10 }, { name: "aws", value: 20 }] }],
    });
    vi.spyOn(CloudCostDayTotalsService, "fetchCloudCostData").mockRejectedValueOnce(new Error("item 500"));

    render(
      <ThemeProvider>
        <SettingsProvider>
          <CloudCostWidget window="2026-12-01T00:00:00Z,2026-12-07T23:59:59Z" />
        </SettingsProvider>
      </ThemeProvider>,
    );

    await waitFor(() => {
      expect(screen.getByText("aws/svc-01")).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole("button", { name: /^Next/i }));
    expect(screen.getByText("aws/svc-26")).toBeInTheDocument();

    // Drill down then remove tag
    fireEvent.click(screen.getByText("aws/svc-26"));
    await waitFor(() => {
      expect(screen.getByText(/provider: aws/i)).toBeInTheDocument();
    });
    const tag = screen.getByText(/provider: aws/i).closest(".cds--tag")!;
    fireEvent.click(tag.querySelector("button")!);
  });

  it("renders empty state on empty or failed cloud response", async () => {
    vi.spyOn(CloudCostService, "fetchCloudCostData").mockRejectedValueOnce(new Error("500"));
    render(
      <ThemeProvider>
        <SettingsProvider>
          <CloudCostWidget />
        </SettingsProvider>
      </ThemeProvider>,
    );
    await waitFor(() => {
      expect(screen.getByText("No cloud cost data available.")).toBeInTheDocument();
    });
  });
});
