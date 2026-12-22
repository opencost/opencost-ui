import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import GpuUtilizationWidget from "./gpu-utilization-widget";
import AllocationService from "~/services/allocation";

vi.mock("~/components/settings-context", () => ({ useSettings: () => ({ defaultCurrency: "USD" }) }));
vi.mock("~/services/allocation", () => ({
  default: { fetchAllocation: vi.fn() },
}));

const fetchAllocation = vi.mocked(AllocationService.fetchAllocation);

function gpuAlloc({
  name,
  namespace,
  gpuCost,
  gpuHours = 2,
  gpuCount = 1,
  usage,
  request = 1,
  max,
  minutes = 60,
}: {
  name: string;
  namespace: string;
  gpuCost: number;
  gpuHours?: number;
  gpuCount?: number;
  usage?: number | null;
  request?: number | null;
  max?: number | null;
  minutes?: number;
}) {
  return {
    name,
    minutes,
    gpuCost,
    gpuHours,
    gpuCount,
    properties: { namespace, container: name },
    gpuAllocation: {
      gpuUsageAverage: usage === undefined ? 0.5 : usage,
      gpuRequestAverage: request,
    },
    rawAllocationOnly: max === undefined ? { gpuUsageMax: 0.8 } : { gpuUsageMax: max },
  };
}

const sampleResponse = {
  data: [
    {
      "ml/train": gpuAlloc({
        name: "ml/train",
        namespace: "ml",
        gpuCost: 12,
        usage: 0.25,
        max: 0.4,
      }),
      "ml/serve": gpuAlloc({
        name: "ml/serve",
        namespace: "ml",
        gpuCost: 8,
        usage: 0.75,
        max: 0.9,
      }),
      "batch/job": gpuAlloc({
        name: "batch/job",
        namespace: "batch",
        gpuCost: 20,
        usage: 0,
        max: 0.1,
      }),
      "ops/unknown": gpuAlloc({
        name: "ops/unknown",
        namespace: "ops",
        gpuCost: 5,
        usage: null,
        max: null,
      }),
      __idle__: {
        name: "__idle__",
        minutes: 60,
        gpuCost: 3,
        gpuHours: 1,
        gpuCount: 1,
      },
      web: {
        name: "web",
        minutes: 60,
        gpuCost: 0,
        gpuHours: 0,
        gpuCount: 0,
        properties: { namespace: "web" },
      },
    },
  ],
};

function rows() {
  return within(screen.getByTestId("gpu-utilization-ranking")).getAllByRole("listitem");
}

beforeEach(() => {
  fetchAllocation.mockReset();
});

