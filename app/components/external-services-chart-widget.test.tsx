import { render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import ExternalServicesChartWidget from "./external-services-chart-widget";
import ExternalCostsService from "~/services/external-costs";

const mockUseSettings = vi.fn(() => ({ defaultCurrency: "USD" }));

vi.mock("~/components/settings-context", () => ({
  useSettings: () => mockUseSettings(),
}));
vi.mock("~/components/theme-context", () => ({
  useAppTheme: () => ({ theme: "white" }),
}));
vi.mock("./switchable-chart", () => ({
  SwitchableChart: ({ data }: { data: unknown[] }) => (
    <div data-testid="switchable-chart" data-count={data.length} />
  ),
}));
vi.mock("~/services/external-costs", () => ({
  default: {
    fetchExternalGraphCosts: vi.fn(),
    fetchExternalTableCosts: vi.fn(),
  },
}));

const fetchGraph = vi.mocked(ExternalCostsService.fetchExternalGraphCosts);
const fetchTable = vi.mocked(ExternalCostsService.fetchExternalTableCosts);

beforeEach(() => {
  fetchGraph.mockReset();
  fetchTable.mockReset();
  mockUseSettings.mockReturnValue({ defaultCurrency: "USD" });
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  vi.stubGlobal("matchMedia", () => ({
    matches: false,
    addEventListener() {},
    removeEventListener() {},
  }));
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("ExternalServicesChartWidget", () => {
  it("formats table costs using defaultCurrency from settings instead of hardcoding USD", async () => {
    mockUseSettings.mockReturnValue({ defaultCurrency: "EUR" });
    fetchGraph.mockResolvedValue({ timeseries: [] });
    fetchTable.mockResolvedValue({
      customCosts: [{ resource_name: "s3.amazonaws.com", cost: 12.5, domain: "aws" }],
    });

    render(<ExternalServicesChartWidget />);

    expect(await screen.findByText("€12.50")).toBeTruthy();
  });

  it("unwraps timeseries.customCosts and customCosts while ignoring null entries", async () => {
    fetchGraph.mockResolvedValue({
      timeseries: [
        null,
        {
          window: { start: "2026-12-01T00:00:00Z" },
          customCosts: [null, { domain: "aws", cost: 4 }],
        },
      ],
    });
    fetchTable.mockResolvedValue({
      customCosts: [null, { domain: "aws", cost: 4 }],
    });

    render(<ExternalServicesChartWidget />);

    const chart = await screen.findByTestId("switchable-chart");
    expect(chart.getAttribute("data-count")).toBe("1");
    expect(await screen.findByText("$4.00")).toBeTruthy();
  });
});
