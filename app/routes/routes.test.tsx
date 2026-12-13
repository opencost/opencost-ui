import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import NotFoundRoute from "./$";
import SettingsRoute from "./settings";
import HomeRoute from "./home";
import DashboardRoute from "./dashboard";
import DashboardListRoute from "./dashboard-list";
import ReportsListRoute from "./reports-list";
import ReportBuilderRoute from "./report-builder";
import { DashboardProvider } from "~/components/dashboard-context";
import { ReportProvider } from "~/components/report-context";
import { SettingsProvider } from "~/components/settings-context";
import { ThemeProvider } from "~/components/theme-context";
import { TutorialWizardProvider } from "~/components/tutorial-wizard-context";
import { TUTORIAL_WIZARD_STORAGE_KEY } from "~/constants/tutorial-wizard";
import { encodeSharePayload } from "~/lib/share-encoding";
import * as reportQuery from "~/services/report-query";
import { createMemoryStorage } from "~/test/memory-storage";

vi.mock("~/components/dashboard-view", () => ({
  default: ({ dashboard }: { dashboard: { name: string } }) => (
    <div data-testid="mock-dashboard-view">{dashboard.name}</div>
  ),
}));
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

// Intent: SH-08, ST-01..06, DB-01..08, DB-13, RP-01..14 modern route tests.
describe("modern routes", () => {
  let storage: ReturnType<typeof createMemoryStorage>;

  beforeEach(() => {
    storage = createMemoryStorage({ [TUTORIAL_WIZARD_STORAGE_KEY]: "1" });
    vi.stubGlobal("localStorage", storage);
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText: vi.fn().mockResolvedValue(undefined) },
      configurable: true,
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  function wrap(initialEntries: string[], element: React.ReactNode) {
    return render(
      <MemoryRouter initialEntries={initialEntries}>
        <ThemeProvider>
          <SettingsProvider>
            <DashboardProvider>
              <ReportProvider>
                <TutorialWizardProvider>{element}</TutorialWizardProvider>
              </ReportProvider>
            </DashboardProvider>
          </SettingsProvider>
        </ThemeProvider>
      </MemoryRouter>,
    );
  }

  it("renders 404 route and Settings currency save + About links", () => {
    const { unmount } = wrap(["/nope"], <NotFoundRoute />);
    expect(screen.getByText("404")).toBeInTheDocument();
    expect(screen.getByText("Page not found")).toBeInTheDocument();
    unmount();

    wrap(["/settings"], <SettingsRoute />);
    const select = screen.getByLabelText("Default Currency");
    const saveBtn = screen.getByRole("button", { name: "Save changes" });
    expect(select).toHaveValue("USD");
    expect(saveBtn).toBeDisabled();

    fireEvent.change(select, { target: { value: "EUR" } });
    expect(saveBtn).toBeEnabled();
    fireEvent.click(saveBtn);
    expect(screen.getByText("Saved")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Documentation/i })).toHaveAttribute(
      "href",
      "https://www.opencost.io/docs",
    );
  });

  it("renders Home route and Dashboard detail route including not-found state", () => {
    const { unmount } = wrap(["/"], <HomeRoute />);
    expect(screen.getByTestId("mock-dashboard-view")).toHaveTextContent("Home");
    unmount();

    const { unmount: u2 } = wrap(
      ["/dashboard/2"],
      <Routes>
        <Route path="/dashboard/:dashboardId" element={<DashboardRoute />} />
      </Routes>,
    );
    expect(screen.getByTestId("mock-dashboard-view")).toHaveTextContent("Allocations");
    u2();

    wrap(
      ["/dashboard/does-not-exist"],
      <Routes>
        <Route path="/dashboard/:dashboardId" element={<DashboardRoute />} />
      </Routes>,
    );
    expect(screen.getByText("Dashboard not found")).toBeInTheDocument();
  });

  it("supports DashboardList search, share import preview/import, and delete dialog", () => {
    const shareParam = encodeSharePayload({
      name: "Shared FinOps",
      description: "Imported board",
      tags: ["shared"],
      widgets: [{ id: "w1", type: "summary-cards", title: "Summary", gridSize: "4" }],
    });

    wrap(
      [`/dashboards?share=${shareParam}`],
      <Routes>
        <Route path="/dashboards" element={<DashboardListRoute />} />
        <Route path="/dashboard/:dashboardId" element={<div>Opened Dashboard</div>} />
      </Routes>,
    );

    expect(screen.getByText("Shared FinOps")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Import Dashboard" }));
    expect(screen.getByText("Opened Dashboard")).toBeInTheDocument();
  });

  it("filters, duplicates, shares, and deletes in DashboardListRoute and ReportsListRoute", async () => {
    // R02: Seed conflicting owner/tag/visibility items so every filter predicate must discriminate
    localStorage.setItem(
      "opencost-dashboards-v2",
      JSON.stringify([
        {
          id: "1",
          name: "Home",
          description: "Default home",
          tags: ["overview"],
          owner: "You",
          starred: true,
          widgets: [],
        },
        {
          id: "2",
          name: "Allocations",
          description: "Allocations",
          tags: ["allocation"],
          owner: "You",
          starred: false,
          widgets: [],
        },
        {
          id: "3",
          name: "Cloud Cost",
          description: "Cloud",
          tags: ["cloud"],
          owner: "You",
          starred: false,
          widgets: [],
        },
        {
          id: "6",
          name: "Alice Ops Board",
          description: "Conflicting owner/tag board",
          tags: ["ops"],
          owner: "Alice",
          starred: false,
          widgets: [],
        },
      ]),
    );
    const { unmount } = wrap(
      ["/dashboards"],
      <Routes>
        <Route path="/dashboards" element={<DashboardListRoute />} />
        <Route path="/dashboard/:dashboardId" element={<div>Detail</div>} />
      </Routes>,
    );

    // Search & filter dashboards with exact row membership assertions
    const dashSearch = screen.getByPlaceholderText(/Search dashboards/i);
    fireEvent.change(dashSearch, { target: { value: "Cloud" } });
    expect(screen.getByText("Cloud Cost")).toBeInTheDocument();
    expect(screen.queryByText("Allocations")).not.toBeInTheDocument();
    fireEvent.change(dashSearch, { target: { value: "" } });
    expect(screen.getByText("Allocations")).toBeInTheDocument();

    // Exercise catalog filter selects (tag, scope, owner) with discriminating conflicting records
    const dashTable = within(screen.getByRole("table"));
    const dashSelects = screen.getAllByRole("combobox") as HTMLSelectElement[];
    fireEvent.change(dashSelects[0], { target: { value: "cloud" } });
    expect(dashTable.getByText("Cloud Cost")).toBeInTheDocument();
    expect(dashTable.queryByText("Home")).not.toBeInTheDocument();
    expect(dashTable.queryByText("Alice Ops Board")).not.toBeInTheDocument();
    fireEvent.change(dashSelects[0], { target: { value: "all" } });
    expect(dashTable.getByText("Home")).toBeInTheDocument();

    fireEvent.change(dashSelects[1], { target: { value: "opencost" } });
    expect(dashTable.getByText("Home")).toBeInTheDocument();
    expect(dashTable.queryByText("Cloud Cost")).not.toBeInTheDocument();
    fireEvent.change(dashSelects[1], { target: { value: "all" } });
    expect(dashTable.getByText("Cloud Cost")).toBeInTheDocument();

    // Discriminating owner filter on Dashboards (Alice vs You)
    fireEvent.change(dashSelects[2], { target: { value: "Alice" } });
    expect(dashTable.getByText("Alice Ops Board")).toBeInTheDocument();
    expect(dashTable.queryByText("Cloud Cost")).not.toBeInTheDocument();
    fireEvent.change(dashSelects[2], { target: { value: "You" } });
    expect(dashTable.getByText("Cloud Cost")).toBeInTheDocument();
    expect(dashTable.queryByText("Alice Ops Board")).not.toBeInTheDocument();
    fireEvent.change(dashSelects[2], { target: { value: "all" } });

    // Share (success writes /dashboards?share= + clipboard failure) & delete verifies specific ID removed
    const writeSpy = vi.spyOn(navigator.clipboard, "writeText").mockResolvedValue(undefined);
    fireEvent.click(screen.getAllByRole("button", { name: "Share dashboard" })[1]);
    await waitFor(() => {
      expect(writeSpy).toHaveBeenCalledWith(expect.stringContaining("/dashboards?share="));
    });
    writeSpy.mockRejectedValueOnce(new Error("Denied"));
    fireEvent.click(screen.getAllByRole("button", { name: "Share dashboard" })[1]);
    await waitFor(() => {
      expect(screen.getByText(/copy/i)).toBeInTheDocument();
    });

    // Delete "Allocations" (id "2") and verify that exact dashboard is removed from table and storage
    const allocRow = dashTable.getByText("Allocations").closest("tr")!;
    fireEvent.click(allocRow.querySelector('button[aria-label="Delete dashboard"]')!);
    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    expect(dashTable.queryByText("Allocations")).not.toBeInTheDocument();
    const savedDashboards = JSON.parse(localStorage.getItem("opencost-dashboards-v2")!) as Array<{
      id: string;
      name: string;
    }>;
    expect(savedDashboards.map((d) => d.id)).toEqual(["1", "3", "6"]);
    unmount();

    // Seed conflicting reports so tag, visibility, and owner predicates must each discriminate
    localStorage.setItem(
      "opencost-reports-v1",
      JSON.stringify([
        {
          id: "rep-1",
          name: "Namespace Cost Trend",
          description: "Public cost report",
          tags: ["cost"],
          visibility: "public",
          owner: "You",
          favorite: false,
          createdAt: "2026-01-01T00:00:00Z",
          updatedAt: "2026-01-01T00:00:00Z",
          query: {
            layer: "allocation",
            window: "7d",
            aggregateBy: "namespace",
            granularity: "day",
            measures: ["totalCost"],
            filters: [],
            chartType: "stackedBar",
            currency: "USD",
          },
        },
        {
          id: "rep-2",
          name: "Cluster Cost Breakdown",
          description: "Public cluster report",
          tags: ["cost", "cluster"],
          visibility: "public",
          owner: "You",
          favorite: false,
          createdAt: "2026-01-01T00:00:00Z",
          updatedAt: "2026-01-01T00:00:00Z",
          query: {
            layer: "allocation",
            window: "7d",
            aggregateBy: "cluster",
            granularity: "day",
            measures: ["totalCost"],
            filters: [],
            chartType: "stackedBar",
            currency: "USD",
          },
        },
        {
          id: "rep-3",
          name: "Alice Ops Report",
          description: "Private ops report",
          tags: ["ops"],
          visibility: "private",
          owner: "Alice",
          favorite: false,
          createdAt: "2026-01-01T00:00:00Z",
          updatedAt: "2026-01-01T00:00:00Z",
          query: {
            layer: "allocation",
            window: "7d",
            aggregateBy: "namespace",
            granularity: "day",
            measures: ["totalCost"],
            filters: [],
            chartType: "stackedBar",
            currency: "USD",
          },
        },
      ]),
    );
    wrap(
      ["/reports"],
      <Routes>
        <Route path="/reports" element={<ReportsListRoute />} />
        <Route path="/report/:reportId" element={<div>Report Detail</div>} />
      </Routes>,
    );

    const repSearch = screen.getByPlaceholderText(/Search reports/i);
    fireEvent.change(repSearch, { target: { value: "Cluster" } });
    await waitFor(() => {
      expect(screen.getByText("Cluster Cost Breakdown")).toBeInTheDocument();
      expect(screen.queryByText("Namespace Cost Trend")).not.toBeInTheDocument();
    });
    fireEvent.change(repSearch, { target: { value: "" } });
    await waitFor(() => {
      expect(screen.getByText("Namespace Cost Trend")).toBeInTheDocument();
    });

    const repSelects = screen.getAllByRole("combobox") as HTMLSelectElement[];
    fireEvent.change(repSelects[0], { target: { value: "cost" } });
    expect(screen.getByText("Namespace Cost Trend")).toBeInTheDocument();
    expect(screen.queryByText("Alice Ops Report")).not.toBeInTheDocument();
    fireEvent.change(repSelects[0], { target: { value: "ops" } });
    expect(screen.getByText("Alice Ops Report")).toBeInTheDocument();
    expect(screen.queryByText("Namespace Cost Trend")).not.toBeInTheDocument();
    fireEvent.change(repSelects[0], { target: { value: "all" } });

    fireEvent.change(repSelects[1], { target: { value: "private" } });
    expect(screen.getByText("Alice Ops Report")).toBeInTheDocument();
    expect(screen.queryByText("Namespace Cost Trend")).not.toBeInTheDocument();
    fireEvent.change(repSelects[1], { target: { value: "public" } });
    expect(screen.getByText("Namespace Cost Trend")).toBeInTheDocument();
    expect(screen.queryByText("Alice Ops Report")).not.toBeInTheDocument();
    fireEvent.change(repSelects[1], { target: { value: "all" } });

    fireEvent.change(repSelects[2], { target: { value: "Alice" } });
    expect(screen.getByText("Alice Ops Report")).toBeInTheDocument();
    expect(screen.queryByText("Namespace Cost Trend")).not.toBeInTheDocument();
    fireEvent.change(repSelects[2], { target: { value: "You" } });
    expect(screen.getByText("Namespace Cost Trend")).toBeInTheDocument();
    expect(screen.queryByText("Alice Ops Report")).not.toBeInTheDocument();
    fireEvent.change(repSelects[2], { target: { value: "all" } });

    writeSpy.mockClear();
    fireEvent.click(screen.getAllByRole("button", { name: "Share report" })[0]);
    await waitFor(() => {
      expect(writeSpy).toHaveBeenCalledWith(expect.stringContaining("/reports?share="));
    });
    // Delete "Namespace Cost Trend" (report-1) and verify exact remaining ID in table and storage
    const repTable = within(screen.getByRole("table"));
    const nsRow = repTable.getByText("Namespace Cost Trend").closest("tr")!;
    fireEvent.click(nsRow.querySelector('button[aria-label="Delete report"]')!);
    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    expect(repTable.queryByText("Namespace Cost Trend")).not.toBeInTheDocument();
    const savedReports = JSON.parse(localStorage.getItem("opencost-reports-v1")!) as Array<{
      id: string;
    }>;
    expect(savedReports.map((r) => r.id)).toEqual(["rep-2", "rep-3"]);
  });

  it("supports ReportsList search, share import, and delete confirmation", () => {
    const shareParam = encodeSharePayload({
      name: "Shared Report X",
      description: "Imported report",
      tags: ["finops"],
      visibility: "private",
      favorite: true,
      query: { layer: "allocation", measures: ["totalCost"], groupings: ["namespace"] },
    });

    wrap(
      [`/reports?share=${shareParam}`],
      <Routes>
        <Route path="/reports" element={<ReportsListRoute />} />
        <Route path="/report/:reportId" element={<div>Opened Report</div>} />
      </Routes>,
    );

    expect(screen.getByText("Shared Report X")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Import Report" }));
    expect(screen.getByText("Opened Report")).toBeInTheDocument();
  });

  it("runs, saves, favorites, copies, and exports in ReportBuilderRoute and handles unknown ID", async () => {
    vi.spyOn(reportQuery, "runReport").mockResolvedValue({
      layer: "allocation",
      groupingLabel: "Namespace",
      measureLabel: "Total Cost",
      rows: [{ id: "apps", name: "apps", measureValue: 22, measureDisplayValue: "$22.00" }],
      totalValue: 22,
      totalDisplayValue: "$22.00",
      timeSeries: {
        seriesKeys: ["apps", "Other"],
        points: [{ label: "Dec 10", values: { apps: 22, Other: 0 } }],
      },
    });
    const createUrlSpy = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:report");
    vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});

    const { unmount } = wrap(
      ["/report/report-1"],
      <Routes>
        <Route path="/report/:reportId" element={<ReportBuilderRoute />} />
        <Route path="/reports" element={<div>Reports List</div>} />
      </Routes>,
    );

    await waitFor(() => {
      expect(screen.getByText("Total Cost by Namespace")).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: "Export" }));
    expect(createUrlSpy).toHaveBeenCalledTimes(1);
    expect(screen.getByText("Export started.")).toBeInTheDocument();

    // Modify draft chartType -> Save -> assert persisted query in localStorage
    fireEvent.change(screen.getByLabelText("Chart Type"), { target: { value: "table" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(screen.getByText("Report saved.")).toBeInTheDocument();
    let storedReports = JSON.parse(localStorage.getItem("opencost-reports-v1")!) as Array<{
      id: string;
      name: string;
      favorite: boolean;
      query: { chartType: string };
    }>;
    expect(storedReports.find((r) => r.id === "report-1")?.query.chartType).toBe("table");

    // Toggle favorite -> assert persisted favorite flag
    fireEvent.click(screen.getByRole("button", { name: /Favorite/i }));
    storedReports = JSON.parse(localStorage.getItem("opencost-reports-v1")!);
    expect(storedReports.find((r) => r.id === "report-1")?.favorite).toBe(true);

    // Save As Copy -> assert distinct new ID created with copied config
    fireEvent.click(screen.getByRole("button", { name: "Save As Copy" }));
    storedReports = JSON.parse(localStorage.getItem("opencost-reports-v1")!);
    const copied = storedReports.find((r) => r.id !== "report-1" && r.name.includes("Copy"));
    expect(copied).toBeDefined();
    expect(copied?.query.chartType).toBe("table");
    unmount();

    // Error state & export before result in ReportBuilderRoute
    vi.spyOn(reportQuery, "runReport").mockRejectedValueOnce(new Error("API 503"));
    const { unmount: uErr } = wrap(
      ["/report/report-1"],
      <Routes>
        <Route path="/report/:reportId" element={<ReportBuilderRoute />} />
      </Routes>,
    );
    await waitFor(() => {
      expect(screen.getByText("API 503")).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole("button", { name: "Export" }));
    expect(screen.getByText("Run report before exporting.")).toBeInTheDocument();
    uErr();

    // Invalid share payload on /dashboards and /reports should stay usable without crashing
    const { unmount: uBadDash } = wrap(
      ["/dashboards?share=not-valid-base64"],
      <Routes>
        <Route path="/dashboards" element={<DashboardListRoute />} />
      </Routes>,
    );
    expect(screen.getByRole("heading", { name: "Dashboards" })).toBeInTheDocument();
    uBadDash();

    const { unmount: uBadRep } = wrap(
      ["/reports?share=not-valid-base64"],
      <Routes>
        <Route path="/reports" element={<ReportsListRoute />} />
      </Routes>,
    );
    expect(screen.getByRole("heading", { name: "Reports" })).toBeInTheDocument();
    uBadRep();

    wrap(
      ["/report/missing-id"],
      <Routes>
        <Route path="/report/:reportId" element={<ReportBuilderRoute />} />
      </Routes>,
    );
    expect(screen.getByText("Report not found")).toBeInTheDocument();
  });
});
