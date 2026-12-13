import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import DashboardBuilder from "./dashboard-builder";
import type { Widget } from "./dashboard-context";

// Intent: DB-09, DB-10, DB-11, DB-12 layout editor starter drafts,
// Add Widget modal, Configure Widget resize, Duplicate, Remove, Save/Cancel, and Home lock.
describe("DashboardBuilder", () => {
  it("loads starter drafts on empty board, adds/duplicates/resizes/removes widgets, and saves", () => {
    const onSave = vi.fn();
    const onCancel = vi.fn();

    render(
      <DashboardBuilder
        dashboardId="custom-1"
        initialWidgets={[]}
        onSave={onSave}
        onCancel={onCancel}
      />,
    );

    expect(screen.getByText("Edit Dashboard Layout")).toBeInTheDocument();
    expect(screen.getAllByText("Cost Summary").length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText("Cloud Costs")).toBeInTheDocument();

    // Open Add Widget modal and add Infrastructure Assets at span 3
    fireEvent.click(screen.getAllByText("Add Widget")[0]);
    fireEvent.change(screen.getByLabelText("Widget Type"), {
      target: { value: "assets-visualization" },
    });
    fireEvent.change(screen.getByLabelText("Column span"), {
      target: { value: "3" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Add" }));
    const assetsHeading = screen.getByRole("heading", { name: "Infrastructure Assets" });
    expect(assetsHeading).toBeInTheDocument();

    // Select a tile and change its size via Configure Widget
    fireEvent.click(assetsHeading);
    expect(screen.getByText("Configure Widget")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Widget Size"), {
      target: { value: "2" },
    });

    // Duplicate first widget and remove second widget
    fireEvent.click(screen.getAllByRole("button", { name: "Duplicate" })[0]);
    fireEvent.click(screen.getAllByRole("button", { name: "Remove" })[1]);

    fireEvent.click(screen.getByRole("button", { name: "Save Layout" }));
    expect(onSave).toHaveBeenCalledTimes(1);
    const saved = onSave.mock.calls[0][0] as Widget[];
    expect(saved.some((w) => w.type === "assets-visualization" && w.gridSize === "2")).toBe(true);

    fireEvent.click(screen.getAllByRole("button", { name: "Cancel" })[0]);
    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  it("hides mutation controls on default Home dashboard", () => {
    const homeWidgets: Widget[] = [
      { id: "1", type: "summary-cards", title: "Cost Summary", gridSize: "4" },
    ];
    render(
      <DashboardBuilder
        dashboardId="1"
        initialWidgets={homeWidgets}
        onSave={vi.fn()}
        onCancel={vi.fn()}
        isDefaultDashboard
      />,
    );

    expect(
      screen.getByText(/The layout on Home is fixed here/i),
    ).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Duplicate" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Remove" })).not.toBeInTheDocument();
  });
});
