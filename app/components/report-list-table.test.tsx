import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { describe, expect, it, vi } from "vitest";
import ReportListTable from "./report-list-table";
import { createDefaultReportQuery, type Report } from "~/types/report";

// Intent: RP-02, RP-03, RP-08 report catalog empty messages, tag truncation,
// visibility badges, favorite indicators, and row-scoped action callbacks.
describe("ReportListTable", () => {
  const sampleReport = (overrides: Partial<Report> = {}): Report => ({
    id: "r-1",
    name: "Alpha Report",
    description: "desc",
    tags: ["t1", "t2", "t3", "t4"],
    owner: "You",
    visibility: "public",
    favorite: true,
    query: createDefaultReportQuery("allocation"),
    createdAt: "2026-12-10T00:00:00Z",
    updatedAt: "2026-12-11T00:00:00Z",
    ...overrides,
  });

  it("shows distinct empty messages for zero total reports vs no filter matches", () => {
    const { rerender } = render(
      <MemoryRouter>
        <ReportListTable
          reports={[]}
          totalReportCount={0}
          onEdit={vi.fn()}
          onShare={vi.fn()}
          onDelete={vi.fn()}
        />
      </MemoryRouter>,
    );
    expect(
      screen.getByText("You do not have any reports yet. Create a report to get started."),
    ).toBeInTheDocument();

    rerender(
      <MemoryRouter>
        <ReportListTable
          reports={[]}
          totalReportCount={2}
          onEdit={vi.fn()}
          onShare={vi.fn()}
          onDelete={vi.fn()}
        />
      </MemoryRouter>,
    );
    expect(
      screen.getByText("No reports match the selected search and filters."),
    ).toBeInTheDocument();
  });

  it("renders up to 3 tags or --, visibility badges, and triggers row actions", () => {
    const onEdit = vi.fn();
    const onShare = vi.fn();
    const onDelete = vi.fn();
    const r1 = sampleReport();
    const r2 = sampleReport({
      id: "r-2",
      name: "Private Empty Tags",
      visibility: "private",
      favorite: false,
      tags: [],
    });

    render(
      <MemoryRouter>
        <ReportListTable
          reports={[r1, r2]}
          totalReportCount={2}
          onEdit={onEdit}
          onShare={onShare}
          onDelete={onDelete}
        />
      </MemoryRouter>,
    );

    expect(screen.getByRole("link", { name: "Alpha Report" })).toHaveAttribute(
      "href",
      "/report/r-1",
    );
    expect(screen.getByText("t1")).toBeInTheDocument();
    expect(screen.getByText("t3")).toBeInTheDocument();
    expect(screen.queryByText("t4")).not.toBeInTheDocument();
    expect(screen.getByText("--")).toBeInTheDocument();
    expect(screen.getByText("Public")).toBeInTheDocument();
    expect(screen.getByText("Private")).toBeInTheDocument();

    fireEvent.click(screen.getAllByRole("button", { name: "Edit report" })[0]);
    fireEvent.click(screen.getAllByRole("button", { name: "Share report" })[1]);
    fireEvent.click(screen.getAllByRole("button", { name: "Delete report" })[0]);

    expect(onEdit).toHaveBeenCalledWith(r1);
    expect(onShare).toHaveBeenCalledWith(r2);
    expect(onDelete).toHaveBeenCalledWith(r1);
  });
});
