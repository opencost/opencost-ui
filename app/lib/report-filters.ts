import { parseFilters } from "~/lib/legacy-util";
import type { ReportFilterRule, ReportLayer } from "~/types/report";

/** Filters the picker lists by controller kind; their value is a controller name. */
const CONTROLLER_KINDS = new Set([
  "deployment",
  "statefulset",
  "daemonset",
  "job",
]);

const BACKEND_NAMES: Partial<Record<ReportLayer, Record<string, string>>> = {
  allocation: { controller: "controllerName", service: "services" },
  cloudCost: { item: "providerID" },
};

/** The backend's name for a picker filter, and the controller kind it implies. */
export function toBackendField(
  layer: ReportLayer,
  property: string,
): { name: string; controllerKind?: string } {
  if (layer === "allocation") {
    if (CONTROLLER_KINDS.has(property)) {
      return { name: "controllerName", controllerKind: property };
    }
    if (property.startsWith("label:")) {
      return { name: `label[${property.slice("label:".length)}]` };
    }
  }
  return { name: BACKEND_NAMES[layer]?.[property] ?? property };
}

/** Builds the backend `filter` parameter. Every rule has to match. */
export function buildReportFilter(
  layer: ReportLayer,
  filters: ReportFilterRule[],
): string {
  return parseFilters(
    filters.flatMap(({ property, value }) => {
      // Skipped here so that an unfinished rule does not filter by kind alone.
      if (!value.trim()) return [];
      const { name, controllerKind } = toBackendField(layer, property);
      const rule = { property: name, value };
      return controllerKind
        ? [{ property: "controllerKind", value: controllerKind }, rule]
        : [rule];
    }),
  );
}
