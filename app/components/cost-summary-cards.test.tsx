import { render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import CostSummaryCards from "./cost-summary-cards";
import AllocationService from "~/services/allocation";
import CloudCostService from "~/services/cloud-cost";
import ExternalCostsService from "~/services/external-costs";

vi.mock("~/components/settings-context", () => ({
  useSettings: () => ({ defaultCurrency: "USD" }),
}));
vi.mock("~/services/allocation", () => ({ default: { fetchAllocation: vi.fn() } }));
vi.mock("~/services/cloud-cost", () => ({ default: { fetchCloudCostData: vi.fn() } }));
vi.mock("~/services/external-costs", () => ({
  default: { fetchExternalTableCosts: vi.fn() },
}));

function metricValue(label: string): string {
  return screen.getByText(label).parentElement!.nextElementSibling!.textContent ?? "";
}

beforeEach(() => {
  vi.mocked(AllocationService.fetchAllocation).mockResolvedValue({ data: [] });
  vi.mocked(CloudCostService.fetchCloudCostData).mockResolvedValue({ tableTotal: { cost: 0 } });
});

describe("CostSummaryCards", () => {
  it("sums the customCosts returned by /customCost/total", async () => {
    // Shape of CostResponse in opencost pkg/customcost/types.go.
    vi.mocked(ExternalCostsService.fetchExternalTableCosts).mockResolvedValue({
      totalCost: 12.5,
      customCosts: [{ cost: 10 }, { cost: 2.5 }],
    });
    render(<CostSummaryCards />);
    await waitFor(() => expect(metricValue("External Costs")).toBe("$12.50"));
  });
});
