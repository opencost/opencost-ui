import client from "~/services/api-client";
import { buildReportFilter, toBackendField } from "~/lib/report-filters";
import type { ReportFilterRule, ReportLayer } from "~/types/report";

const ENDPOINTS: Partial<Record<ReportLayer, string>> = {
  allocation: "/allocation/autocomplete",
  cloudCost: "/cloudCost/autocomplete",
  infraAssets: "/assets/autocomplete",
};

const ALIASES: Partial<Record<ReportLayer, Record<string, string>>> = {
  infraAssets: {
    assetType: "type",
  },
};

const ALLOWED: Partial<Record<ReportLayer, Set<string>>> = {
  allocation: new Set([
    "cluster",
    "namespace",
    "node",
    "controllerKind",
    "controllerName",
    "pod",
    "container",
  ]),
  cloudCost: new Set([
    "accountID",
    "invoiceEntityID",
    "provider",
    "service",
    "category",
    "providerID",
  ]),
  infraAssets: new Set([
    "type",
    "account",
    "cluster",
    "category",
    "provider",
    "providerID",
  ]),
};

function resolveField(
  layer: ReportLayer,
  property: string,
): { apiField: string; controllerKind?: string } | null {
  if (!(layer in ENDPOINTS)) return null;

  if (layer === "allocation" && property.startsWith("label:")) {
    // Label keys are stored Prometheus-sanitized. The backend sanitizes the
    // keys in a filter, but not the one in an autocomplete field.
    const key = property.slice("label:".length);
    return { apiField: `label:${key.replace(/[^a-zA-Z0-9_]/g, "_")}` };
  }
  if (property.startsWith("label:") || property.startsWith("namespacelabel:")) {
    return { apiField: property };
  }

  const { name, controllerKind } = toBackendField(layer, property);
  const apiField = ALIASES[layer]?.[name] ?? name;
  return ALLOWED[layer]?.has(apiField) ? { apiField, controllerKind } : null;
}

export function supportsReportFilterAutocomplete(
  layer: ReportLayer,
  property: string,
): boolean {
  return resolveField(layer, property) !== null;
}

function parseSuggestionList(body: unknown): string[] {
  const payload =
    body && typeof body === "object" && "data" in body
      ? (body as { data: unknown }).data
      : body;
  const list = Array.isArray(payload)
    ? payload
    : payload && typeof payload === "object" && "data" in payload
      ? (payload as { data: unknown }).data
      : [];
  return Array.isArray(list) ? list.filter((x): x is string => typeof x === "string") : [];
}

export async function fetchReportFilterAutocomplete(options: {
  layer: ReportLayer;
  window: string;
  field: string;
  search?: string;
  filters?: ReportFilterRule[];
  excludeFilterIndex?: number;
}): Promise<string[]> {
  const endpoint = ENDPOINTS[options.layer];
  const resolved = resolveField(options.layer, options.field);
  if (!endpoint || !resolved) return [];
  const { apiField, controllerKind } = resolved;

  const scopedFilters = (options.filters ?? []).filter(
    (rule, index) =>
      index !== options.excludeFilterIndex && rule.value.trim().length > 0,
  );

  const params: Record<string, string | number> = {
    window: options.window,
    field: apiField,
    limit: 25,
  };
  const search = options.search?.trim();
  if (search) params.search = search;

  // Only suggest names that the report would find under this kind.
  if (controllerKind) {
    scopedFilters.push({ property: "controllerKind", value: controllerKind });
  }
  const filter = buildReportFilter(options.layer, scopedFilters);
  if (filter) params.filter = filter;

  const { data } = await client.get(endpoint, { params });
  return parseSuggestionList(data);
}
