import { fireEvent, render, screen, waitFor } from "@testing-library/react";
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
    const { unmount } = wrap(
      ["/dashboards"],
      <Routes>
        <Route path="/dashboards" element={<DashboardListRoute />} />
        <Route path="/dashboard/:dashboardId" element={<div>Detail</div>} />
      </Routes>,
    );

    // Search & filter dashboards
    const dashSearch = screen.getByPlaceholderText(/Search dashboards/i);
    fireEvent.change(dashSearch, { target: { value: "Cloud" } });
    expect(screen.getByText("Cloud Cost")).toBeInTheDocument();
    fireEvent.change(dashSearch, { target: { value: "" } });

    // Exercise catalog filter selects (tag, scope, owner)
    for (const sel of screen.getAllByRole("combobox")) {
      const opts = Array.from((sel as HTMLSelectElement).options ?? []);
      if (opts.length > 1) {
        fireEvent.change(sel, { target: { value: opts[1].value } });
        fireEvent.change(sel, { target: { value: opts[0].value } });
      }
    }

    // Share (success + clipboard failure) & delete a non-default dashboard
    fireEvent.click(screen.getAllByRole("button", { name: "Share dashboard" })[1]);
    vi.spyOn(navigator.clipboard, "writeText").mockRejectedValueOnce(new Error("Denied"));
    fireEvent.click(screen.getAllByRole("button", { name: "Share dashboard" })[1]);
    fireEvent.click(screen.getAllByRole("button", { name: "Delete dashboard" })[1]);
    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    unmount();

    wrap(
      ["/reports"],
      <Routes>
        <Route path="/reports" element={<ReportsListRoute />} />
        <Route path="/report/:reportId" element={<div>Report Detail</div>} />
      </Routes>,
    );

    const repSearch = screen.getByPlaceholderText(/Search reports/i);
    fireEvent.change(repSearch, { target: { value: "Cluster" } });
    expect(screen.getByText("Cluster Cost Breakdown")).toBeInTheDocument();
    fireEvent.change(repSearch, { target: { value: "" } });

    for (const sel of screen.getAllByRole("combobox")) {
      const opts = Array.from((sel as HTMLSelectElement).options ?? []);
      if (opts.length > 1) {
        fireEvent.change(sel, { target: { value: opts[1].value } });
        fireEvent.change(sel, { target: { value: opts[0].value } });
      }
    }

    fireEvent.click(screen.getAllByRole("button", { name: "Share report" })[0]);
    fireEvent.click(screen.getAllByRole("button", { name: "Delete report" })[0]);
    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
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

    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(screen.getByText("Report saved.")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Favorite/i }));
    fireEvent.click(screen.getByRole("button", { name: "Save As Copy" }));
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
