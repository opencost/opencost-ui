import type { Page, Route } from "@playwright/test";

export interface RecordedApiRequest {
  method: string;
  path: string;
  params: Record<string, string>;
  url: string;
  timestamp: number;
}

export interface ApiMockOptions {
  apiPrefix?: string;
  allowExternalHosts?: boolean;
  allowedOrigin?: string;
  overrides?: Partial<
    Record<
      string,
      (req: RecordedApiRequest, route: Route) => Promise<void> | void
    >
  >;
}

/**
 * Default worked allocation dashboard fixture ($41 total, $32 no-idle, $38 no-unalloc, $29 neither).
 */
export function buildDashboardAllocationFixture(includeIdle: boolean) {
  const day1: Record<string, unknown> = {
    apps: {
      name: "apps",
      window: { start: "2026-12-10T00:00:00Z", end: "2026-12-11T00:00:00Z" },
      minutes: 60,
      cpuCost: 5,
      gpuCost: 1,
      ramCost: 3,
      pvCost: 1,
      networkCost: 0,
      sharedCost: 0,
      externalCost: 0,
      totalCost: 10,
      cpuCoreUsageAverage: 2,
      cpuCoreRequestAverage: 4,
      ramByteUsageAverage: 100,
      ramByteRequestAverage: 200,
      totalEfficiency: 0.5,
    },
    batch: {
      name: "batch",
      window: { start: "2026-12-10T00:00:00Z", end: "2026-12-11T00:00:00Z" },
      minutes: 60,
      cpuCost: 1,
      gpuCost: 0,
      ramCost: 1,
      pvCost: 1,
      totalCost: 3,
      cpuCoreUsageAverage: 1,
      cpuCoreRequestAverage: 0,
      ramByteUsageAverage: 50,
      ramByteRequestAverage: 0,
      totalEfficiency: 1,
    },
    __unallocated__: {
      name: "__unallocated__",
      window: { start: "2026-12-10T00:00:00Z", end: "2026-12-11T00:00:00Z" },
      minutes: 60,
      cpuCost: 1,
      ramCost: 0,
      pvCost: 0,
      networkCost: 1,
      totalCost: 2,
    },
  };
  const day2: Record<string, unknown> = {
    apps: {
      name: "apps",
      window: { start: "2026-12-11T00:00:00Z", end: "2026-12-12T00:00:00Z" },
      minutes: 60,
      cpuCost: 6,
      gpuCost: 1,
      ramCost: 3,
      pvCost: 1,
      sharedCost: 1,
      totalCost: 12,
      cpuCoreUsageAverage: 3,
      cpuCoreRequestAverage: 6,
      ramByteUsageAverage: 150,
      ramByteRequestAverage: 300,
      totalEfficiency: 0.5,
    },
    batch: {
      name: "batch",
      window: { start: "2026-12-11T00:00:00Z", end: "2026-12-12T00:00:00Z" },
      minutes: 60,
      cpuCost: 1,
      ramCost: 1,
      pvCost: 2,
      totalCost: 4,
      cpuCoreUsageAverage: 1,
      cpuCoreRequestAverage: 0,
      ramByteUsageAverage: 50,
      ramByteRequestAverage: 0,
      totalEfficiency: 1,
    },
    __unallocated__: {
      name: "__unallocated__",
      window: { start: "2026-12-11T00:00:00Z", end: "2026-12-12T00:00:00Z" },
      minutes: 60,
      cpuCost: 0,
      ramCost: 0,
      networkCost: 1,
      totalCost: 1,
    },
  };
  if (includeIdle) {
    day1.__idle__ = {
      name: "__idle__",
      window: { start: "2026-12-10T00:00:00Z", end: "2026-12-11T00:00:00Z" },
      minutes: 60,
      cpuCost: 2,
      ramCost: 2,
      totalCost: 4,
    };
    day2.__idle__ = {
      name: "__idle__",
      window: { start: "2026-12-11T00:00:00Z", end: "2026-12-12T00:00:00Z" },
      minutes: 60,
      cpuCost: 3,
      ramCost: 2,
      totalCost: 5,
    };
  }
  return { code: 200, data: [day1, day2] };
}

/**
 * Worked report allocation fixture ($24 CPU+RAM all, $22 no-idle, $23 no-unalloc, $21 neither; $30 Total Cost).
 */
