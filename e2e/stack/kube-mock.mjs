import http from "node:http";

const PORT = Number(process.env.KUBE_MOCK_PORT || 8001);

const server = http.createServer((req, res) => {
  if (req.url?.includes("watch=true")) {
    res.writeHead(200, { "Content-Type": "application/json" });
    res.write(
      JSON.stringify({
        type: "BOOKMARK",
        object: {
          apiVersion: "v1",
          kind: "ConfigMap",
          metadata: {
            resourceVersion: "1",
            annotations: { "k8s.io/initial-events-end": "true" },
          },
        },
      }) + "\n",
    );
    return;
  }

  res.setHeader("Content-Type", "application/json");
  if (req.url === "/healthz") {
    res.end(JSON.stringify({ ok: true }));
    return;
  }
  if (req.url === "/api/v1/namespaces/kube-system") {
    res.end(
      JSON.stringify({
        apiVersion: "v1",
        kind: "Namespace",
        metadata: { name: "kube-system", uid: "seed-cluster-uid" },
      }),
    );
    return;
  }

  res.end(
    JSON.stringify({
      apiVersion: "v1",
      kind: "List",
      metadata: { resourceVersion: "1" },
      items: [],
    }),
  );
});

server.listen(PORT, "0.0.0.0", () => {
  console.log(`Disposable Kubernetes metadata mock listening on 0.0.0.0:${PORT}`);
});