describe("GpuUtilizationWidget", () => {
  it("loads allocation data and ranks GPU namespaces by cost", async () => {
    fetchAllocation.mockResolvedValue(sampleResponse);
    render(<GpuUtilizationWidget />);

    expect(screen.getByText("Loading…")).toBeInTheDocument();
    await screen.findByTestId("gpu-utilization-ranking");

    expect(fetchAllocation).toHaveBeenCalledWith("7d", "namespace,container", {
      accumulate: "day",
      includeIdle: true,
    });
    expect(screen.getByText("GPU Usage & Efficiency")).toBeInTheDocument();
    expect(screen.getByText("Last 7 days by namespace: highest gpu cost")).toBeInTheDocument();

    const ranked = rows();
    expect(ranked.map((r) => r.querySelector("span.truncate")?.textContent)).toEqual([
      "batch",
      "ml",
      "ops",
    ]);
    expect(ranked[0]).toHaveTextContent("$20.00");
    expect(ranked[0]).toHaveTextContent("0.0%");
    expect(ranked[1]).toHaveTextContent("$20.00");
    expect(ranked[1]).toHaveTextContent("50.0%");
    expect(ranked[1]).toHaveTextContent("90.0%");
    expect(ranked[2]).toHaveTextContent("—");
    expect(within(ranked[2]).getByText("No DCGM")).toBeInTheDocument();

    const summary = screen.getByTestId("gpu-utilization-summary");
    expect(summary).toHaveTextContent("$48.00");
    expect(screen.getByTestId("gpu-dcgm-hint")).toHaveTextContent("NVIDIA DCGM exporter");
    expect(screen.getByText(/Idle GPUs add \$3.00/)).toBeInTheDocument();
  });

  it("shows an em dash for missing DCGM data rather than 0%", async () => {
    fetchAllocation.mockResolvedValue({
      data: [
        {
          train: gpuAlloc({
            name: "train",
            namespace: "ml",
            gpuCost: 9,
            usage: null,
            max: null,
          }),
        },
      ],
    });
    render(<GpuUtilizationWidget />);
    await screen.findByTestId("gpu-utilization-ranking");
    const [only] = rows();
    expect(only).toHaveTextContent("—");
    expect(only).not.toHaveTextContent("0.0%");
    expect(screen.getByTestId("gpu-utilization-summary")).toHaveTextContent("—");
    expect(screen.getByTestId("gpu-dcgm-hint")).toBeInTheDocument();
  });

  it("shows genuine 0% usage without the missing-telemetry hint", async () => {
    fetchAllocation.mockResolvedValue({
      data: [
        {
          train: gpuAlloc({
            name: "train",
            namespace: "ml",
            gpuCost: 9,
            usage: 0,
            max: 0,
          }),
        },
      ],
    });
    render(<GpuUtilizationWidget />);
    await screen.findByTestId("gpu-utilization-ranking");
    expect(rows()[0]).toHaveTextContent("0.0%");
    expect(screen.queryByTestId("gpu-dcgm-hint")).not.toBeInTheDocument();
    expect(screen.queryByText("No DCGM")).not.toBeInTheDocument();
  });

  it("re-sorts without refetching and refetches when window or aggregate change", async () => {
    const user = userEvent.setup();
    fetchAllocation.mockResolvedValue(sampleResponse);
    render(<GpuUtilizationWidget />);
    await screen.findByTestId("gpu-utilization-ranking");

    await user.click(screen.getByRole("button", { name: "Toggle filter options" }));
    await user.selectOptions(screen.getByLabelText("Sort by"), "gpuEfficiency");
    expect(rows()[0]).toHaveTextContent("ml");
    expect(fetchAllocation).toHaveBeenCalledTimes(1);

    await user.selectOptions(screen.getByLabelText("Order"), "asc");
    expect(screen.getByText(/lowest efficiency/)).toBeInTheDocument();
    expect(fetchAllocation).toHaveBeenCalledTimes(1);

    await user.selectOptions(screen.getByLabelText("Window"), "48h");
    await waitFor(() => expect(fetchAllocation).toHaveBeenCalledTimes(2));
    await user.selectOptions(screen.getByLabelText("Aggregate by"), "pod");
    await waitFor(() => expect(fetchAllocation).toHaveBeenCalledTimes(3));
    expect(fetchAllocation.mock.calls[2]).toEqual([
      "48h",
      "pod,container",
      { accumulate: "day", includeIdle: true },
    ]);
  });

  it("honours title, window, aggregate, and currency props", async () => {
    fetchAllocation.mockResolvedValue(sampleResponse);
    render(
      <GpuUtilizationWidget
        title="GPUs"
        window="today"
        aggregateBy="container"
        currency="EUR"
      />,
    );
    await screen.findByTestId("gpu-utilization-ranking");
    expect(fetchAllocation).toHaveBeenCalledWith("today", "container", {
      accumulate: "day",
      includeIdle: true,
    });
    expect(screen.getByText("GPUs", { selector: ".v2-widget-title" })).toBeInTheDocument();
    expect(screen.getByTestId("gpu-utilization-summary")).toHaveTextContent("€48.00");
  });

  it("keeps the ranking horizontally scrollable so narrow cards do not clip columns", async () => {
    fetchAllocation.mockResolvedValue(sampleResponse);
    render(<GpuUtilizationWidget />);
    const ranking = await screen.findByTestId("gpu-utilization-ranking");
    expect(ranking).toHaveStyle({ overflowX: "auto" });
    expect(ranking.firstElementChild).toHaveStyle({ minWidth: "36rem" });
  });

  it("keeps the summary visible when only idle GPU allocations are present", async () => {
    fetchAllocation.mockResolvedValue({
      data: [
        {
          __idle__: {
            name: "__idle__",
            minutes: 60,
            gpuCost: 7,
            gpuHours: 2,
            gpuCount: 1,
            window: {
              start: "2026-10-01T00:00:00Z",
              end: "2026-10-01T01:00:00Z",
            },
          },
        },
      ],
    });
    render(<GpuUtilizationWidget />);
    const summary = await screen.findByTestId("gpu-utilization-summary");
    expect(summary).toHaveTextContent("$7.00");
    expect(summary).toHaveTextContent("2.00 h");
    expect(screen.queryByTestId("gpu-utilization-ranking")).not.toBeInTheDocument();
    expect(screen.queryByText("No GPU workloads in this window")).not.toBeInTheDocument();
    expect(screen.getByText(/Idle GPUs add \$7.00/)).toBeInTheDocument();
  });

  it("shows peak usage as unavailable when max telemetry is missing", async () => {
    fetchAllocation.mockResolvedValue({
      data: [
        {
          train: gpuAlloc({
            name: "train",
            namespace: "ml",
            gpuCost: 9,
            usage: 0.4,
            max: null,
          }),
        },
      ],
    });
    render(<GpuUtilizationWidget />);
    await screen.findByTestId("gpu-utilization-ranking");
    expect(screen.getByTestId("gpu-utilization-summary")).toHaveTextContent("—");
    expect(
      screen.getByText(/Peak usage is — when the allocation response has no max metric/),
    ).toBeInTheDocument();
  });

  it("shows an empty state when the window has no GPU workloads", async () => {
    fetchAllocation.mockResolvedValue({
      data: [
        {
          web: { name: "web", gpuCost: 0, gpuHours: 0, gpuCount: 0 },
        },
      ],
    });
    render(<GpuUtilizationWidget />);
    expect(await screen.findByText("No GPU workloads in this window")).toBeInTheDocument();
  });

  it("shows an error state when the allocation request fails", async () => {
    fetchAllocation.mockRejectedValue(new Error("network"));
    render(<GpuUtilizationWidget />);
    expect(await screen.findByText("Failed to load GPU allocation data.")).toBeInTheDocument();
  });

  it("truncates to topN and notes the remainder", async () => {
    fetchAllocation.mockResolvedValue(sampleResponse);
    render(<GpuUtilizationWidget topN={1} />);
    await screen.findByTestId("gpu-utilization-ranking");
    expect(rows()).toHaveLength(1);
    expect(screen.getByText("Showing 1 of 3.")).toBeInTheDocument();
  });
});