export function buildReportAllocationFixture(includeIdle: boolean) {
  const day1: Record<string, unknown> = {
    "team-a": {
      name: "team-a",
      window: { start: "2026-12-10T00:00:00Z", end: "2026-12-11T00:00:00Z" },
      cpuCost: 6,
      ramCost: 4,
      totalCost: 13,
    },
    "team-b": {
      name: "team-b",
      window: { start: "2026-12-10T00:00:00Z", end: "2026-12-11T00:00:00Z" },
      cpuCost: 2,
      ramCost: 1,
      totalCost: 4,
    },
  };
  if (includeIdle) {
    day1.__idle__ = {
      name: "__idle__",
      window: { start: "2026-12-10T00:00:00Z", end: "2026-12-11T00:00:00Z" },
      cpuCost: 1,
      ramCost: 1,
      totalCost: 2,
    };
  }
  const day2: Record<string, unknown> = {
    "team-a": {
      name: "team-a",
      window: { start: "2026-12-11T00:00:00Z", end: "2026-12-12T00:00:00Z" },
      cpuCost: 5.5,
      ramCost: 2.5,
      totalCost: 10,
    },
    "west/__unallocated__": {
      name: "west/__unallocated__",
      window: { start: "2026-12-11T00:00:00Z", end: "2026-12-12T00:00:00Z" },
      cpuCost: 0.75,
      ramCost: 0.25,
      totalCost: 1,
    },
  };
  return { code: 200, data: [day1, day2] };
}

export function buildAssetsFixture() {
  const data: Record<string, unknown> = {
    "node-1": {
      type: "Node",
      properties: { name: "10.0.1.10", provider: "AWS", cluster: "cluster-east", category: "Compute" },
      labels: {
        displayName: "prod-node-alpha",
        hostname: "ip-10-0-1-10",
        internal_addr: "10.0.1.10",
        topology_kubernetes_io_region: "us-east-1",
      },
      nodeType: "m6i.xlarge",
      cpuCores: 4,
      ramBytes: 16 * 1024 ** 3,
      cpuCost: 14,
      ramCost: 6,
      totalCost: 20,
      cpuBreakdown: { idle: 0.35, user: 0.5, system: 0.15 },
      ramBreakdown: { idle: 0.25, user: 0.75 },
      preemptible: 1,
      end: "2026-12-11T00:00:00Z",
    },
    "node-2": {
      type: "Node",
      properties: { name: "worker-beta", provider: "GCP", cluster: "cluster-west", category: "Compute" },
      labels: { failure_domain_beta_kubernetes_io_region: "us-west-2" },
      nodeType: "n2-standard-4",
      cpuCores: 4,
      ramBytes: 8.5 * 1024 ** 3,
      cpuCost: 8,
      ramCost: 4,
      totalCost: 12,
      cpuBreakdown: { idle: 1, user: 0, system: 0 },
      ramBreakdown: { idle: 0.5, user: 0.5 },
      preemptible: 0,
      end: "2026-12-11T00:00:00Z",
    },
    "disk-1": {
      type: "Disk",
      properties: { name: "pvc-orders", provider: "AWS", cluster: "cluster-east", category: "Storage" },
      totalCost: 8.5,
      bytes: 100 * 1024 ** 3,
      storageClass: "gp3",
      end: "2026-12-11T00:00:00Z",
    },
    "lb-1": {
      type: "LoadBalancer",
      properties: { name: "ingress-main", provider: "AWS", cluster: "cluster-east", category: "Network" },
      totalCost: 5.5,
      end: "2026-12-11T00:00:00Z",
    },
    "cm-zero": {
      type: "ClusterManagement",
      properties: { name: "control-plane", provider: "GCP", cluster: "cluster-west", category: "Management" },
      totalCost: 0,
      end: "2026-12-11T00:00:00Z",
    },
  };
  for (let i = 1; i <= 8; i++) {
    data[`disk-extra-${i}`] = {
      type: "Disk",
      properties: { name: `pvc-vol-${i}`, provider: "AWS", cluster: "cluster-east", category: "Storage" },
      totalCost: 1 + i * 0.5,
      end: "2026-12-11T00:00:00Z",
    };
  }
  return { code: 200, data };
}

