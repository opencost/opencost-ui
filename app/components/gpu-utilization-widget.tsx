import { useEffect, useMemo, useState } from "react";
import { Select, SelectItem, Tag } from "@carbon/react";
import { useSettings } from "~/components/settings-context";
import AllocationService from "~/services/allocation";
import { toCurrency, checkCustomWindow, toVerboseTimeRange } from "~/lib/legacy-util";
import {
  DCGM_EXPORTER_HINT,
  GPU_MISSING_VALUE,
  GPU_SORT_DIRECTION_OPTIONS,
  GPU_SORT_OPTIONS,
  buildGpuUtilization,
  formatGpuCount,
  formatGpuHours,
  formatGpuPercent,
  type GpuSortDirection,
  type GpuSortKey,
  type GpuUtilizationRow,
} from "~/lib/gpu-utilization";
import {
  ALLOCATION_AGGREGATE_OPTIONS,
  ALLOCATION_WINDOW_OPTIONS,
  FilterableWidgetHeader,
} from "./scoped-views";

function windowLabel(window: string): string {
  const named = ALLOCATION_WINDOW_OPTIONS.find((o) => o.value === window)?.name;
  if (named) return named;
  if (checkCustomWindow(window)) return toVerboseTimeRange(window) ?? window;
  return window;
}

function aggregateLabel(aggregateBy: string): string {
  return (
    ALLOCATION_AGGREGATE_OPTIONS.find((o) => o.value === aggregateBy)?.name ?? aggregateBy
  ).toLowerCase();
}

function efficiencyColor(efficiency: number | null): string {
  if (efficiency === null) return "var(--cds-text-secondary)";
  if (efficiency < 0.3) return "var(--cds-support-error)";
  if (efficiency < 0.7) return "var(--cds-support-warning)";
  return "var(--cds-support-success)";
}

function SummaryStat({ label, value }: { label: string; value: string }) {
  return (
    <div
      className="min-w-0 rounded border px-3 py-2"
      style={{
        background: "var(--cds-layer-01)",
        borderColor: "var(--cds-border-subtle)",
      }}
    >
      <div className="text-xs" style={{ color: "var(--cds-text-secondary)" }}>
        {label}
      </div>
      <div
        className="mt-0.5 truncate text-sm font-semibold tabular-nums"
        style={{ color: "var(--cds-text-primary)" }}
      >
        {value}
      </div>
    </div>
  );
}

function GpuWorkloadList({
  rows,
  currency,
  topN,
}: {
  rows: GpuUtilizationRow[];
  currency: string;
  topN: number;
}) {
  const shown = rows.slice(0, topN);
  return (
    <div
      className="px-2"
      data-testid="gpu-utilization-ranking"
      style={{ overflowX: "auto" }}
    >
      <div style={{ minWidth: "36rem" }}>
      <div
        className="mb-2 grid gap-3 text-xs"
        style={{
          color: "var(--cds-text-secondary)",
          gridTemplateColumns: "minmax(7rem, 1.4fr) 5.5rem 4.5rem 4.5rem 4.5rem minmax(6rem, 1fr)",
        }}
      >
        <span>Workload</span>
        <span className="text-right">GPU cost</span>
        <span className="text-right">Hours</span>
        <span className="text-right">Avg</span>
        <span className="text-right">Max</span>
        <span>Efficiency</span>
      </div>
      <ul className="m-0 flex list-none flex-col gap-3 p-0">
        {shown.map((row) => {
          const efficiencyLabel = formatGpuPercent(row.gpuEfficiency);
          const barWidth =
            row.gpuEfficiency === null ? 0 : Math.min(Math.max(row.gpuEfficiency, 0), 1) * 100;
          return (
            <li key={row.name}>
              <div
                className="grid items-center gap-3 text-sm"
                style={{
                  gridTemplateColumns:
                    "minmax(7rem, 1.4fr) 5.5rem 4.5rem 4.5rem 4.5rem minmax(6rem, 1fr)",
                }}
              >
                <span className="flex min-w-0 items-center gap-2">
                  <span className="truncate" title={row.name}>
                    {row.name}
                  </span>
                  {!row.hasUsageData && (
                    <Tag
                      type="warm-gray"
                      size="sm"
                      title={DCGM_EXPORTER_HINT}
                    >
                      No DCGM
                    </Tag>
                  )}
                </span>
                <span className="text-right tabular-nums">{toCurrency(row.gpuCost, currency)}</span>
                <span
                  className="text-right text-xs tabular-nums"
                  style={{ color: "var(--cds-text-secondary)" }}
                  title={`${formatGpuCount(row.gpuCount)} GPUs`}
                >
                  {formatGpuHours(row.gpuHours)}
                </span>
                <span className="text-right tabular-nums">{formatGpuPercent(row.gpuUsageAverage)}</span>
                <span className="text-right tabular-nums">{formatGpuPercent(row.gpuUsageMax)}</span>
                <span className="min-w-0">
                  <span
                    className="mb-1 block text-xs font-semibold tabular-nums"
                    style={{ color: efficiencyColor(row.gpuEfficiency) }}
                  >
                    {efficiencyLabel}
                  </span>
                  <span
                    className="block h-2 overflow-hidden rounded"
                    style={{ background: "var(--cds-layer-accent-01)" }}
                    role="img"
                    aria-label={`${row.name}: ${
                      row.gpuEfficiency === null
                        ? "GPU efficiency unavailable"
                        : `${efficiencyLabel} GPU efficiency`
                    }`}
                  >
                    <span
                      className="block h-full"
                      style={{
                        width: `${barWidth}%`,
                        background: efficiencyColor(row.gpuEfficiency),
                      }}
                    />
                  </span>
                </span>
              </div>
            </li>
          );
        })}
      </ul>
      {rows.length > shown.length && (
        <p className="m-0 mt-4 text-xs" style={{ color: "var(--cds-text-secondary)" }}>
          Showing {shown.length} of {rows.length}.
        </p>
      )}
      </div>
    </div>
  );
}

