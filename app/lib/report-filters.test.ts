import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  ALLOCATION_GROUPING_OPTIONS,
  CLOUD_COST_GROUPING_OPTIONS,
  createDefaultReportQuery,
  type Report,
  type ReportFilterRule,
  type ReportLayer,
} from "~/types/report";

const get = vi.hoisted(() => vi.fn());
vi.mock("~/services/api-client", () => ({ default: { get } }));

beforeEach(() => {
  // The services keep a cache across calls, so each test loads fresh copies.
  vi.resetModules();
  get.mockReset();
  get.mockResolvedValue({ data: { data: [] } });
});

function paramsFor(endpoint: string) {
  const call = get.mock.calls.find(([url]) => url === endpoint);
  expect(call).toBeDefined();
  return call![1].params;
}

async function reportFilter(
  layer: "allocation" | "cloudCost",
  filters: ReportFilterRule[],
  overrides: { aggregateBy?: string } = {},
): Promise<string | undefined> {
  const { runReport } = await import("~/services/report-query");
  const query = { ...createDefaultReportQuery(layer), ...overrides, filters };
  await runReport({ query } as Report);

  if (layer === "allocation") return paramsFor("/allocation/compute").filter;
  return paramsFor(
    overrides.aggregateBy === "item" ? "/cloudCost" : "/cloudCost/view/table",
  ).filter;
}

async function suggest(
  layer: ReportLayer,
  field: string,
  filters: ReportFilterRule[] = [],
  excludeFilterIndex?: number,
) {
  const { fetchReportFilterAutocomplete } =
    await import("~/services/report-filter-autocomplete");
  await fetchReportFilterAutocomplete({
    layer,
    window: "7d",
    field,
    filters,
    excludeFilterIndex,
  });
}

const ALLOCATION_CASES: [string, string][] = [
  ["cluster", 'cluster:"x"'],
  ["node", 'node:"x"'],
  ["namespace", 'namespace:"x"'],
  ["controllerKind", 'controllerKind:"x"'],
  ["controller", 'controllerName:"x"'],
  ["deployment", 'controllerKind:"deployment"+controllerName:"x"'],
  ["statefulset", 'controllerKind:"statefulset"+controllerName:"x"'],
  ["daemonset", 'controllerKind:"daemonset"+controllerName:"x"'],
  ["job", 'controllerKind:"job"+controllerName:"x"'],
  ["service", 'services:"x"'],
  ["pod", 'pod:"x"'],
  ["container", 'container:"x"'],
  ["label:app.kubernetes.io/name", 'label[app.kubernetes.io/name]:"x"'],
];

const CLOUD_COST_CASES: [string, string][] = [
  ["accountID", 'accountID:"x"'],
  ["invoiceEntityID", 'invoiceEntityID:"x"'],
  ["provider", 'provider:"x"'],
  ["service", 'service:"x"'],
  ["category", 'category:"x"'],
  ["item", 'providerID:"x"'],
];

