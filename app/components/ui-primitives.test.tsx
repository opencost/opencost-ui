import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import AppHeader from "./app-header";
import AppMuiThemeBridge from "./app-mui-theme-bridge";
import { ChartTypeToggle } from "./chart-type-toggle";
import { SwitchableChart } from "./switchable-chart";
import {
  AllocationFilterControls,
  AssetsFilterControls,
} from "./scoped-views";
import { ThemeProvider } from "./theme-context";
import WidgetCard from "./widget-card";
import { createMemoryStorage } from "~/test/memory-storage";

vi.mock("@carbon/charts-react", async () => import("~/test/carbon-charts-stub"));

// Intent: SH-07, CH-01..04 shared UI primitives (header theme toggle,
// MUI theme bridge, WidgetCard header/padding, ChartTypeToggle, SwitchableChart modes).
describe("shared UI primitives", () => {
  beforeEach(() => {
    vi.stubGlobal("localStorage", createMemoryStorage());
    document.documentElement.removeAttribute("data-carbon-theme");
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("toggles light/dark theme in AppHeader and propagates mode through AppMuiThemeBridge", () => {
    render(
      <ThemeProvider>
        <AppMuiThemeBridge>
          <AppHeader>
            <span>extra</span>
          </AppHeader>
        </AppMuiThemeBridge>
      </ThemeProvider>,
    );

    const toggle = screen.getByRole("button", { name: "Switch to dark theme" });
    expect(toggle).toHaveAttribute("aria-pressed", "false");
    fireEvent.click(toggle);

    const lightBtn = screen.getByRole("button", { name: "Switch to light theme" });
    expect(lightBtn).toHaveAttribute("aria-pressed", "true");
  });

  it("renders WidgetCard with optional header, description, actions, and noPadding toggle", () => {
    const { rerender } = render(
      <WidgetCard title="Spend" description="Last 7d" headerActions={<button>Act</button>}>
        <div>Body</div>
      </WidgetCard>,
    );
    expect(screen.getByText("Spend")).toBeInTheDocument();
    expect(screen.getByText("Last 7d")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Act" })).toBeInTheDocument();

    rerender(
      <WidgetCard noPadding>
        <div>Edge</div>
      </WidgetCard>,
    );
    expect(screen.getByText("Edge")).toBeInTheDocument();
  });

  it("switches ChartTypeToggle and SwitchableChart across stacked/unstacked bar and line modes", () => {
    const onChange = vi.fn();
    const { rerender: rerenderToggle } = render(<ChartTypeToggle mode="bar" onChange={onChange} />);
    fireEvent.click(screen.getByRole("button", { name: "Line chart" }));
    expect(onChange).toHaveBeenCalledWith("line");
    rerenderToggle(<ChartTypeToggle mode="line" onChange={onChange} />);
    fireEvent.click(screen.getByRole("button", { name: "Bar chart" }));
    expect(onChange).toHaveBeenCalledWith("bar");

    const sampleData = [{ group: "apps", key: "Dec 10", value: 12 }];
    const baseOpts = { axes: { left: { mapsTo: "value" } }, bars: { maxWidth: 32 } };

    const { rerender } = render(
      <SwitchableChart data={sampleData} options={baseOpts} mode="bar" stacked />,
    );
    expect(screen.getByTestId("StackedBarChart")).toBeInTheDocument();

    rerender(<SwitchableChart data={sampleData} options={baseOpts} mode="bar" stacked={false} />);
    expect(screen.getByTestId("SimpleBarChart")).toBeInTheDocument();

    rerender(<SwitchableChart data={sampleData} options={baseOpts} mode="line" stacked />);
    expect(screen.getByTestId("StackedAreaChart")).toBeInTheDocument();

    rerender(<SwitchableChart data={sampleData} options={baseOpts} mode="line" stacked={false} />);
    expect(screen.getByTestId("LineChart")).toBeInTheDocument();
  });

  it("handles AllocationFilterControls custom label normalization and AssetsFilterControls options", () => {
    const onAgg = vi.fn();
    const onAcc = vi.fn();
    const onWin = vi.fn();
    const onIdle = vi.fn();
    const { unmount } = render(
      <AllocationFilterControls
        window="7d"
        aggregateBy="namespace"
        accumulate="day"
        includeIdle
        includeUnallocated
        onWindowChange={onWin}
        onAggregateByChange={onAgg}
        onAccumulateChange={onAcc}
        onIncludeIdleChange={onIdle}
        onIncludeUnallocatedChange={vi.fn()}
        idPrefix="test-alloc"
      />,
    );

    const aggInput = screen.getByRole("combobox", { name: /Aggregate by/i });
    fireEvent.change(aggInput, { target: { value: "team" } });
    fireEvent.keyDown(aggInput, { key: "Enter" });
    expect(onAgg).toHaveBeenCalledWith("label:team");

    fireEvent.change(aggInput, { target: { value: "label:env" } });
    fireEvent.keyDown(aggInput, { key: "Enter" });
    expect(onAgg).toHaveBeenCalledWith("label:env");
    unmount();

    const onAssetsAgg = vi.fn();
    const onAssetsAcc = vi.fn();
    const onAssetsIdle = vi.fn();
    render(
      <AssetsFilterControls
        window="7d"
        aggregateBy="assetType"
        accumulate
        includeIdle
        onWindowChange={vi.fn()}
        onAggregateByChange={onAssetsAgg}
        onAccumulateChange={onAssetsAcc}
        onIncludeIdleChange={onAssetsIdle}
        idPrefix="test-assets"
      />,
    );
    fireEvent.change(screen.getByLabelText("Aggregate by"), { target: { value: "cluster" } });
    fireEvent.change(screen.getByLabelText("Time"), { target: { value: "false" } });
    fireEvent.click(screen.getByLabelText("Include idle"));
    expect(onAssetsAgg).toHaveBeenCalledWith("cluster");
    expect(onAssetsAcc).toHaveBeenCalledWith(false);
    expect(onAssetsIdle).toHaveBeenCalledWith(false);
  });
});