export function buildCloudCostFixture(costMetric = "AmortizedNetCost") {
  const mult =
    costMetric === "ListCost"
      ? 1.5
      : costMetric === "InvoicedCost"
        ? 1.2
        : costMetric === "AmortizedCost"
          ? 1.1
          : 1.0;

  return {
    tableRows: [
      { name: "AWS", labelName: "AWS", cost: 100 * mult, kubernetesPercent: 0.426 },
      { name: "GCP", labelName: "GCP", cost: 50 * mult, kubernetesPercent: 0.2 },
    ],
    tableTotal: { cost: 150 * mult, kubernetesPercent: 0.35 },
    graphData: [
      {
        start: "2026-12-10T00:00:00Z",
        end: "2026-12-11T00:00:00Z",
        items: [
          { name: "AWS", value: 60 * mult },
          { name: "GCP", value: 30 * mult },
        ],
      },
      {
        start: "2026-12-11T00:00:00Z",
        end: "2026-12-12T00:00:00Z",
        items: [
          { name: "AWS", value: 40 * mult },
          { name: "GCP", value: 20 * mult },
        ],
      },
    ],
    status: [{ key: "aws", active: true }],
  };
}

export function buildInferenceFixture(basis = "allocation") {
  const factor = basis === "usage" ? 0.6 : 1.0;
  const models: Record<string, unknown> = {
    "llama-3-70b": {
      name: "llama-3-70b",
      totalCost: 100 * factor,
      totalTokens: 5_000_000,
      inputTokens: 3_000_000,
      outputTokens: 2_000_000,
      costPerMillionTokens: 20 * factor,
      inputCostPerMillionTokens: 15 * factor,
      outputCostPerMillionTokens: 27.5 * factor,
    },
    "mistral-7b": {
      name: "mistral-7b",
      totalCost: 40 * factor,
      totalTokens: 4_000_000,
      inputTokens: 2_500_000,
      outputTokens: 1_500_000,
      costPerMillionTokens: 10 * factor,
      inputCostPerMillionTokens: 8 * factor,
      outputCostPerMillionTokens: 13.333 * factor,
    },
    "idle-model": {
      name: "idle-model",
      totalCost: basis === "usage" ? 0 : 25,
      totalTokens: 0,
      inputTokens: 0,
      outputTokens: 0,
      costPerMillionTokens: 0,
    },
  };
  return {
    total: { code: 200, data: { inferenceCosts: models } },
    timeseries: {
      code: 200,
      data: {
        inferenceCostSets: [
          {
            window: { start: "2026-12-10T00:00:00Z", end: "2026-12-11T00:00:00Z" },
            inferenceCosts: models,
          },
          {
            window: { start: "2026-12-11T00:00:00Z", end: "2026-12-12T00:00:00Z" },
            inferenceCosts: models,
          },
        ],
      },
    },
  };
}

/**
 * Installs strict Playwright API and third-party route interception BEFORE navigation.
 * Unhandled API calls or unexpected external requests fail immediately.
 */