export interface GpuUtilizationWidgetProps {
  title?: string;
  window?: string;
  aggregateBy?: string;
  currency?: string;
  topN?: number;
  sortBy?: GpuSortKey;
  direction?: GpuSortDirection;
}

/**
 * Ranked GPU workloads from `/allocation`, with cost, hours, DCGM usage,
 * and efficiency. Missing telemetry is shown as "—" rather than 0%.
 */
export default function GpuUtilizationWidget({
  title = "GPU Usage & Efficiency",
  window: windowProp = "7d",
  aggregateBy: aggregateByProp = "namespace",
  currency: currencyProp,
  topN = 10,
  sortBy: sortByProp = "gpuCost",
  direction: directionProp = "desc",
}: GpuUtilizationWidgetProps) {
  const { defaultCurrency } = useSettings();
  const currency = currencyProp ?? defaultCurrency;

  const [showFilters, setShowFilters] = useState(false);
  const [window, setWindow] = useState(windowProp);
  const [aggregateBy, setAggregateBy] = useState(aggregateByProp);
  const [sortBy, setSortBy] = useState<GpuSortKey>(sortByProp);
  const [direction, setDirection] = useState<GpuSortDirection>(directionProp);

  const [response, setResponse] = useState<unknown>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      setLoading(true);
      setError(null);
      try {
        // Ask for container alongside the selected dimension so DCGM max
        // survives aggregation; the helper then regroups by aggregateBy.
        const fetchAggregate =
          aggregateBy === "container" ? "container" : `${aggregateBy},container`;
        const data = await AllocationService.fetchAllocation(window, fetchAggregate, {
          accumulate: "day",
          includeIdle: true,
        });
        if (!cancelled) setResponse(data);
      } catch {
        if (!cancelled) {
          setResponse(null);
          setError("Failed to load GPU allocation data.");
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    load();
    return () => {
      cancelled = true;
    };
  }, [window, aggregateBy]);

  const result = useMemo(
    () => buildGpuUtilization(response, { groupBy: aggregateBy, sortBy, direction }),
    [response, aggregateBy, sortBy, direction],
  );

  const missingUsage = result.rows.some((row) => !row.hasUsageData);
  const hasIdleGpu =
    !!result.idle &&
    (result.idle.gpuCost > 0 || result.idle.gpuHours > 0 || result.idle.gpuCount > 0);
  const description = `${windowLabel(window)} by ${aggregateLabel(aggregateBy)}: ${
    direction === "desc" ? "highest" : "lowest"
  } ${GPU_SORT_OPTIONS.find((o) => o.value === sortBy)?.name.toLowerCase() ?? sortBy}`;

  let body: React.ReactNode;
  if (loading) {
    body = (
      <div
        className="flex items-center justify-center text-[var(--cds-text-placeholder)]"
        style={{ height: 240 }}
      >
        Loading…
      </div>
    );
  } else if (error) {
    body = (
      <div className="v2-empty-state" style={{ minHeight: "10rem" }}>
        <p className="v2-empty-state__description">{error}</p>
      </div>
    );
  } else if (result.rows.length === 0 && !hasIdleGpu) {
    body = (
      <div className="v2-empty-state" style={{ minHeight: "10rem" }}>
        <p className="v2-empty-state__description">No GPU workloads in this window</p>
      </div>
    );
  } else {
    body = (
      <div className="flex flex-col gap-4">
        <div
          className="grid gap-2 px-2"
          style={{ gridTemplateColumns: "repeat(auto-fit, minmax(8rem, 1fr))" }}
          data-testid="gpu-utilization-summary"
        >
          <SummaryStat label="GPU cost" value={toCurrency(result.summary.totalGpuCost, currency)} />
          <SummaryStat
            label="Avg efficiency"
            value={formatGpuPercent(result.summary.averageEfficiency)}
          />
          <SummaryStat label="Peak usage" value={formatGpuPercent(result.summary.peakUsage)} />
          <SummaryStat label="GPU hours" value={formatGpuHours(result.summary.totalGpuHours)} />
          <SummaryStat label="GPUs" value={formatGpuCount(result.summary.gpuCount)} />
        </div>
        {missingUsage && (
          <p
            className="m-0 px-2 text-xs"
            style={{ color: "var(--cds-text-secondary)" }}
            data-testid="gpu-dcgm-hint"
          >
            {DCGM_EXPORTER_HINT}
          </p>
        )}
        {result.rows.length > 0 ? (
          <GpuWorkloadList rows={result.rows} currency={currency} topN={topN} />
        ) : (
          <p className="m-0 px-2 text-xs" style={{ color: "var(--cds-text-secondary)" }}>
            No ranked GPU workloads in this window.
          </p>
        )}
        <p className="m-0 px-2 text-xs" style={{ color: "var(--cds-text-secondary)" }}>
          Efficiency is GPU usage divided by GPU request. GPU count is average
          GPUs over the selected range (GPU-hours divided by elapsed hours).
          {result.idle && result.idle.gpuCost > 0
            ? ` Idle GPUs add ${toCurrency(result.idle.gpuCost, currency)} (${formatGpuHours(
                result.idle.gpuHours,
              )}).`
            : ""}
          {result.summary.peakUsage === null && result.summary.hasAnyUsageData
            ? ` Peak usage is ${GPU_MISSING_VALUE} when the allocation response has no max metric.`
            : ""}
        </p>
      </div>
    );
  }

  return (
    <div className="w-full">
      <FilterableWidgetHeader
        title={title}
        description={description}
        expanded={showFilters}
        onToggle={() => setShowFilters((s) => !s)}
        filterContent={
          <div
            className="mb-3 grid items-end gap-3"
            style={{ gridTemplateColumns: "repeat(auto-fit, minmax(120px, 1fr))" }}
          >
            <Select
              id="gpu-utilization-window"
              labelText="Window"
              value={window}
              size="sm"
              onChange={(e) => setWindow(e.target.value)}
            >
              {ALLOCATION_WINDOW_OPTIONS.map((o) => (
                <SelectItem key={o.value} value={o.value} text={o.name} />
              ))}
            </Select>
            <Select
              id="gpu-utilization-aggregate"
              labelText="Aggregate by"
              value={aggregateBy}
              size="sm"
              onChange={(e) => setAggregateBy(e.target.value)}
            >
              {ALLOCATION_AGGREGATE_OPTIONS.map((o) => (
                <SelectItem key={o.value} value={o.value} text={o.name} />
              ))}
            </Select>
            <Select
              id="gpu-utilization-sort"
              labelText="Sort by"
              value={sortBy}
              size="sm"
              onChange={(e) => setSortBy(e.target.value as GpuSortKey)}
            >
              {GPU_SORT_OPTIONS.map((o) => (
                <SelectItem key={o.value} value={o.value} text={o.name} />
              ))}
            </Select>
            <Select
              id="gpu-utilization-direction"
              labelText="Order"
              value={direction}
              size="sm"
              onChange={(e) => setDirection(e.target.value as GpuSortDirection)}
            >
              {GPU_SORT_DIRECTION_OPTIONS.map((o) => (
                <SelectItem key={o.value} value={o.value} text={o.name} />
              ))}
            </Select>
          </div>
        }
      />
      {body}
    </div>
  );
}
