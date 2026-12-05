import { render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import CostAllocationTable from "./cost-allocation-table";
import AllocationService from "~/services/allocation";

vi.mock("~/components/settings-context", () => ({
  useSettings: () => ({ defaultCurrency: "USD" }),
}));
vi.mock("~/services/allocation", () => ({
  default: { fetchAllocation: vi.fn() },
}));

const fetchAllocation = vi.mocked(AllocationService.fetchAllocation);

function alloc(name: string, extra: Record<string, unknown> = {}) {
  return {
    name,
    minutes: 60,
    window: { start: "2026-12-01T00:00:00Z" },
    cpuCost: 1,
    ramCost: 1,
    gpuCost: 0,
    totalCost: 2,
    ...extra,
  };
}

function renderTable(set: Record<string, unknown>) {
  fetchAllocation.mockResolvedValue({ data: [set] });
  render(<CostAllocationTable window="1d" aggregateBy="namespace" />);
}

function cellFor(rowName: string, column: string) {
  // Carbon adds hidden "Click to sort rows by ..." text before each label.
  const headers = screen
    .getAllByRole("columnheader")
    .map((h) => h.textContent ?? "");
  const index = headers.findIndex((h) => h.endsWith(`order${column}`));
  expect(index).toBeGreaterThanOrEqual(0);
  const row = screen.getByText(rowName).closest("tr")!;
  return within(row).getAllByRole("cell")[index];
}

describe("CostAllocationTable GPU efficiency", () => {
  beforeEach(() => fetchAllocation.mockReset());

  it("hides the column when no row has GPU cost", async () => {
    renderTable({ a: alloc("team-a") });
    await screen.findByText("team-a");
    expect(screen.queryByText("GPU efficiency")).toBeNull();
  });

  it("shows usage over request, and a dash without usage data", async () => {
    renderTable({
      "team-a": alloc("team-a", {
        gpuCost: 10,
        totalCost: 12,
        gpuAllocation: { gpuRequestAverage: 2, gpuUsageAverage: 0.5 },
      }),
      "team-b": alloc("team-b", { gpuCost: 10, totalCost: 12 }),
    });
    await screen.findByText("team-a");

    expect(screen.getByText("GPU efficiency")).toBeTruthy();
    expect(cellFor("team-a", "GPU efficiency").textContent).toBe("25%");

    // The dash is a focusable button described by the tooltip text.
    const trigger = within(cellFor("team-b", "GPU efficiency")).getByRole(
      "button",
      { name: "No GPU usage data" },
    );
    expect(trigger.textContent).toBe("—");
    const descId = trigger.getAttribute("aria-describedby");
    expect(descId).toBeTruthy();
    expect(document.getElementById(descId!)?.textContent).toMatch(
      /DCGM exporter/,
    );

    // Totals only count team-a, which has usage data.
    expect(cellFor("Totals", "GPU efficiency").textContent).toBe("25%");
  });

  it("falls back to sorting by total cost when the GPU column is hidden", async () => {
    fetchAllocation.mockResolvedValue({
      data: [
        {
          "team-a": alloc("team-a", {
            gpuCost: 10,
            totalCost: 12,
            gpuAllocation: { gpuRequestAverage: 1, gpuUsageAverage: 1 },
          }),
        },
      ],
    });
    const { rerender } = render(
      <CostAllocationTable window="1d" aggregateBy="namespace" />,
    );
    await screen.findByText("team-a");
    screen.getByText("GPU efficiency").closest("button")!.click();

    // A new window without GPU cost hides the GPU column.
    fetchAllocation.mockResolvedValue({
      data: [
        {
          cheap: alloc("cheap", { totalCost: 1 }),
          pricey: alloc("pricey", { totalCost: 50 }),
          mid: alloc("mid", { totalCost: 10 }),
        },
      ],
    });
    rerender(<CostAllocationTable window="2d" aggregateBy="namespace" />);
    await screen.findByText("pricey");

    expect(screen.queryByText("GPU efficiency")).toBeNull();
    const names = screen
      .getAllByRole("row")
      .slice(2) // header and totals rows
      .map((r) => within(r).getAllByRole("cell")[0].textContent);
    expect(names).toEqual(["pricey", "mid", "cheap"]);
  });
});
