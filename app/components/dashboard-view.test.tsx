import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import DashboardView from "./dashboard-view";
import type { Dashboard } from "./dashboard-context";

vi.mock("./cost-summary-cards", () => ({ default: () => <div data-testid="w-summary" /> }));
vi.mock("./cost-allocation-chart", () => ({
  default: ({ useSharedFilters }: { useSharedFilters?: boolean }) => (
    <div data-testid="w-alloc-chart" data-shared={String(useSharedFilters)} />
  ),
}));
vi.mock("./cost-allocation-table", () => ({
  default: ({ useSharedFilters }: { useSharedFilters?: boolean }) => (
    <div data-testid="w-alloc-table" data-shared={String(useSharedFilters)} />
  ),
}));
vi.mock("./cloud-cost-widget", () => ({ default: () => <div data-testid="w-cloud-chart" /> }));
vi.mock("./cloud-cost-table-widget", () => ({ default: () => <div data-testid="w-cloud-table" /> }));
vi.mock("./external-services-chart-widget", () => ({ default: () => <div data-testid="w-external" /> }));
vi.mock("./assets-visualization", () => ({ default: () => <div data-testid="w-assets" /> }));
vi.mock("./inference-cost-widget", () => ({ default: () => <div data-testid="w-inf-cost" /> }));
vi.mock("./inference-cost-per-million-widget", () => ({ default: () => <div data-testid="w-inf-cpm" /> }));
vi.mock("./inference-idle-widget", () => ({ default: () => <div data-testid="w-inf-idle" /> }));

// Intent: DB-08, DB-13, DB-14, DB-16, DB-18 widget renderer branches,
// shared allocation filter wiring, clipboard share success/failure, and edit save/cancel.
describe("DashboardView", () => {
  beforeEach(() => {
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText: vi.fn().mockResolvedValue(undefined) },
      configurable: true,
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("renders all widget types including compatibility aliases and wires shared allocation filters", () => {
    const dashboard: Dashboard = {
      id: "d-all",
      name: "All Widgets",
      description: "Full board",
      tags: ["ops"],
      starred: false,
      owner: "You",
      updatedAt: "2026-12-10T00:00:00Z",
      widgets: [
        { id: "1", type: "summary-cards", title: "Summary", gridSize: "4" },
        { id: "2", type: "cost-allocation-chart", title: "Alloc Chart", gridSize: "4" },
        { id: "3", type: "cost-table", title: "Compat Table", gridSize: "4" },
        { id: "4", type: "cloud-costs-chart", title: "Cloud Chart", gridSize: "2" },
        { id: "5", type: "cloud-costs-table", title: "Cloud Table", gridSize: "2" },
        { id: "6", type: "external-services-chart", title: "External", gridSize: "2" },
        { id: "7", type: "assets-visualization", title: "Assets", gridSize: "4" },
        { id: "8", type: "inference-cost-chart", title: "Inf Cost", gridSize: "4" },
        { id: "9", type: "inference-cost-per-million", title: "Inf CPM", gridSize: "2" },
        { id: "10", type: "inference-idle-ranking", title: "Inf Idle", gridSize: "2" },
        { id: "11", type: "anomaly-detection", title: "Anomaly", gridSize: "2" },
        { id: "12", type: "carbon-metrics", title: "Carbon", gridSize: "2" },
        { id: "13", type: "unknown-future-widget", title: "Unknown", gridSize: "2" },
      ],
    };

    render(
      <DashboardView
        dashboard={dashboard}
        onBack={vi.fn()}
        onUpdateWidgets={vi.fn()}
        onDuplicate={vi.fn()}
      />,
    );

    expect(screen.getByTestId("w-alloc-chart")).toHaveAttribute("data-shared", "true");
    expect(screen.getByTestId("w-alloc-table")).toHaveAttribute("data-shared", "true");
    expect(screen.getByTestId("w-external")).toBeInTheDocument();
    expect(screen.getByText("Anomaly detection coming soon")).toBeInTheDocument();
    expect(screen.getByText("Carbon metrics coming soon")).toBeInTheDocument();
  });

  it("handles share clipboard success/failure, empty state, and layout edit save", async () => {
    const onBack = vi.fn();
    const onUpdateWidgets = vi.fn();
    const emptyBoard: Dashboard = {
      id: "d-empty",
      name: "Empty",
      description: "",
      tags: [],
      starred: false,
      owner: "You",
      updatedAt: "2026-12-10T00:00:00Z",
      widgets: [],
    };

    render(
      <DashboardView
        dashboard={emptyBoard}
        onBack={onBack}
        onUpdateWidgets={onUpdateWidgets}
      />,
    );

    expect(screen.getByText("No widgets yet")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Share" }));
    await waitFor(() => {
      expect(screen.getByText("Link copied!")).toBeInTheDocument();
    });

    // Clipboard failure
    vi.spyOn(navigator.clipboard, "writeText").mockRejectedValueOnce(new Error("Denied"));
    fireEvent.click(screen.getByRole("button", { name: "Share" }));
    await waitFor(() => {
      expect(screen.getByText("Copy failed")).toBeInTheDocument();
    });

    // Open editor via Add Widgets and save starter layout
    fireEvent.click(screen.getByRole("button", { name: "Add Widgets" }));
    fireEvent.click(screen.getByRole("button", { name: "Save Layout" }));
    expect(onUpdateWidgets).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    expect(onBack).toHaveBeenCalledTimes(1);
  });
});
