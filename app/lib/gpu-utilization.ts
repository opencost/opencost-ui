/**
 * GPU usage and efficiency helpers for `/allocation` responses.
 *
 * OpenCost reports GPU usage from the NVIDIA DCGM exporter as a 0–1 fraction.
 * Without that exporter, `gpuAllocation.gpuUsageAverage` is null and the
 * backend's `gpuEfficiency` is always 0, so missing telemetry is kept distinct
 * from a genuine 0% reading.
 */

export const GPU_MISSING_VALUE = "—";

export const DCGM_EXPORTER_HINT =
  "GPU usage requires the NVIDIA DCGM exporter. Cost and GPU hours are still shown.";

export const GPU_SORT_OPTIONS = [
  { name: "GPU cost", value: "gpuCost" },
  { name: "Efficiency", value: "gpuEfficiency" },
  { name: "Peak usage", value: "gpuUsageMax" },
  { name: "Average usage", value: "gpuUsageAverage" },
  { name: "GPU hours", value: "gpuHours" },
] as const;

export const GPU_SORT_DIRECTION_OPTIONS = [
  { name: "Highest first", value: "desc" },
  { name: "Lowest first", value: "asc" },
] as const;

export type GpuSortKey = (typeof GPU_SORT_OPTIONS)[number]["value"];
export type GpuSortDirection = (typeof GPU_SORT_DIRECTION_OPTIONS)[number]["value"];

export interface GpuAllocationProperties {
  cluster?: string;
  node?: string;
  namespace?: string;
  controller?: string;
  controllerKind?: string;
  pod?: string;
  container?: string;
  service?: string;
  services?: string[];
  labels?: Record<string, string>;
}

export interface GpuAllocationLike {
  name?: string;
  minutes?: number | null;
  window?: { start?: string; end?: string } | null;
  gpuCost?: number | null;
  gpuHours?: number | null;
  gpuCount?: number | null;
  gpuEfficiency?: number | null;
  gpuUsageAverage?: number | null;
  gpuUsageMax?: number | null;
  gpuRequestAverage?: number | null;
  gpuAllocation?: {
    gpuUsageAverage?: number | null;
    gpuRequestAverage?: number | null;
  } | null;
  rawAllocationOnly?: {
    gpuUsageMax?: number | null;
  } | null;
  properties?: GpuAllocationProperties | null;
}

export interface GpuUtilizationRow {
  name: string;
  gpuCost: number;
  gpuHours: number;
  gpuCount: number;
  gpuUsageAverage: number | null;
  gpuUsageMax: number | null;
  gpuRequestAverage: number | null;
  gpuEfficiency: number | null;
  hasUsageData: boolean;
}

export interface GpuUtilizationSummary {
  totalGpuCost: number;
  totalGpuHours: number;
  gpuCount: number;
  averageEfficiency: number | null;
  peakUsage: number | null;
  idleGpuCost: number;
  idleGpuHours: number;
  rowsWithUsage: number;
  rowsWithoutUsage: number;
  hasAnyUsageData: boolean;
}

export interface GpuUtilizationResult {
  rows: GpuUtilizationRow[];
  idle: GpuUtilizationRow | null;
  summary: GpuUtilizationSummary;
}

export interface BuildGpuUtilizationOptions {
  /** When set, regroup allocations by this OpenCost aggregate property. */
  groupBy?: string;
  sortBy?: GpuSortKey;
  direction?: GpuSortDirection;
}

interface GpuAccumulator {
  name: string;
  gpuCost: number;
  gpuHours: number;
  minutes: number;
  gpuCountWeighted: number;
  gpuCountWeight: number;
  usageMinutes: number;
  usageWeight: number;
  requestMinutes: number;
  requestWeight: number;
  gpuUsageMax: number | null;
  sawUsage: boolean;
}

const IDLE_NAME = "__idle__";

