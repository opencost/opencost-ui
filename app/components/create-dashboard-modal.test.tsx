import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import CreateDashboardModal from "./create-dashboard-modal";
import { DashboardProvider, type Dashboard } from "./dashboard-context";
import { createMemoryStorage } from "~/test/memory-storage";

// Intent: DB-04, DB-05 dashboard create & edit modal validation, tag add/dedupe/remove, and callbacks.
describe("CreateDashboardModal", () => {
  beforeEach(() => {
    vi.stubGlobal("localStorage", createMemoryStorage());
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("validates blank name, manages trimmed deduplicated tags, and creates a dashboard", () => {
    const onClose = vi.fn();
    const onCreated = vi.fn();

    render(
      <DashboardProvider>
        <CreateDashboardModal open onClose={onClose} onDashboardCreated={onCreated} />
      </DashboardProvider>,
    );

    const submit = screen.getByRole("button", { name: "Create Dashboard" });
    expect(submit).toBeDisabled();

    fireEvent.change(screen.getByLabelText("Dashboard Name"), {
      target: { value: "  FinOps Board  " },
    });
    fireEvent.change(screen.getByLabelText("Description"), {
      target: { value: "  Team spend  " },
    });

    const tagInput = screen.getByLabelText("Tags");
    fireEvent.change(tagInput, { target: { value: "  prod  " } });
    fireEvent.keyDown(tagInput, { key: "Enter" });
    fireEvent.change(tagInput, { target: { value: "prod" } });
    fireEvent.click(screen.getByRole("button", { name: "Add" }));
    fireEvent.change(tagInput, { target: { value: "gpu" } });
    fireEvent.click(screen.getByRole("button", { name: "Add" }));

    expect(screen.getByText("prod")).toBeInTheDocument();
    expect(screen.getByText("gpu")).toBeInTheDocument();

    // Remove gpu tag
    const gpuTag = screen.getByText("gpu").closest(".cds--tag")!;
    fireEvent.click(gpuTag.querySelector("button")!);
    expect(screen.queryByText("gpu")).not.toBeInTheDocument();

    fireEvent.click(submit);
    expect(onCreated).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("prefills and updates an existing dashboard in edit mode", () => {
    const onClose = vi.fn();
    const onUpdated = vi.fn();
    const existing: Dashboard = {
      id: "dash-9",
      name: "Original",
      description: "Old desc",
      widgets: [],
      tags: ["core"],
      starred: false,
      createdAt: "2026-12-01T00:00:00Z",
      updatedAt: "2026-12-01T00:00:00Z",
      owner: "You",
    };

    render(
      <DashboardProvider>
        <CreateDashboardModal
          open
          onClose={onClose}
          onDashboardUpdated={onUpdated}
          dashboardToEdit={existing}
        />
      </DashboardProvider>,
    );

    expect(screen.getByLabelText("Dashboard Name")).toHaveValue("Original");
    fireEvent.change(screen.getByLabelText("Dashboard Name"), {
      target: { value: "Updated Name" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save Changes" }));

    expect(onUpdated).toHaveBeenCalledWith("dash-9");
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
