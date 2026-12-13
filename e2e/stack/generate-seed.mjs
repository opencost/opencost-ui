import fs from "node:fs";
import path from "node:path";

/**
 * Generates an OpenMetrics file covering the previous completed UTC day (yesterday 00:00Z..23:55Z)
 * with deterministic Kubernetes node, pod, container, and PVC metrics so `promtool tsdb
 * create-blocks-from openmetrics` seeds a disposable Prometheus instance for OpenCost stack tests.
 */
const outDir = process.argv[2] || path.resolve(process.cwd(), "e2e/stack/.seed");
fs.mkdirSync(outDir, { recursive: true });

const now = new Date();
const yesterdayStartUtc = Date.UTC(
  now.getUTCFullYear(),
  now.getUTCMonth(),
  now.getUTCDate() - 1,
  0,
  0,
  0,
);
const startSec = Math.floor(yesterdayStartUtc / 1000);
const stepSec = 300; // 5-minute intervals over 24h (288 samples)
const samples = 288;

const lines = [
  "# TYPE node_total_hourly_cost gauge",
  "# TYPE node_cpu_hourly_cost gauge",
  "# TYPE node_ram_hourly_cost gauge",
  "# TYPE kube_node_status_capacity gauge",
  "# TYPE kube_node_labels gauge",
  "# TYPE kube_pod_container_resource_requests gauge",
  "# TYPE container_cpu_usage_seconds_total counter",
  "# TYPE container_memory_working_set_bytes gauge",
  "# TYPE kube_pod_status_phase gauge",
  "# TYPE kube_pod_container_status_running gauge",
  "# TYPE kube_pod_info gauge",
  "# TYPE kube_pod_owner gauge",
  "# TYPE kube_pod_labels gauge",
  "# TYPE container_cpu_allocation gauge",
  "# TYPE container_memory_allocation_bytes gauge",
  "# TYPE container_gpu_allocation gauge",
  "# TYPE pod_pvc_allocation gauge",
  "# TYPE pv_hourly_cost gauge",
  "# TYPE node_gpu_hourly_cost gauge",
  "# TYPE node_gpu_count gauge",
  "# TYPE vllm:prompt_tokens_total counter",
  "# TYPE vllm:generation_tokens_total counter",
];