describe("report filters", () => {
  it("covers every filter the picker offers", () => {
    expect(ALLOCATION_CASES.map(([property]) => property)).toEqual(
      ALLOCATION_GROUPING_OPTIONS.map((option) => option.value),
    );
    expect(CLOUD_COST_CASES.map(([property]) => property)).toEqual(
      CLOUD_COST_GROUPING_OPTIONS.map((option) => option.value),
    );
  });

  it.each(ALLOCATION_CASES)(
    "allocation %s sends %s",
    async (property, expected) => {
      await expect(
        reportFilter("allocation", [{ property, value: "x" }]),
      ).resolves.toBe(expected);
    },
  );

  it.each(CLOUD_COST_CASES)(
    "cloud cost %s sends %s",
    async (property, expected) => {
      await expect(
        reportFilter("cloudCost", [{ property, value: "x" }]),
      ).resolves.toBe(expected);
    },
  );

  it.each(["label:team", "label:helm.sh/chart", "label:pod-template-hash"])(
    "keeps the key of %s as typed",
    async (property) => {
      await expect(
        reportFilter("allocation", [{ property, value: "x" }]),
      ).resolves.toBe(`label[${property.slice("label:".length)}]:"x"`);
    },
  );

  it("requires every rule of a mix to match", async () => {
    await expect(
      reportFilter("allocation", [
        { property: "namespace", value: "prod" },
        { property: "deployment", value: "api" },
        { property: "service", value: "api-svc" },
        { property: "label:app.kubernetes.io/name", value: "shop" },
      ]),
    ).resolves.toBe(
      'namespace:"prod"+controllerKind:"deployment"+controllerName:"api"' +
        '+services:"api-svc"+label[app.kubernetes.io/name]:"shop"',
    );
  });

  it("keeps several rules on one filter joined with AND", async () => {
    await expect(
      reportFilter("allocation", [
        { property: "deployment", value: "api" },
        { property: "deployment", value: "web" },
      ]),
    ).resolves.toBe(
      'controllerKind:"deployment"+controllerName:"api"+controllerName:"web"',
    );
  });

  it("sends a comma inside a value as part of that one value", async () => {
    await expect(
      reportFilter("allocation", [{ property: "controller", value: "a,b" }]),
    ).resolves.toBe('controllerName:"a,b"');
  });

  it("translates the raw item breakdown request too", async () => {
    get.mockResolvedValue({ data: { data: { sets: [] } } });

    await expect(
      reportFilter("cloudCost", [{ property: "item", value: "i-1" }], {
        aggregateBy: "item",
      }),
    ).resolves.toBe('providerID:"i-1"');
  });

  it("adds no controller kind for a rule without a value", async () => {
    await expect(
      reportFilter("allocation", [
        { property: "deployment", value: "  " },
        { property: "namespace", value: "prod" },
      ]),
    ).resolves.toBe('namespace:"prod"');
  });

  it("passes an unknown filter through rather than dropping it", async () => {
    await expect(
      reportFilter("allocation", [{ property: "nope", value: "x" }]),
    ).resolves.toBe('nope:"x"');
  });
});

describe("report filter suggestions", () => {
  it.each(["deployment", "statefulset", "daemonset", "job"])(
    "lists controller names of kind %s",
    async (kind) => {
      await suggest("allocation", kind);

      expect(paramsFor("/allocation/autocomplete")).toMatchObject({
        field: "controllerName",
        filter: `controllerKind:"${kind}"`,
      });
    },
  );

  it("lists controller names of every kind for Controller", async () => {
    await suggest("allocation", "controller");

    const params = paramsFor("/allocation/autocomplete");
    expect(params.field).toBe("controllerName");
    expect(params).not.toHaveProperty("filter");
  });

  it("scopes by the other rules as the report would send them", async () => {
    await suggest(
      "allocation",
      "job",
      [
        { property: "service", value: "api-svc" },
        { property: "job", value: "ba" },
        { property: "label:app.kubernetes.io/name", value: "shop" },
      ],
      1,
    );

    expect(paramsFor("/allocation/autocomplete").filter).toBe(
      'services:"api-svc"+label[app.kubernetes.io/name]:"shop"+controllerKind:"job"',
    );
  });

  // Unlike filters, the backend does not sanitize the key of a suggestion field.
  it("asks for label values under the key as the backend stores it", async () => {
    await suggest("allocation", "label:app.kubernetes.io/name");

    expect(paramsFor("/allocation/autocomplete").field).toBe(
      "label:app_kubernetes_io_name",
    );
  });

  it("offers a suggestion list only where the backend has one", async () => {
    const { supportsReportFilterAutocomplete: supports } =
      await import("~/services/report-filter-autocomplete");

    expect(supports("cloudCost", "item")).toBe(true);
    expect(supports("allocation", "job")).toBe(true);
    expect(supports("allocation", "service")).toBe(false);
    expect(supports("externalCost", "domain")).toBe(false);
  });

  it("lists provider IDs for the cloud cost Item filter", async () => {
    await suggest("cloudCost", "item", [{ property: "service", value: "s3" }]);

    expect(paramsFor("/cloudCost/autocomplete")).toMatchObject({
      field: "providerID",
      filter: 'service:"s3"',
    });
  });

  it("translates an Item rule that scopes another cloud cost field", async () => {
    await suggest("cloudCost", "service", [{ property: "item", value: "i-1" }]);

    expect(paramsFor("/cloudCost/autocomplete")).toMatchObject({
      field: "service",
      filter: 'providerID:"i-1"',
    });
  });

  it("leaves Infra Assets filters unchanged", async () => {
    await suggest("infraAssets", "cluster", [
      { property: "service", value: "x" },
    ]);

    expect(paramsFor("/assets/autocomplete").filter).toBe('service:"x"');
  });

  it.each(["service", "nope"])(
    "asks for nothing for allocation %s",
    async (field) => {
      await suggest("allocation", field);

      expect(get).not.toHaveBeenCalled();
    },
  );
});
