import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import ReportResultsView from "./report-results-view";
import { createDefaultReportQuery, type ReportChartType } from "~/types/report";

vi.mock("recharts", () => {
  const box = (name: string) =>
    function Stub({ children }: { children?: React.ReactNode }) {
      return <div data-testid={name}>{children}</div>;
    };
  return {
    ResponsiveContainer: box("ResponsiveContainer"),
    AreaChart: box("AreaChart"),
    Area: box("Area"),
    BarChart: box("BarChart"),
    Bar: box("Bar"),
    LineChart: box("LineChart"),
    Line: box("Line"),
    PieChart: box("PieChart"),
    Pie: box("Pie"),
    Cell: box("Cell"),
    CartesianGrid: box("CartesianGrid"),
    XAxis: box("XAxis"),
    YAxis: box("YAxis"),
    Tooltip: box("Tooltip"),
    Legend: box("Legend"),
  };
});

// Intent: RP-16, RP-18, AL-08, AL-09, AS-11, CL-15, CC-05
// ReportResultsView loading, error, empty, and populated states across all four layers and six chart types.
describe("ReportResultsView", () => {
  it("renders loading, error, and initial empty prompt states", () => {
    const query = createDefaultReportQuery("allocation");
    const { rerender } = render(
      <ReportResultsView result={null} loading error={null} query={query} />,
    );
    expect(screen.getByText("Running report...")).toBeInTheDocument();

    rerender(
      <ReportResultsView result={null} loading={false} error="HTTP 500" query={query} />,
    );
    expect(screen.getByText("HTTP 500")).toBeInTheDocument();

    rerender(
      <ReportResultsView result={null} loading={false} error={null} query={query} />,
    );
    expect(screen.getByText("Run your report")).toBeInTheDocument();
  });

  it("renders allocation results across all six chart types and empty rows", () => {
    const query = createDefaultReportQuery("allocation");
    const populated = {
      layer: "allocation" as const,
      groupingLabel: "Namespace",
      measureLabel: "Total Cost",
      rows: [{ id: "apps", name: "apps", measureValue: 22, measureDisplayValue: "$22.00" }],
      totalValue: 22,
      totalDisplayValue: "$22.00",
      timeSeries: {
        seriesKeys: ["apps", "Other"],
        points: [{ label: "Dec 10", values: { apps: 22, Other: 0 } }],
      },
    };

    const expectedRenderer: Record<ReportChartType, string | null> = {
      bar: "BarChart",
      stackedBar: "BarChart",
      line: "LineChart",
      stackedArea: "AreaChart",
      pie: "PieChart",
      table: null,
    };
    const { rerender } = render(
      <ReportResultsView result={populated} loading={false} error={null} query={query} />,
    );

    for (const [chartType, rendererId] of Object.entries(expectedRenderer) as [
      ReportChartType,
      string | null,
    ][]) {
      rerender(
        <ReportResultsView
          result={populated}
          loading={false}
          error={null}
          query={{ ...query, chartType }}
        />,
      );
      expect(screen.getByText("Total Cost by Namespace")).toBeInTheDocument();
      expect(screen.getAllByText("$22.00").length).toBeGreaterThanOrEqual(1);
      if (rendererId) {
        expect(screen.getByTestId(rendererId)).toBeInTheDocument();
      } else {
        expect(screen.queryByTestId("BarChart")).not.toBeInTheDocument();
        expect(screen.queryByTestId("PieChart")).not.toBeInTheDocument();
      }
    }

    rerender(
      <ReportResultsView
        result={{ ...populated, rows: [], totalValue: 0, totalDisplayValue: "$0.00" }}
        loading={false}
        error={null}
        query={query}
      />,
    );
    expect(screen.getByText("No data found for the selected window and filters.")).toBeInTheDocument();
    expect(screen.getByText("No rows to display")).toBeInTheDocument();
  });

  it("renders Cloud Cost, Infrastructure Assets, and External Cost results", () => {
    const cloudQuery = createDefaultReportQuery("cloudCost");
    const { rerender } = render(
      <ReportResultsView
        loading={false}
        error={null}
        query={{ ...cloudQuery, chartType: "pie" }}
        result={{
          layer: "cloudCost",
          groupingLabel: "Provider",
          metricLabel: "AmortizedNetCost",
          rows: [{ id: "AWS", name: "AWS", cost: 100, costDisplay: "$100.00", kubernetesPercent: 42.6 }],
          totalValue: 100,
          totalDisplayValue: "$100.00",
          timeSeries: { seriesKeys: ["AWS", "Other"], points: [{ label: "Dec 10", values: { AWS: 100, Other: 0 } }] },
        }}
      />,
    );
    expect(screen.getByText("Cloud Cost by Provider")).toBeInTheDocument();
    expect(screen.getByText("43%")).toBeInTheDocument();

    const assetsQuery = createDefaultReportQuery("infraAssets");
    rerender(
      <ReportResultsView
        loading={false}
        error={null}
        query={{ ...assetsQuery, chartType: "bar" }}
        result={{
          layer: "infraAssets",
          groupingLabel: "Asset Type",
          assets: [
            {
              id: "n1",
              name: "worker-1",
              type: "Node",
              provider: "AWS",
              cluster: "east",
              region: "us-east-1",
              category: "Compute",
              cpuCores: 4,
              ramBytes: 8e9,
              cpuCoreHours: 96,
              cpuCost: 10,
              ramCost: 5,
              totalCost: 20,
              cpuUtilization: 50,
              ramUtilization: 60,
              carbonEmissions: 10,
              preemptible: false,
              lastModified: "2026-12-11",
            },
          ],
          totalValue: 20,
          totalDisplayValue: "$20.00",
          totalCarbon: 10,
          typeTotals: [{ type: "Node", count: 1, totalCost: 20, totalCostDisplay: "$20.00" }],
        }}
      />,
    );
    expect(screen.getByText("Infrastructure Assets by Asset Type")).toBeInTheDocument();
    expect(screen.getByText("worker-1")).toBeInTheDocument();

    const extQuery = createDefaultReportQuery("externalCost");
    rerender(
      <ReportResultsView
        loading={false}
        error={null}
        query={{ ...extQuery, chartType: "pie" }}
        result={{
          layer: "externalCost",
          groupingLabel: "Domain",
          costType: "blended",
          rows: [{ id: "dd", name: "datadog", costType: "billed", cost: 55, costDisplay: "$55.00" }],
          totalValue: 55,
          totalDisplayValue: "$55.00",
          timeSeries: { seriesKeys: ["datadog", "Other"], points: [{ label: "Dec 10", values: { datadog: 55, Other: 0 } }] },
        }}
      />,
    );
    expect(screen.getByText("External Cost by Domain")).toBeInTheDocument();
    expect(screen.getByText("datadog")).toBeInTheDocument();
  });
});
