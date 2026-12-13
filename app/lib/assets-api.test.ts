import { afterEach, describe, expect, it, vi } from "vitest";
import { fetchAssets, parseAssetsResponse } from "./assets-api";

// Intent: AS-03, AS-06, AS-14 Infrastructure Assets response parsing,
// metadata precedence, utilization clamping, zero-vs-missing semantics, and fetch error handling.
describe("assets-api", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("parses realistic asset records with name, IP, region, utilization, and carbon rules", () => {
    const parsed = parseAssetsResponse({
      data: {
        "node-1": {
          type: "Node",
          properties: {
            name: "10.0.1.12",
            provider: "AWS",
            cluster: "cluster-east",
            category: "Compute",
          },
          labels: {
            displayName: "  prod-node-a  ",
            hostname: "ip-10-0-1-12",
            internal_addr: "10.0.1.99",
            topology_kubernetes_io_region: "us-east-1",
          },
          nodeType: "m6i.xlarge",
          cpuCores: 4,
          ramBytes: 17179869184,
          cpuCoreHours: 96,
          cpuCost: 12.5,
          ramCost: 7.5,
          totalCost: 20,
          cpuBreakdown: { idle: 0.35, user: 0.5, system: 0.15 },
          ramBreakdown: { idle: 0.25, user: 0.75 },
          preemptible: 1,
          end: "2026-12-11T00:00:00Z",
        },
        "node-2": {
          type: "Node",
          properties: { name: "10.0.2.20" },
          labels: {
            hostname: "worker-b",
            failure_domain_beta_kubernetes_io_region: "us-west-2",
          },
          totalCost: 0,
          // idle >= 1 with zero used must report null (missing), not 0%
          cpuBreakdown: { idle: 1, user: 0, system: 0, other: 0 },
          // idle = 1 with positive used clamps to 0%
          ramBreakdown: { idle: 1, user: 0.1 },
          preemptible: 0,
          end: "2026-12-11T00:00:00Z",
        },
        "disk-1": {
          type: "Disk",
          properties: { name: "pvc-orders-db", provider: "GCP", cluster: "cluster-west", category: "Storage" },
          ip: "10.0.3.30",
          totalCost: 8.4,
          bytes: 107374182400,
          storageClass: "gp3",
          end: "2026-12-11T00:00:00Z",
        },
        "ip-only-node": {
          type: "Node",
          properties: { name: "10.0.4.40" },
          totalCost: 5,
          end: "2026-12-11T00:00:00Z",
        },
        "fallback-type": {
          type: "ClusterManagement",
          properties: {},
          labels: {},
          totalCost: 3,
          end: "2026-12-11T00:00:00Z",
        },
        "ignored-missing-cost": {
          type: "Disk",
          properties: { name: "bad-1" },
          end: "2026-12-11T00:00:00Z",
        },
        "ignored-missing-type": {
          totalCost: 10,
          end: "2026-12-11T00:00:00Z",
        },
      },
    });

    expect(parsed).toHaveLength(5);

    const [node1, node2, disk1, ipOnly, fallbackType] = parsed;
    expect(node1).toMatchObject({
      id: "node-1",
      name: "prod-node-a",
      ip: "10.0.1.99",
      region: "us-east-1",
      nodeType: "m6i.xlarge",
      cpuUtilization: 65,
      ramUtilization: 75,
      carbonEmissions: 10,
      preemptible: true,
      lastModified: "2026-12-11",
    });

    expect(node2).toMatchObject({
      id: "node-2",
      name: "worker-b",
      ip: "10.0.2.20",
      region: "us-west-2",
      provider: "Unknown",
      cluster: "Unknown",
      category: "Unknown",
      cpuUtilization: null,
      ramUtilization: 0,
      totalCost: 0,
      carbonEmissions: 0,
      preemptible: false,
    });

    expect(disk1).toMatchObject({
      id: "disk-1",
      name: "pvc-orders-db",
      ip: "10.0.3.30",
      region: "unknown",
      cpuUtilization: null,
      ramUtilization: null,
      storageClass: "gp3",
      bytes: 107374182400,
    });

    expect(ipOnly.name).toBe("10.0.4.40");
    expect(ipOnly.ip).toBe("10.0.4.40");
    expect(fallbackType.name).toBe("ClusterManagement");
    expect(fallbackType.region).toBe("unknown");
  });

  it("fetches and parses assets on HTTP 200 and returns [] on HTTP or network errors", async () => {
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          data: {
            n1: { type: "Node", totalCost: 12, end: "2026-12-11T00:00:00Z" },
          },
        }),
      } as Response)
      .mockResolvedValueOnce({
        ok: false,
        statusText: "Bad Gateway",
      } as Response)
      .mockRejectedValueOnce(new Error("ECONNREFUSED"));

    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    const okResult = await fetchAssets("/model/assets?window=7d");
    expect(okResult).toHaveLength(1);
    expect(okResult[0].totalCost).toBe(12);
    expect(fetchSpy).toHaveBeenCalledWith("/model/assets?window=7d", {
      headers: { Accept: "application/json" },
    });

    expect(await fetchAssets("/model/assets?window=7d")).toEqual([]);
    expect(await fetchAssets("/model/assets?window=7d")).toEqual([]);
    expect(errSpy).toHaveBeenCalledTimes(2);
  });
});