const KIND_AGGREGATES = new Set(["daemonset", "deployment", "job", "statefulset"]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Finite numbers only; `0` is kept, while null/undefined/NaN mean missing. */
export function readFiniteNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

export function isIdleAllocationName(name: string | undefined): boolean {
  return typeof name === "string" && name.includes(IDLE_NAME);
}

export function readGpuUsageAverage(alloc: GpuAllocationLike): number | null {
  const nested = readFiniteNumber(alloc.gpuAllocation?.gpuUsageAverage);
  if (nested !== null) return nested;
  return readFiniteNumber(alloc.gpuUsageAverage);
}

export function readGpuRequestAverage(alloc: GpuAllocationLike): number | null {
  const nested = readFiniteNumber(alloc.gpuAllocation?.gpuRequestAverage);
  if (nested !== null) return nested;
  return readFiniteNumber(alloc.gpuRequestAverage);
}

export function readGpuUsageMax(alloc: GpuAllocationLike): number | null {
  const raw = readFiniteNumber(alloc.rawAllocationOnly?.gpuUsageMax);
  if (raw !== null) return raw;
  return readFiniteNumber(alloc.gpuUsageMax);
}

/**
 * Matches OpenCost `Allocation.GPUEfficiency`, except missing usage stays
 * `null` instead of collapsing to 0.
 */
export function computeGpuEfficiency(input: {
  gpuUsageAverage: number | null;
  gpuRequestAverage: number | null;
  gpuCost: number;
}): number | null {
  const { gpuUsageAverage, gpuRequestAverage, gpuCost } = input;
  if (gpuUsageAverage === null) return null;
  if (gpuRequestAverage !== null && gpuRequestAverage > 0 && gpuUsageAverage > 0) {
    return gpuUsageAverage / gpuRequestAverage;
  }
  if (gpuUsageAverage === 0 || gpuCost === 0) return 0;
  return 1;
}

export function hasGpuWorkload(alloc: GpuAllocationLike): boolean {
  const gpuCost = readFiniteNumber(alloc.gpuCost) ?? 0;
  const gpuHours = readFiniteNumber(alloc.gpuHours) ?? 0;
  const gpuCount = readFiniteNumber(alloc.gpuCount) ?? 0;
  return gpuCost > 0 || gpuHours > 0 || gpuCount > 0;
}

function isAllocationRecord(value: unknown): value is GpuAllocationLike {
  if (!isRecord(value)) return false;
  return (
    typeof value.name === "string" ||
    "gpuCost" in value ||
    "cpuCost" in value ||
    "totalCost" in value ||
    "gpuHours" in value
  );
}

function isAllocationSet(value: unknown): boolean {
  if (Array.isArray(value)) {
    return value.every((item) => item == null || isAllocationRecord(item));
  }
  if (!isRecord(value)) return false;
  if (isAllocationRecord(value) && ("gpuCost" in value || "cpuCost" in value || "totalCost" in value)) {
    return false;
  }
  const entries = Object.values(value);
  return entries.length === 0 || entries.every((item) => item == null || isAllocationRecord(item));
}

function allocationsFromSet(set: unknown): GpuAllocationLike[] {
  if (set == null) return [];
  if (Array.isArray(set)) {
    return set.filter((item): item is GpuAllocationLike => isAllocationRecord(item));
  }
  if (!isRecord(set)) return [];
  return Object.entries(set).flatMap(([key, value]) => {
    if (!isAllocationRecord(value)) return [];
    return [{ ...value, name: value.name ?? key }];
  });
}

/**
 * Normalizes cumulative sets, multi-window ranges, and `{ data }` envelopes
 * into a list of allocation sets.
 */
export function extractAllocationSets(response: unknown): unknown[] {
  if (response == null) return [];

  const payload =
    isRecord(response) && "data" in response ? response.data : response;

  if (payload == null) return [];

  if (Array.isArray(payload)) {
    if (payload.length === 0) return [];
    if (payload.every((item) => item == null || isAllocationSet(item))) {
      return payload.filter((item) => item != null);
    }
    if (payload.every((item) => item == null || isAllocationRecord(item))) {
      return [payload];
    }
    return payload.filter((item) => item != null && isAllocationSet(item));
  }

  if (isAllocationSet(payload)) return [payload];
  if (isAllocationRecord(payload)) return [[payload]];
  return [];
}

function propertyValue(alloc: GpuAllocationLike, groupBy: string): string | null {
  const props = alloc.properties;
  if (!props) return null;

  if (groupBy.startsWith("label:")) {
    const label = groupBy.slice("label:".length);
    const value = props.labels?.[label];
    return value && value.trim() ? value : null;
  }

  if (KIND_AGGREGATES.has(groupBy)) {
    const kind = (props.controllerKind ?? "").toLowerCase();
    if (kind && kind !== groupBy) return null;
    const controller = props.controller?.trim();
    return controller || null;
  }

  if (groupBy === "controller") {
    const kind = props.controllerKind?.trim();
    const controller = props.controller?.trim();
    if (kind && controller) return `${kind}:${controller}`;
    return null;
  }

  if (groupBy === "service") {
    const service = props.service?.trim() || props.services?.find((value) => value.trim());
    return service || null;
  }

  const field = groupBy as keyof GpuAllocationProperties;
  const value = props[field];
  return typeof value === "string" && value.trim() ? value : null;
}

export function allocationGroupKey(
  alloc: GpuAllocationLike,
  groupBy?: string,
): string | null {
  const name = alloc.name ?? "";
  if (!groupBy) return name || null;

  const fromProps = propertyValue(alloc, groupBy);
  if (fromProps) return fromProps;

  if (KIND_AGGREGATES.has(groupBy) && alloc.properties?.controllerKind) {
    const kind = alloc.properties.controllerKind.toLowerCase();
    if (kind && kind !== groupBy) return null;
  }

  // `aggregate=namespace,container` keys look like "ml/trainer" when properties
  // are omitted; drop the container suffix so rows still regroup.
  if (groupBy !== "container" && name.includes("/")) {
    const prefix = name.slice(0, name.lastIndexOf("/")).trim();
    if (prefix) return prefix;
  }

  return name || null;
}

function emptyAccumulator(name: string): GpuAccumulator {
  return {
    name,
    gpuCost: 0,
    gpuHours: 0,
    minutes: 0,
    gpuCountWeighted: 0,
    gpuCountWeight: 0,
    usageMinutes: 0,
    usageWeight: 0,
    requestMinutes: 0,
    requestWeight: 0,
    gpuUsageMax: null,
    sawUsage: false,
  };
}

function allocationMinutes(alloc: GpuAllocationLike): number {
  const minutes = readFiniteNumber(alloc.minutes);
  if (minutes !== null && minutes > 0) return minutes;
  const hours = readFiniteNumber(alloc.gpuHours);
  if (hours !== null && hours > 0) return hours * 60;
  return 0;
}

function addAllocation(acc: GpuAccumulator, alloc: GpuAllocationLike): void {
  const gpuCost = readFiniteNumber(alloc.gpuCost) ?? 0;
  const gpuHours = readFiniteNumber(alloc.gpuHours) ?? 0;
  const minutes = allocationMinutes(alloc);
  const gpuCount = readFiniteNumber(alloc.gpuCount);

  acc.gpuCost += gpuCost;
  acc.gpuHours += gpuHours;
  acc.minutes += minutes;

  if (gpuCount !== null) {
    const weight = minutes > 0 ? minutes : 1;
    acc.gpuCountWeighted += gpuCount * weight;
    acc.gpuCountWeight += weight;
  }

  const usage = readGpuUsageAverage(alloc);
  if (usage !== null) {
    const weight = minutes > 0 ? minutes : 1;
    acc.usageMinutes += usage * weight;
    acc.usageWeight += weight;
    acc.sawUsage = true;
  }

  const request = readGpuRequestAverage(alloc);
  // Request is only meaningful for efficiency when the same window has usage.
  if (request !== null && usage !== null) {
    const weight = minutes > 0 ? minutes : 1;
    acc.requestMinutes += request * weight;
    acc.requestWeight += weight;
  }

  const usageMax = readGpuUsageMax(alloc);
  if (usageMax !== null) {
    acc.gpuUsageMax = acc.gpuUsageMax === null ? usageMax : Math.max(acc.gpuUsageMax, usageMax);
  }
}

function windowDurationMinutes(alloc: GpuAllocationLike): number | null {
  const start = alloc.window?.start;
  const end = alloc.window?.end;
  if (start && end) {
    const ms = Date.parse(end) - Date.parse(start);
    if (Number.isFinite(ms) && ms > 0) return ms / 60000;
  }
  const minutes = readFiniteNumber(alloc.minutes);
  return minutes !== null && minutes > 0 ? minutes : null;
}

function setDurationMinutes(allocs: GpuAllocationLike[]): number {
  let duration = 0;
  for (const alloc of allocs) {
    const minutes = windowDurationMinutes(alloc);
    if (minutes !== null && minutes > duration) duration = minutes;
  }
  return duration;
}

/**
 * Average GPUs over the elapsed query range: GPU-hours divided by elapsed
 * hours. Concurrent allocations in the same window add hours without adding
 * duration, and windows where the workload is absent still count in the
 * elapsed time.
 */
function averageGpuCount(gpuHours: number, elapsedMinutes: number, fallback: GpuAccumulator): number {
  if (elapsedMinutes > 0) return gpuHours / (elapsedMinutes / 60);
  if (fallback.minutes > 0) return fallback.gpuHours / (fallback.minutes / 60);
  if (fallback.gpuCountWeight > 0) return fallback.gpuCountWeighted / fallback.gpuCountWeight;
  return 0;
}

function finalizeRow(acc: GpuAccumulator, elapsedMinutes: number): GpuUtilizationRow {
  const gpuUsageAverage =
    acc.sawUsage && acc.usageWeight > 0 ? acc.usageMinutes / acc.usageWeight : null;
  const gpuRequestAverage =
    acc.requestWeight > 0 ? acc.requestMinutes / acc.requestWeight : null;
  const gpuCount = averageGpuCount(acc.gpuHours, elapsedMinutes, acc);

  return {
    name: acc.name,
    gpuCost: acc.gpuCost,
    gpuHours: acc.gpuHours,
    gpuCount,
    gpuUsageAverage,
    gpuUsageMax: acc.gpuUsageMax,
    gpuRequestAverage,
    gpuEfficiency: computeGpuEfficiency({
      gpuUsageAverage,
      gpuRequestAverage,
      gpuCost: acc.gpuCost,
    }),
    hasUsageData: gpuUsageAverage !== null,
  };
}

function compareNullableNumber(
  a: number | null,
  b: number | null,
  direction: GpuSortDirection,
): number {
  if (a === null && b === null) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  return direction === "desc" ? b - a : a - b;
}

export function sortGpuRows(
  rows: GpuUtilizationRow[],
  sortBy: GpuSortKey = "gpuCost",
  direction: GpuSortDirection = "desc",
): GpuUtilizationRow[] {
  return [...rows].sort((left, right) => {
    const cmp = compareNullableNumber(left[sortBy], right[sortBy], direction);
    if (cmp !== 0) return cmp;
    return left.name.localeCompare(right.name);
  });
}

export function summarizeGpuUtilization(
  rows: GpuUtilizationRow[],
  idle: GpuUtilizationRow | null = null,
): GpuUtilizationSummary {
  const withUsage = rows.filter((row) => row.gpuEfficiency !== null);
  const peakCandidates = rows
    .map((row) => row.gpuUsageMax)
    .filter((value): value is number => value !== null);

  const workloadCost = rows.reduce((sum, row) => sum + row.gpuCost, 0);
  const workloadHours = rows.reduce((sum, row) => sum + row.gpuHours, 0);
  const idleGpuCost = idle?.gpuCost ?? 0;
  const idleGpuHours = idle?.gpuHours ?? 0;

  return {
    totalGpuCost: workloadCost + idleGpuCost,
    totalGpuHours: workloadHours + idleGpuHours,
    gpuCount: rows.reduce((sum, row) => sum + row.gpuCount, 0) + (idle?.gpuCount ?? 0),
    averageEfficiency:
      withUsage.length > 0
        ? withUsage.reduce((sum, row) => sum + (row.gpuEfficiency ?? 0), 0) / withUsage.length
        : null,
    peakUsage: peakCandidates.length > 0 ? Math.max(...peakCandidates) : null,
    idleGpuCost,
    idleGpuHours,
    rowsWithUsage: withUsage.length,
    rowsWithoutUsage: rows.length - withUsage.length,
    hasAnyUsageData: withUsage.length > 0 || (idle?.hasUsageData ?? false),
  };
}

export function formatGpuPercent(value: number | null, digits = 1): string {
  if (value === null || !Number.isFinite(value)) return GPU_MISSING_VALUE;
  return `${(value * 100).toFixed(digits)}%`;
}

export function formatGpuHours(value: number): string {
  if (!Number.isFinite(value)) return GPU_MISSING_VALUE;
  return `${value.toFixed(value >= 10 ? 1 : 2)} h`;
}

export function formatGpuCount(value: number): string {
  if (!Number.isFinite(value)) return GPU_MISSING_VALUE;
  return value.toFixed(value >= 10 ? 1 : 2);
}

export function buildGpuUtilization(
  response: unknown,
  options: BuildGpuUtilizationOptions = {},
): GpuUtilizationResult {
  const { groupBy, sortBy = "gpuCost", direction = "desc" } = options;
  const groups = new Map<string, GpuAccumulator>();
  let idleAcc: GpuAccumulator | null = null;
  let elapsedMinutes = 0;

  for (const set of extractAllocationSets(response)) {
    const allocs = allocationsFromSet(set);
    elapsedMinutes += setDurationMinutes(allocs);
    for (const alloc of allocs) {
      const rawName = alloc.name ?? "";
      if (isIdleAllocationName(rawName)) {
        if (!hasGpuWorkload(alloc) && readGpuUsageAverage(alloc) === null) continue;
        idleAcc ??= emptyAccumulator(IDLE_NAME);
        addAllocation(idleAcc, alloc);
        continue;
      }

      if (!hasGpuWorkload(alloc)) continue;

      const key = allocationGroupKey(alloc, groupBy);
      if (!key) continue;

      const acc = groups.get(key) ?? emptyAccumulator(key);
      addAllocation(acc, alloc);
      groups.set(key, acc);
    }
  }

  const rows = sortGpuRows(
    [...groups.values()].map((acc) => finalizeRow(acc, elapsedMinutes)),
    sortBy,
    direction,
  );
  const idle = idleAcc ? finalizeRow(idleAcc, elapsedMinutes) : null;

  return {
    rows,
    idle,
    summary: summarizeGpuUtilization(rows, idle),
  };
}