for (let i = 0; i < samples; i++) {
  const ts = startSec + i * stepSec;
  lines.push(
    `node_total_hourly_cost{node="node-1",instance="node-1",provider_id="aws:///us-east-1a/i-seed01"} 0.50 ${ts}`,
    `node_cpu_hourly_cost{node="node-1",instance="node-1"} 0.08 ${ts}`,
    `node_ram_hourly_cost{node="node-1",instance="node-1"} 0.02 ${ts}`,
    `node_gpu_hourly_cost{node="node-1",instance="node-1"} 1.20 ${ts}`,
    `node_gpu_count{node="node-1",instance="node-1"} 1 ${ts}`,
    `kube_node_status_capacity{node="node-1",resource="cpu",unit="core"} 4 ${ts}`,
    `kube_node_status_capacity{node="node-1",resource="memory",unit="byte"} 17179869184 ${ts}`,
    `kube_node_status_capacity{node="node-1",resource="nvidia_com_gpu",unit="integer"} 1 ${ts}`,
    `kube_node_labels{node="node-1",label_topology_kubernetes_io_region="us-east-1"} 1 ${ts}`,
    `kube_pod_container_resource_requests{namespace="payments",pod="checkout-0",container="api",node="node-1",resource="cpu",unit="core"} 1 ${ts}`,
    `kube_pod_container_resource_requests{namespace="payments",pod="checkout-0",container="api",node="node-1",resource="memory",unit="byte"} 2147483648 ${ts}`,
    `container_cpu_usage_seconds_total{namespace="payments",pod="checkout-0",container="api",node="node-1"} ${i * 150} ${ts}`,
    `container_memory_working_set_bytes{namespace="payments",pod="checkout-0",container="api",node="node-1"} 1073741824 ${ts}`,
    `kube_pod_status_phase{namespace="payments",pod="checkout-0",phase="Running"} 1 ${ts}`,
    `kube_pod_container_status_running{namespace="payments",pod="checkout-0",container="api",uid="pod-checkout-0"} 1 ${ts}`,
    `kube_pod_info{namespace="payments",pod="checkout-0",node="node-1",uid="pod-checkout-0"} 1 ${ts}`,
    `container_cpu_allocation{namespace="payments",pod="checkout-0",container="api",node="node-1"} 1 ${ts}`,
    `container_memory_allocation_bytes{namespace="payments",pod="checkout-0",container="api",node="node-1"} 2147483648 ${ts}`,
    `kube_pod_owner{namespace="payments",pod="checkout-0",owner_kind="Deployment",owner_name="checkout"} 1 ${ts}`,
    `kube_pod_container_resource_requests{namespace="analytics",pod="worker-0",container="batch",node="node-1",resource="cpu",unit="core"} 0.5 ${ts}`,
    `kube_pod_container_resource_requests{namespace="analytics",pod="worker-0",container="batch",node="node-1",resource="memory",unit="byte"} 1073741824 ${ts}`,
    `container_cpu_usage_seconds_total{namespace="analytics",pod="worker-0",container="batch",node="node-1"} ${i * 75} ${ts}`,
    `container_memory_working_set_bytes{namespace="analytics",pod="worker-0",container="batch",node="node-1"} 536870912 ${ts}`,
    `kube_pod_status_phase{namespace="analytics",pod="worker-0",phase="Running"} 1 ${ts}`,
    `kube_pod_container_status_running{namespace="analytics",pod="worker-0",container="batch",uid="pod-worker-0"} 1 ${ts}`,
    `kube_pod_info{namespace="analytics",pod="worker-0",node="node-1",uid="pod-worker-0"} 1 ${ts}`,
    `container_cpu_allocation{namespace="analytics",pod="worker-0",container="batch",node="node-1"} 0.5 ${ts}`,
    `container_memory_allocation_bytes{namespace="analytics",pod="worker-0",container="batch",node="node-1"} 1073741824 ${ts}`,
    `kube_pod_owner{namespace="analytics",pod="worker-0",owner_kind="Deployment",owner_name="worker"} 1 ${ts}`,
    `kube_pod_container_resource_requests{namespace="ai-serving",pod="vllm-0",container="vllm",node="node-1",resource="nvidia_com_gpu",unit="integer"} 1 ${ts}`,
    `kube_pod_container_resource_requests{namespace="ai-serving",pod="vllm-0",container="vllm",node="node-1",resource="cpu",unit="core"} 1 ${ts}`,
    `kube_pod_container_resource_requests{namespace="ai-serving",pod="vllm-0",container="vllm",node="node-1",resource="memory",unit="byte"} 4294967296 ${ts}`,
    `container_cpu_usage_seconds_total{namespace="ai-serving",pod="vllm-0",container="vllm",node="node-1"} ${i * 150} ${ts}`,
    `container_memory_working_set_bytes{namespace="ai-serving",pod="vllm-0",container="vllm",node="node-1"} 2147483648 ${ts}`,
    `kube_pod_labels{namespace="ai-serving",pod="vllm-0",label_llm_d_ai_model="seed-llama",label_model="seed-llama",label_model_name="seed-llama",label_app="vllm"} 1 ${ts}`,
    `kube_pod_status_phase{namespace="ai-serving",pod="vllm-0",phase="Running"} 1 ${ts}`,
    `kube_pod_container_status_running{namespace="ai-serving",pod="vllm-0",container="vllm",uid="pod-vllm-0"} 1 ${ts}`,
    `kube_pod_info{namespace="ai-serving",pod="vllm-0",node="node-1",uid="pod-vllm-0"} 1 ${ts}`,
    `container_cpu_allocation{namespace="ai-serving",pod="vllm-0",container="vllm",node="node-1"} 1 ${ts}`,
    `container_memory_allocation_bytes{namespace="ai-serving",pod="vllm-0",container="vllm",node="node-1"} 4294967296 ${ts}`,
    `container_gpu_allocation{namespace="ai-serving",pod="vllm-0",container="vllm",node="node-1"} 1 ${ts}`,
    `kube_pod_owner{namespace="ai-serving",pod="vllm-0",owner_kind="Deployment",owner_name="vllm"} 1 ${ts}`,
    `vllm:prompt_tokens_total{namespace="ai-serving",pod="vllm-0",model_name="seed-llama"} ${i * 1000} ${ts}`,
    `vllm:generation_tokens_total{namespace="ai-serving",pod="vllm-0",model_name="seed-llama"} ${i * 500} ${ts}`,
    `pod_pvc_allocation{namespace="payments",pod="checkout-0",persistentvolume="pv-seed-1",persistentvolumeclaim="pvc-seed-1"} 10737418240 ${ts}`,
    `pv_hourly_cost{volumename="pv-seed-1"} 0.01 ${ts}`,
  );
}

