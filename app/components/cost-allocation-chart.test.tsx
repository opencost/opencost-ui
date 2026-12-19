import { act, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import CostAllocationChart from "./cost-allocation-chart";
import AllocationService from "~/services/allocation";

vi.mock("@carbon/charts-react", () => import("~/test/carbon-charts-stub"));
vi.mock("@carbon/charts", () => ({ ScaleTypes: { LINEAR: "linear", LABELS: "labels" } }));
vi.mock("~/components/settings-context", () => ({ useSettings: () => ({ defaultCurrency: "USD" }) }));
vi.mock("~/components/theme-context", () => ({ useAppTheme: () => ({ theme: "g100" }) }));
vi.mock("~/services/allocation", () => ({ default: { fetchAllocation: vi.fn() } }));

const fetchAllocation = vi.mocked(AllocationService.fetchAllocation);

async function settle() {
  // Let pending effects, fetches and re-renders run their course.
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 50));
  });
}

beforeEach(() => {
  fetchAllocation.mockReset();
});

describe("CostAllocationChart", () => {
  // Dashboard widgets render without shared filters. The effect used to depend
  // on a new [] every render, so it refetched forever and the widget flashed
  // between "Loading…" and the chart (opencost/opencost-ui#349).
  it.each([
    ["no data", { data: [] }],
    ["data", { data: [{ "ns-a": { name: "ns-a", totalCost: 1, window: { start: "2026-12-01T00:00:00Z" } } }] }],
  ])("fetches once and stops loading with %s", async (_, response) => {
    fetchAllocation.mockResolvedValue(response);
    render(<CostAllocationChart />);
    await settle();

    expect(fetchAllocation).toHaveBeenCalledTimes(1);
    expect(screen.queryByText("Loading…")).not.toBeInTheDocument();
  });
});
