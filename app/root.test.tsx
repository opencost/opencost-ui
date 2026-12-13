import { render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import App, { ErrorBoundary } from "./root";
import { TUTORIAL_WIZARD_STORAGE_KEY } from "~/constants/tutorial-wizard";
import { createMemoryStorage } from "~/test/memory-storage";

// Intent: SH-08 root App wrapper and ErrorBoundary handling for 404,
// non-404 route errors, generic Errors, and unknown thrown values.
describe("root App and ErrorBoundary", () => {
  beforeEach(() => {
    vi.stubGlobal(
      "localStorage",
      createMemoryStorage({ [TUTORIAL_WIZARD_STORAGE_KEY]: "1" }),
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("mounts App with ThemeProvider, MUI bridge, and lazy DashboardApp", async () => {
    render(
      <MemoryRouter initialEntries={["/"]}>
        <Routes>
          <Route path="/" element={<App />}>
            <Route index element={<div>Root Outlet Child</div>} />
          </Route>
        </Routes>
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByText("Root Outlet Child")).toBeInTheDocument();
    });
  });

  it("renders ErrorBoundary for 404 route error, 500 route error, Error instance, and unknown error", () => {
    const { rerender } = render(
      <ErrorBoundary
        params={{}}
        error={{ status: 404, statusText: "Not Found", data: null, internal: true }}
      />,
    );
    expect(screen.getByText("404")).toBeInTheDocument();
    expect(screen.getByText("The requested page could not be found.")).toBeInTheDocument();

    rerender(
      <ErrorBoundary
        params={{}}
        error={{ status: 500, statusText: "Internal Error", data: null, internal: true }}
      />,
    );
    expect(screen.getByText("Error")).toBeInTheDocument();
    expect(screen.getByText("Internal Error")).toBeInTheDocument();

    rerender(<ErrorBoundary params={{}} error={new Error("Unexpected crash")} />);
    expect(screen.getByText("Oops!")).toBeInTheDocument();
    expect(screen.getByText("Unexpected crash")).toBeInTheDocument();

    rerender(<ErrorBoundary params={{}} error={"string-error"} />);
    expect(screen.getByText("An unexpected error occurred.")).toBeInTheDocument();
  });
});