export async function installStrictApiFixtures(
  page: Page,
  options: ApiMockOptions = {},
): Promise<{ requests: RecordedApiRequest[]; unhandled: string[] }> {
  const apiPrefix = options.apiPrefix ?? "/model";
  const allowedOrigin =
    options.allowedOrigin ??
    new URL(process.env.E2E_BASE_URL || `http://127.0.0.1:${process.env.E2E_PORT || 4173}`).origin;
  const requests: RecordedApiRequest[] = [];
  const unhandled: string[] = [];

  await page.route("**/*", async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const isAllowedOrigin = url.origin === allowedOrigin;

    if (!isAllowedOrigin) {
      if (options.allowExternalHosts) {
        await route.continue();
        return;
      }
      const msg = `Unexpected third-party or cross-origin request: ${req.method()} ${url.href} (allowed: ${allowedOrigin})`;
      unhandled.push(msg);
      await route.abort("blockedbyclient");
      return;
    }

    if (!url.pathname.startsWith(`${apiPrefix}/`)) {
      await route.continue();
      return;
    }

    const endpoint = url.pathname.slice(apiPrefix.length);
    if (req.method() !== "GET") {
      const msg = `Disallowed API method: ${req.method()} ${endpoint}`;
      unhandled.push(msg);
      await route.fulfill({ status: 405, body: msg });
      return;
    }

    const params: Record<string, string> = {};
    url.searchParams.forEach((v, k) => {
      params[k] = v;
    });
    const recorded: RecordedApiRequest = {
      method: req.method(),
      path: endpoint,
      params,
      url: url.href,
      timestamp: Date.now(),
    };
    requests.push(recorded);

    const override = options.overrides?.[endpoint];
    if (override) {
      await override(recorded, route);
      return;
    }

    if (endpoint === "/allocation/compute") {
      const includeIdle = params.includeIdle !== "false";
      const payload = params.metrics
        ? buildReportAllocationFixture(includeIdle)
        : buildDashboardAllocationFixture(includeIdle);
      await route.fulfill({ status: 200, json: payload });
      return;
    }

    if (endpoint === "/allocation/autocomplete") {
      await route.fulfill({ status: 200, json: { data: ["apps", "batch", "team-a"] } });
      return;
    }

    if (endpoint === "/assets") {
      await route.fulfill({ status: 200, json: buildAssetsFixture() });
      return;
    }

    if (endpoint === "/assets/autocomplete") {
      await route.fulfill({ status: 200, json: { data: ["node", "disk", "cluster-east"] } });
      return;
    }

    if (endpoint === "/cloudCost/view/table") {
      const cloud = buildCloudCostFixture(params.costMetric);
      await route.fulfill({ status: 200, json: { code: 200, data: cloud.tableRows } });
      return;
    }

    if (endpoint === "/cloudCost/view/totals") {
      const cloud = buildCloudCostFixture(params.costMetric);
      await route.fulfill({
        status: 200,
        json: { code: 200, data: { combined: cloud.tableTotal } },
      });
      return;
    }

    if (endpoint === "/cloudCost/view/graph") {
      const cloud = buildCloudCostFixture(params.costMetric);
      await route.fulfill({ status: 200, json: { code: 200, data: cloud.graphData } });
      return;
    }

    if (endpoint === "/cloudCost/status") {
      const cloud = buildCloudCostFixture(params.costMetric);
      await route.fulfill({ status: 200, json: { code: 200, data: cloud.status } });
      return;
    }

    if (endpoint === "/cloudCost/autocomplete") {
      await route.fulfill({ status: 200, json: { data: ["AWS", "GCP", "EC2"] } });
      return;
    }

    if (endpoint === "/cloudCost") {
      await route.fulfill({
        status: 200,
        json: {
          code: 200,
          data: {
            sets: [
              {
                window: { start: "2026-12-10T00:00:00Z", end: "2026-12-11T00:00:00Z" },
                cloudCosts: {
                  "aws/ec2/i-001": {
                    properties: { providerID: "i-001", labels: { name: "web-prod-1" } },
                    amortizedNetCost: { cost: 42, kubernetesPercent: 0.5 },
                    listCost: { cost: 60, kubernetesPercent: 0.5 },
                    invoicedCost: { cost: 50, kubernetesPercent: 0.5 },
                    netCost: { cost: 40, kubernetesPercent: 0.5 },
                  },
                },
              },
            ],
          },
        },
      });
      return;
    }

    if (endpoint === "/customCost/total") {
      await route.fulfill({
        status: 200,
        json: {
          code: 200,
          data: {
            totalCost: 90,
            customCosts: [
              { domain: "datadog", account_name: "acct-1", resource_name: "apm", cost_type: params.costType || "blended", cost: 60 },
              { domain: "snowflake", account_name: "acct-2", resource_name: "warehouse", cost_type: params.costType || "blended", cost: 30 },
            ],
          },
        },
      });
      return;
    }

    if (endpoint === "/customCost/timeseries") {
      await route.fulfill({
        status: 200,
        json: {
          code: 200,
          data: {
            timeseries: [
              {
                window: { start: "2026-12-10T00:00:00Z", end: "2026-12-11T00:00:00Z" },
                customCosts: [
                  { domain: "datadog", cost: 35 },
                  { domain: "snowflake", cost: 15 },
                ],
              },
              {
                window: { start: "2026-12-11T00:00:00Z", end: "2026-12-12T00:00:00Z" },
                customCosts: [
                  { domain: "datadog", cost: 25 },
                  { domain: "snowflake", cost: 15 },
                ],
              },
            ],
          },
        },
      });
      return;
    }

    if (endpoint === "/inferenceCost/total") {
      const inf = buildInferenceFixture(params.costBasis || "allocation");
      await route.fulfill({ status: 200, json: inf.total });
      return;
    }

    if (endpoint === "/inferenceCost/timeseries") {
      const inf = buildInferenceFixture(params.costBasis || "allocation");
      await route.fulfill({ status: 200, json: inf.timeseries });
      return;
    }

    const msg = `Unhandled API endpoint: ${req.method()} ${endpoint} params=${JSON.stringify(params)}`;
    unhandled.push(msg);
    await route.fulfill({ status: 500, body: msg });
  });

  return { requests, unhandled };
}
