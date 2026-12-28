import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import AssetsVisualization from "./assets-visualization";
import { parseAssetsResponse } from "~/lib/assets-api";
import AssetsService from "~/services/assets";

vi.mock("~/components/theme-context", () => ({ useAppTheme: () => ({ theme: "white" }) }));
vi.mock("@carbon/charts-react", () => ({ PieChart: () => null }));
vi.mock("./switchable-chart", () => ({ SwitchableChart: () => null }));
vi.mock("~/services/assets", () => ({ default: { fetchAssets: vi.fn() } }));

const fetchAssets = vi.mocked(AssetsService.fetchAssets);

const node = (name: string, extra: Record<string, unknown> = {}) => ({
  type: "Node",
  properties: { name, provider: "GCP", cluster: "c1", category: "Compute" },
  end: "2026-12-01T00:00:00Z",
  cpuCores: 16,
  ramBytes: 64 * 1024 ** 3,
  cpuCost: 3,
  ramCost: 2,
  totalCost: 5,
  ...extra,
});

function mockAssets(data: Record<string, unknown>) {
  fetchAssets.mockResolvedValue(parseAssetsResponse({ data }));
}

beforeEach(() => {
  fetchAssets.mockReset();
  // Carbon's tabs need these, and jsdom has neither.
  vi.stubGlobal("ResizeObserver", class {
    observe() {}
    unobserve() {}
    disconnect() {}
  });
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

describe("AssetsVisualization GPUs", () => {
  it("shows the GPU count next to vCPU and RAM", async () => {
    mockAssets({
      a: node("gpu-node", { gpuCount: 2, gpuCost: 20, totalCost: 25 }),
    });
    render(<AssetsVisualization />);

    expect((await screen.findAllByText("16 vCPU · 64 GB · 2 GPU")).length).toBeGreaterThan(0);
  });

  it("rounds a fractional average and leaves nodes without GPUs unchanged", async () => {
    mockAssets({
      a: node("autoscaled", { gpuCount: 1.3333333, gpuCost: 9 }),
      b: node("cpu-node", { gpuCount: 0, gpuCost: 0 }),
    });
    render(<AssetsVisualization />);

    expect((await screen.findAllByText("16 vCPU · 64 GB · 1.33 GPU")).length).toBeGreaterThan(0);
    expect(screen.getAllByText("16 vCPU · 64 GB").length).toBeGreaterThan(0);
  });

  it("exports GPU count and cost, and leaves them blank for assets that don't report GPUs", async () => {
    mockAssets({
      a: node("gpu-node", { gpuCount: 2, gpuCost: 20, totalCost: 25 }),
      b: node("no-minutes", { gpuCount: null, gpuCost: null, totalCost: 2 }),
      c: {
        type: "Disk",
        properties: { name: "disk-1" },
        end: "2026-12-01T00:00:00Z",
        totalCost: 1,
      },
    });
    let blob: Blob | undefined;
    URL.createObjectURL = vi.fn((b: Blob | MediaSource) => {
      blob = b as Blob;
      return "blob:test";
    });
    URL.revokeObjectURL = vi.fn();
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    render(<AssetsVisualization />);

    await userEvent.click(await screen.findByRole("button", { name: "Export CSV" }));

    const [header, gpuNode, noValue, disk] = (await blob!.text())
      .split("\n")
      .map((line) => line.split(","));
    expect(header.slice(-2)).toEqual(["GPU Count", "GPU Cost"]);
    expect(gpuNode.slice(-2)).toEqual(["2", "20.0000"]);
    expect(noValue.slice(-2)).toEqual(["", ""]);
    expect(disk.slice(-2)).toEqual(["", ""]);
    expect(gpuNode).toHaveLength(header.length);
    expect(disk).toHaveLength(header.length);
  });
});
