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

  it("validates blank name, manages trimmed deduplicated tags, creates exact persisted dashboard, and honors Cancel", () => {
    const storage = createMemoryStorage();
    vi.stubGlobal("localStorage", storage);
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

    // Cancel must invoke onClose without creating or persisting a dashboard
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onCreated).not.toHaveBeenCalled();
    expect(storage.getItem("opencost-dashboards-v2")).toBeNull();
    onClose.mockClear();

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
    const createdId = onCreated.mock.calls[0][0] as string;
    const persisted = JSON.parse(storage.getItem("opencost-dashboards-v2")!) as Dashboard[];
    const created = persisted.find((d) => d.id === createdId);
    expect(created).toMatchObject({
      name: "FinOps Board",
      description: "Team spend",
      tags: ["prod"],
    });
  });

  it("prefills and updates an existing dashboard in edit mode with exact persisted payload", () => {
    const storage = createMemoryStorage();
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
    storage.setItem("opencost-dashboards-v2", JSON.stringify([existing]));
    vi.stubGlobal("localStorage", storage);

    const onClose = vi.fn();
    const onUpdated = vi.fn();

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
    fireEvent.change(screen.getByLabelText("Description"), {
      target: { value: "New desc" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save Changes" }));

    expect(onUpdated).toHaveBeenCalledWith("dash-9");
    expect(onClose).toHaveBeenCalledTimes(1);
    const persisted = JSON.parse(storage.getItem("opencost-dashboards-v2")!) as Dashboard[];
    expect(persisted.find((d) => d.id === "dash-9")).toMatchObject({
      name: "Updated Name",
      description: "New desc",
      tags: ["core"],
    });
  });
});
