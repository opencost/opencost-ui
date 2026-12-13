import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import ReportBuilderSidePanel from "./report-builder-side-panel";
import { createDefaultReportQuery, type Report } from "~/types/report";

// Intent: RP-16, RP-17, RP-18, AL-03, AL-04, AL-06, AS-09, CL-12, CC-01
// ReportBuilderSidePanel controls across all four data sources, measures/groupings/filters, and date presets.
describe("ReportBuilderSidePanel", () => {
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

  it("handles Allocation measures, groupings, filters, custom dates, auto-run toggle, and manual Run", () => {
    const onUpdate = vi.fn();
    const onRun = vi.fn();
    const onAutoRunChange = vi.fn();

    render(
      <ReportBuilderSidePanel
        report={makeReport("allocation")}
        onUpdate={onUpdate}
        onRun={onRun}
        isRunning={false}
        autoRun={false}
        onAutoRunChange={onAutoRunChange}
      />,
    );

    // Add Measure & Add Grouping & Add Filter Group
    fireEvent.click(screen.getByRole("button", { name: /\+ Add Measure/i }));
    expect(onUpdate).toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: /\+ Add Grouping/i }));
    fireEvent.click(screen.getByRole("button", { name: /\+ Add Filter Group/i }));

    // Toggle Idle & Unallocated
    fireEvent.click(screen.getByLabelText("Include idle costs"));
    fireEvent.click(screen.getByLabelText("Include unallocated costs"));

    // Toggle Auto Run and click Run Report
    fireEvent.click(screen.getByLabelText("Auto Run"));
    expect(onAutoRunChange).toHaveBeenCalledWith(true);

    fireEvent.click(screen.getByRole("button", { name: "Run Report" }));
    expect(onRun).toHaveBeenCalledTimes(1);

    // Switch Date range preset to Custom and enter custom UTC start/end dates
    const allSelects = screen.getAllByRole("combobox");
    const datePresetSelect = allSelects.find((s) =>
      Array.from((s as HTMLSelectElement).options ?? []).some((o) => o.value === "custom"),
    );
    if (datePresetSelect) {
      fireEvent.change(datePresetSelect, { target: { value: "last7" } });
      fireEvent.change(datePresetSelect, { target: { value: "custom" } });
    }
    const dateInputs = document.querySelectorAll('input[type="date"]');
    if (dateInputs.length === 2) {
      fireEvent.change(dateInputs[0], { target: { value: "2026-12-01" } });
      fireEvent.change(dateInputs[1], { target: { value: "2026-12-05" } });
    }

    // Switch Data Source to cloudCost
    const layerSelect = allSelects.find((s) =>
      Array.from((s as HTMLSelectElement).options ?? []).some((o) => o.value === "cloudCost"),
    );
    if (layerSelect) {
      fireEvent.change(layerSelect, { target: { value: "cloudCost" } });
    }

    // Switch Chart Type to table
    const chartSelect = allSelects.find((s) =>
      Array.from((s as HTMLSelectElement).options ?? []).some((o) => o.value === "stackedArea"),
    );
    if (chartSelect) {
      fireEvent.change(chartSelect, { target: { value: "table" } });
    }
  });

  it("edits multi-measure, multi-grouping, and filter rules in Allocation mode", () => {
    const onUpdate = vi.fn();
    const report = makeReport("allocation");
    if (report.query.layer === "allocation") {
      report.query.measures = ["totalCost", "cpuCost"];
      report.query.groupings = ["cluster", "namespace"];
      report.query.filters = [{ property: "cluster", value: "east" }];
    }

    render(
      <ReportBuilderSidePanel
        report={report}
        onUpdate={onUpdate}
        onRun={vi.fn()}
        isRunning={false}
        autoRun
        onAutoRunChange={vi.fn()}
      />,
    );

    // Remove second measure and second grouping and filter
    fireEvent.click(screen.getByRole("button", { name: "Remove measure 2" }));
    fireEvent.click(screen.getByRole("button", { name: "Remove grouping 2" }));
    fireEvent.click(screen.getByRole("button", { name: /Remove filter/i }));
    expect(onUpdate.mock.calls.length).toBeGreaterThanOrEqual(3);

    // Also test legacy shorthand window ("7d") normalization on mount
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
    expect(onLegacyUpdate).toHaveBeenCalled();
  });

  it("renders Cloud Cost, Infrastructure Assets, and External Cost layer-specific settings", () => {
    const onUpdate = vi.fn();
    const { rerender } = render(
      <ReportBuilderSidePanel
        report={makeReport("cloudCost")}
        onUpdate={onUpdate}
        onRun={vi.fn()}
        isRunning={false}
        autoRun
        onAutoRunChange={vi.fn()}
      />,
    );
    expect(screen.getByText("Cloud Settings")).toBeInTheDocument();
    for (const sel of screen.getAllByRole("combobox")) {
      const opts = Array.from((sel as HTMLSelectElement).options ?? []);
      if (opts.length > 1) {
        fireEvent.change(sel, { target: { value: opts[1].value } });
      }
    }

    rerender(
      <ReportBuilderSidePanel
        report={makeReport("infraAssets")}
        onUpdate={onUpdate}
        onRun={vi.fn()}
        isRunning={false}
        autoRun
        onAutoRunChange={vi.fn()}
      />,
    );
    expect(screen.getByText("Assets Settings")).toBeInTheDocument();
    expect(screen.getByText(/Granularity is automatic/i)).toBeInTheDocument();
    fireEvent.click(screen.getByLabelText("Include idle costs"));
    for (const sel of screen.getAllByRole("combobox")) {
      const opts = Array.from((sel as HTMLSelectElement).options ?? []);
      if (opts.length > 1) {
        fireEvent.change(sel, { target: { value: opts[1].value } });
      }
    }

    rerender(
      <ReportBuilderSidePanel
        report={makeReport("externalCost")}
        onUpdate={onUpdate}
        onRun={vi.fn()}
        isRunning
        autoRun
        onAutoRunChange={vi.fn()}
      />,
    );
    expect(screen.getByText("External Cost Settings")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Running..." })).toBeDisabled();
    for (const sel of screen.getAllByRole("combobox")) {
      const opts = Array.from((sel as HTMLSelectElement).options ?? []);
      if (opts.length > 1) {
        fireEvent.change(sel, { target: { value: opts[1].value } });
      }
    }
  });
});
