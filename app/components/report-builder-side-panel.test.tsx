import { useState } from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import ReportBuilderSidePanel from "./report-builder-side-panel";
import { createDefaultReportQuery, type Report } from "~/types/report";

// Intent: RP-16, RP-17, RP-18, AL-03, AL-04, AL-06, AS-09, CL-12, CC-01
// Controlled-state ReportBuilderSidePanel assertions verifying exact query payload
// mutations across all four data sources, measures/groupings/filters, and UTC date ranges.
function makeReport(layer: Report["query"]["layer"]): Report {
  return {
    id: "r-1",
    name: "Builder Test",
    description: "",
    tags: [],
    owner: "You",
    visibility: "public",
    favorite: false,
    query: createDefaultReportQuery(layer),
    createdAt: "2026-12-10T00:00:00Z",
    updatedAt: "2026-12-10T00:00:00Z",
  };
}

function StatefulSidePanel({
  initial,
  onSnapshot,
  onRun = vi.fn(),
  isRunning = false,
  initialAutoRun = false,
}: {
  initial: Report;
  onSnapshot: (report: Report) => void;
  onRun?: () => void;
  isRunning?: boolean;
  initialAutoRun?: boolean;
}) {
  const [report, setReport] = useState<Report>(initial);
  const [autoRun, setAutoRun] = useState(initialAutoRun);
  return (
    <ReportBuilderSidePanel
      report={report}
      onUpdate={(updates) => {
        setReport((prev) => {
          const next = { ...prev, ...updates };
          onSnapshot(next);
          return next;
        });
      }}
      onRun={onRun}
      isRunning={isRunning}
      autoRun={autoRun}
      onAutoRunChange={setAutoRun}
    />
  );
}