lines.push("# EOF");
const metricsPath = path.join(outDir, "seed.openmetrics");
fs.writeFileSync(metricsPath, lines.join("\n") + "\n", "utf8");

const promConfigPath = path.join(outDir, "prometheus.yml");
fs.writeFileSync(
  promConfigPath,
  `global:\n  scrape_interval: 1s\nscrape_configs:\n  - job_name: opencost\n    static_configs:\n      - targets: ["127.0.0.1:9090"]\n`,
  "utf8",
);

// Minimal kubeconfig pointing to disposable e2e/stack/kube-mock.mjs so OpenCost
// initializes Kubernetes-backed Allocation/Assets/Inference without a live cluster.
const kubeconfigPath = path.join(outDir, "kubeconfig");
fs.writeFileSync(
  kubeconfigPath,
  [
    "apiVersion: v1",
    "kind: Config",
    "clusters:",
    "- name: seed",
    "  cluster:",
    "    server: http://e2e-kube-mock:8001",
    "contexts:",
    "- name: seed",
    "  context:",
    "    cluster: seed",
    "    user: seed",
    "current-context: seed",
    "users:",
    "- name: seed",
    "  user:",
    "    token: seed-token",
    "",
  ].join("\n"),
  "utf8",
);

// Disposable AWS Athena Cloud Cost integration config (routed via AWS_ENDPOINT_URL_ATHENA
// to local e2e/stack/athena-mock.mjs with zero real cloud credentials).
const cloudIntegrationPath = path.join(outDir, "cloud-integration.json");
fs.writeFileSync(
  cloudIntegrationPath,
  JSON.stringify(
    {
      aws: {
        athena: [
          {
            bucket: "s3://seed-athena-results",
            region: "us-east-1",
            database: "seed_cur_db",
            table: "seed_cur_table",
            workgroup: "primary",
            account: "111122223333",
            authorizer: {
              authorizerType: "AWSAccessKey",
              id: "SEED_DISPOSABLE_KEY_ID",
              secret: "SEED_DISPOSABLE_SECRET_KEY",
            },
          },
        ],
      },
    },
    null,
    2,
  ) + "\n",
  "utf8",
);

// Disposable Custom Cost plugin config directory (pairs with plugins/bin/seed.ocplugin.linux.amd64)
const pluginConfigDir = path.join(outDir, "plugins", "config");
const pluginBinDir = path.join(outDir, "plugins", "bin");
fs.mkdirSync(pluginConfigDir, { recursive: true });
fs.mkdirSync(pluginBinDir, { recursive: true });
fs.writeFileSync(
  path.join(pluginConfigDir, "seed_config.json"),
  JSON.stringify({ domain: "seed-external" }, null, 2) + "\n",
  "utf8",
);

console.log(
  `Generated seeded OpenMetrics, cloud-integration.json, and plugin config at ${outDir} (${samples} steps)`,
);
