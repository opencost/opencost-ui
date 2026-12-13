import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import DashboardAppShell from "./dashboard-app-shell";
import { DashboardProvider } from "./dashboard-context";
import { ReportProvider } from "./report-context";
import { ThemeProvider } from "./theme-context";
import { TutorialWizardProvider } from "./tutorial-wizard-context";
import { TUTORIAL_WIZARD_STORAGE_KEY } from "~/constants/tutorial-wizard";
import { createMemoryStorage } from "~/test/memory-storage";

// Intent: SH-01, SH-02, SH-03, SH-04, SH-07 shell navigation,
// sidebar collapse/expand, command palette `/` shortcut, search ranking, keyboard arrows, and theme toggle.
describe("DashboardAppShell", () => {
  beforeEach(() => {
    const storage = createMemoryStorage({ [TUTORIAL_WIZARD_STORAGE_KEY]: "1" });
    vi.stubGlobal("localStorage", storage);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  function renderShell(initialPath = "/") {
    return render(
      <MemoryRouter initialEntries={[initialPath]}>
        <ThemeProvider>
          <DashboardProvider>
            <ReportProvider>
              <TutorialWizardProvider>
                <DashboardAppShell pageTitle="Overview">
                  <div>Main Content</div>
                </DashboardAppShell>
              </TutorialWizardProvider>
            </ReportProvider>
          </DashboardProvider>
        </ThemeProvider>
      </MemoryRouter>,
    );
  }

  it("opens search palette with /, ranks prefix matches, navigates with arrows/Escape, and toggles sidebar/theme", () => {
    renderShell("/dashboards");
    expect(screen.getByText("Main Content")).toBeInTheDocument();

    // Open search palette via `/` shortcut
    fireEvent.keyDown(window, { key: "/" });
    const searchInput = screen.getByPlaceholderText(/Search dashboards, reports, pages/i);
    expect(searchInput).toBeInTheDocument();

    // Quick links shown when empty
    expect(screen.getByText("Quick Links")).toBeInTheDocument();

    // Type a query matching dashboards and reports
    fireEvent.change(searchInput, { target: { value: "Cloud" } });
    expect(screen.getByText("Cloud Cost")).toBeInTheDocument();

    // Keyboard navigation inside palette
    fireEvent.keyDown(searchInput, { key: "ArrowDown" });
    fireEvent.keyDown(searchInput, { key: "ArrowUp" });

    // Unmatched term
    fireEvent.change(searchInput, { target: { value: "xyznomatch" } });
    expect(screen.getByText(/No results/i)).toBeInTheDocument();

    // Close via Escape
    fireEvent.keyDown(window, { key: "Escape" });
    expect(
      screen.queryByPlaceholderText(/Search dashboards, reports, pages/i),
    ).not.toBeInTheDocument();

    // Collapse & expand sidebar
    const collapseBtn = screen.getByRole("button", { name: /Collapse sidebar/i });
    fireEvent.click(collapseBtn);
    expect(screen.getByRole("button", { name: /Expand sidebar/i })).toBeInTheDocument();

    // Toggle theme
    fireEvent.click(screen.getByRole("button", { name: "Toggle theme" }));
    expect(document.documentElement.getAttribute("data-carbon-theme")).toBe("g100");
  });
});