describe("ReportBuilderSidePanel", () => {
  it("mutates Allocation measures, groupings, filters, custom UTC dates, chartType, and layer with exact payloads", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-03-09T12:00:00Z"));
    try {
      let latest = makeReport("allocation");
      expect(latest.query.window).toBe("2026-03-08T00:00:00Z,2026-03-08T23:59:59Z");
      const onRun = vi.fn();

      render(
        <StatefulSidePanel
          initial={latest}
          onSnapshot={(r) => {
            latest = r;
          }}
          onRun={onRun}
        />,
      );

      const autoRunBox = screen.getByLabelText("Auto Run") as HTMLInputElement;
      expect(autoRunBox.checked).toBe(false);
      fireEvent.click(autoRunBox);
      expect(autoRunBox.checked).toBe(true);

      const windowPreset = document.querySelector<HTMLSelectElement>("#report-window-preset")!;
      fireEvent.change(windowPreset, { target: { value: "today" } });
      expect(latest.query.window).toBe("2026-03-09T00:00:00Z,2026-03-09T23:59:59Z");

      const allocGran = document.querySelector<HTMLSelectElement>("#report-granularity")!;
      fireEvent.change(allocGran, { target: { value: "week" } });
      expect(latest.query).toMatchObject({ layer: "allocation", accumulate: "week" });

      // Add Measure picks first unused option (cpuCost)
      fireEvent.click(screen.getByRole("button", { name: /\+ Add Measure/i }));
      expect(latest.query.layer).toBe("allocation");
      if (latest.query.layer === "allocation") {
        expect(latest.query.measures).toEqual(["totalCost", "cpuCost"]);
      }
      const measureSelects = screen
        .getAllByRole("combobox")
        .filter((el) =>
          Array.from((el as HTMLSelectElement).options ?? []).some((o) => o.value === "ramCost"),
        );
      fireEvent.change(measureSelects[1], { target: { value: "ramCost" } });
      if (latest.query.layer === "allocation") {
        expect(latest.query.measures).toEqual(["totalCost", "ramCost"]);
      }

      // Add Grouping picks first unused option (cluster)
      fireEvent.click(screen.getByRole("button", { name: /\+ Add Grouping/i }));
      if (latest.query.layer === "allocation") {
        expect(latest.query.groupings).toEqual(["namespace", "cluster"]);
      }

      // Add Filter Group defaults to cluster with empty value
      fireEvent.click(screen.getByRole("button", { name: /\+ Add Filter Group/i }));
      expect(latest.query.filters).toEqual([{ property: "cluster", value: "" }]);
      const filterPropSelect = screen
        .getAllByRole("combobox")
        .find((el) => (el as HTMLSelectElement).value === "cluster")!;
      fireEvent.change(filterPropSelect, { target: { value: "namespace" } });
      expect(latest.query.filters).toEqual([{ property: "namespace", value: "" }]);
      const valInput = screen.getByPlaceholderText("Value");
      fireEvent.change(valInput, { target: { value: "prod" } });
      fireEvent.blur(valInput);
      expect(latest.query.filters).toEqual([{ property: "namespace", value: "prod" }]);

    // Remove second measure, second grouping, and filter
    fireEvent.click(screen.getByRole("button", { name: "Remove measure 2" }));
    fireEvent.click(screen.getByRole("button", { name: "Remove grouping 2" }));
    fireEvent.click(screen.getByRole("button", { name: /Remove filter/i }));
    if (latest.query.layer === "allocation") {
      expect(latest.query.measures).toEqual(["totalCost"]);
      expect(latest.query.groupings).toEqual(["namespace"]);
      expect(latest.query.filters).toEqual([]);
    }

    // Toggle Idle & Unallocated
    fireEvent.click(screen.getByLabelText("Include idle costs"));
    fireEvent.click(screen.getByLabelText("Include unallocated costs"));
    if (latest.query.layer === "allocation") {
      expect(latest.query.includeIdle).toBe(false);
      expect(latest.query.includeUnallocated).toBe(false);
    }

    // Custom UTC date range
    const datePreset = screen
      .getAllByRole("combobox")
      .find((el) =>
        Array.from((el as HTMLSelectElement).options ?? []).some(
          (o) => o.value === "custom",
        ),
      );
    expect(datePreset).toBeDefined();
    fireEvent.change(datePreset!, { target: { value: "custom" } });
    const dateInputs = document.querySelectorAll<HTMLInputElement>('input[type="date"]');
    expect(dateInputs).toHaveLength(2);
    fireEvent.change(dateInputs[0], { target: { value: "2026-12-01" } });
    fireEvent.change(dateInputs[1], { target: { value: "2026-12-05" } });
    expect(latest.query.window).toBe(
      "2026-12-01T00:00:00Z,2026-12-05T23:59:59Z",
    );

    // Chart Type -> table
    const chartSelect = screen
      .getAllByRole("combobox")
      .find((el) =>
        Array.from((el as HTMLSelectElement).options ?? []).some(
          (o) => o.value === "stackedArea",
        ),
      );
    expect(chartSelect).toBeDefined();
    fireEvent.change(chartSelect!, { target: { value: "table" } });
    expect(latest.query.chartType).toBe("table");

    // Manual Run Report button
    fireEvent.click(screen.getByRole("button", { name: "Run Report" }));
    expect(onRun).toHaveBeenCalledTimes(1);

    // Switch Data Source -> cloudCost resets query to Cloud defaults
    const layerSelect = screen
      .getAllByRole("combobox")
      .find((el) =>
        Array.from((el as HTMLSelectElement).options ?? []).some(
          (o) => o.value === "cloudCost",
        ),
      );
    expect(layerSelect).toBeDefined();
    fireEvent.change(layerSelect!, { target: { value: "cloudCost" } });
    expect(latest.query.layer).toBe("cloudCost");
    expect(screen.getByText("Cloud Settings")).toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it("updates Cloud Cost, Infrastructure Assets, and External Cost layer settings and normalizes legacy window", () => {
    let latest = makeReport("cloudCost");
    const { unmount } = render(
      <StatefulSidePanel
        initial={latest}
        onSnapshot={(r) => {
          latest = r;
        }}
      />,
    );
    const metricSelect = document.querySelector<HTMLSelectElement>("#report-cloud-metric")!;
    fireEvent.change(metricSelect, { target: { value: "ListCost" } });
    const cloudGrouping = document.querySelector<HTMLSelectElement>("#report-cloud-grouping")!;
    fireEvent.change(cloudGrouping, { target: { value: "service" } });
    const cloudGran = document.querySelector<HTMLSelectElement>("#report-granularity")!;
    fireEvent.change(cloudGran, { target: { value: "month" } });
    expect(latest.query).toMatchObject({
      layer: "cloudCost",
      costMetric: "ListCost",
      aggregateBy: "service",
      accumulate: "month",
    });
    unmount();

    let assetLatest = makeReport("infraAssets");
    const { unmount: u2 } = render(
      <StatefulSidePanel
        initial={assetLatest}
        onSnapshot={(r) => {
          assetLatest = r;
        }}
      />,
    );
    expect(screen.getByText("Assets Settings")).toBeInTheDocument();
    expect(screen.getByText(/Granularity is automatic/i)).toBeInTheDocument();
    const assetGrouping = document.querySelector<HTMLSelectElement>("#report-assets-grouping")!;
    fireEvent.change(assetGrouping, { target: { value: "cluster" } });
    fireEvent.click(screen.getByLabelText("Include idle costs"));
    expect(assetLatest.query).toMatchObject({
      layer: "infraAssets",
      aggregateBy: "cluster",
      includeIdle: false,
    });
    u2();

    let extLatest = makeReport("externalCost");
    const { unmount: u3 } = render(
      <StatefulSidePanel
        initial={extLatest}
        onSnapshot={(r) => {
          extLatest = r;
        }}
        isRunning
      />,
    );
    expect(screen.getByText("External Cost Settings")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Running..." })).toBeDisabled();
    fireEvent.change(document.querySelector<HTMLSelectElement>("#report-external-grouping")!, {
      target: { value: "accountName" },
    });
    fireEvent.change(document.querySelector<HTMLSelectElement>("#report-external-cost-type")!, {
      target: { value: "billed" },
    });
    fireEvent.change(document.querySelector<HTMLSelectElement>("#report-external-sort-by")!, {
      target: { value: "aggregate" },
    });
    fireEvent.change(document.querySelector<HTMLSelectElement>("#report-external-sort-direction")!, {
      target: { value: "asc" },
    });
    expect(extLatest.query).toMatchObject({
      layer: "externalCost",
      aggregateBy: "accountName",
      costType: "billed",
      sortBy: "aggregate",
      sortDirection: "asc",
    });
    u3();

    // Legacy shorthand window ("7d") normalizes to UTC range on mount
    const legacy = makeReport("allocation");
    legacy.query.window = "7d";
    const onLegacyUpdate = vi.fn();
    render(
      <ReportBuilderSidePanel
        report={legacy}
        onUpdate={onLegacyUpdate}
        onRun={vi.fn()}
        isRunning={false}
        autoRun
        onAutoRunChange={vi.fn()}
      />,
    );
    expect(onLegacyUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        query: expect.objectContaining({
          window: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T00:00:00Z,\d{4}-\d{2}-\d{2}T23:59:59Z$/),
        }),
      }),
    );
  });
});
