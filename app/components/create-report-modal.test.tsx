import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import CreateReportModal from "./create-report-modal";
import { SettingsProvider } from "./settings-context";
import { createDefaultReportQuery, type Report } from "~/types/report";
import { createMemoryStorage } from "~/test/memory-storage";

// Intent: RP-05, RP-06, RP-07 report create/edit modal fields,
// data source lock in edit mode, visibility, tags, and submit validation.
describe("CreateReportModal", () => {
  beforeEach(() => {
    vi.stubGlobal("localStorage", createMemoryStorage());
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("creates a report with chosen data source, visibility, and deduplicated tags", () => {
    const onClose = vi.fn();
    const onCreate = vi.fn();

    render(
      <SettingsProvider>
        <CreateReportModal open onClose={onClose} onCreate={onCreate} />
      </SettingsProvider>,
    );

    const createBtn = screen.getByRole("button", { name: "Create Report" });
    expect(createBtn).toBeDisabled();

    fireEvent.change(screen.getByLabelText("Report Name"), {
      target: { value: "  Monthly Cloud  " },
    });
    fireEvent.change(screen.getByLabelText("Description"), {
      target: { value: "  AWS spend  " },
    });

    const selects = screen.getAllByRole("combobox");
    fireEvent.change(selects[0], { target: { value: "cloudCost" } });
    fireEvent.change(selects[1], { target: { value: "private" } });

    const tagInput = screen.getByLabelText("Tags");
    fireEvent.change(tagInput, { target: { value: "finops" } });
    fireEvent.keyDown(tagInput, { key: "Enter" });
    fireEvent.change(tagInput, { target: { value: "finops" } });
    fireEvent.click(screen.getByRole("button", { name: "Add" }));

    fireEvent.click(createBtn);
    expect(onCreate).toHaveBeenCalledTimes(1);
    expect(onCreate.mock.calls[0][0]).toMatchObject({
      name: "Monthly Cloud",
      description: "AWS spend",
      visibility: "private",
      tags: ["finops"],
      query: expect.objectContaining({ layer: "cloudCost", currency: "USD" }),
    });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("prefills metadata, disables Data Source in edit mode, and calls onUpdate", () => {
    const onClose = vi.fn();
    const onUpdate = vi.fn();
    const report: Report = {
      id: "r-7",
      name: "Old Report",
      description: "Old desc",
      tags: ["a", "b"],
      owner: "You",
      visibility: "private",
      favorite: true,
      query: createDefaultReportQuery("infraAssets"),
      createdAt: "2026-12-01T00:00:00Z",
      updatedAt: "2026-12-01T00:00:00Z",
    };

    render(
      <SettingsProvider>
        <CreateReportModal open onClose={onClose} onUpdate={onUpdate} reportToEdit={report} />
      </SettingsProvider>,
    );

    const selects = screen.getAllByRole("combobox");
    expect(selects[0]).toBeDisabled();

    fireEvent.change(screen.getByLabelText("Report Name"), {
      target: { value: "Edited Report" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save Changes" }));

    expect(onUpdate).toHaveBeenCalledWith("r-7", {
      name: "Edited Report",
      description: "Old desc",
      visibility: "private",
      tags: ["a", "b"],
    });
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
