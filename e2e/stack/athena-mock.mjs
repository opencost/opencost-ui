import http from "node:http";

/**
 * Disposable credential-free AWS Athena JSON-RPC mock server for OpenCost stack E2E tests (R08).
 *
 * OpenCost's pkg/cloud/aws/athenaquerier.go uses AWS SDK for Go v2 (`aws-sdk-go-v2/service/athena`),
 * which honors `AWS_ENDPOINT_URL_ATHENA=http://e2e-athena-mock:8080` with zero real AWS credentials.
 * It issues three JSON-RPC POST operations via X-Amz-Target:
 *   1. AmazonAthena.StartQueryExecution
 *   2. AmazonAthena.GetQueryExecution
 *   3. AmazonAthena.GetQueryResults
 *
 * For `information_schema.columns`, returns base CUR 1.0 column names.
 * For the CUR cost query, returns 2 deterministic rows for the previous completed UTC day (yesterday)
 * matching OpenCost's 13-column SELECT order in pkg/cloud/aws/athenaintegration.go:
 *   AmazonEC2 (AmortizedNetCost $12.50, ListCost $15.00, NetCost $12.00, AmortizedCost $13.50)
 *   AmazonS3  (AmortizedNetCost $7.50,  ListCost $8.00,  NetCost $7.00,  AmortizedCost $7.80)
 *   Total AmortizedNetCost = $20.00
 */
const PORT = Number(process.env.PORT || 8080);
const queryTypes = new Map();
let seq = 0;

function yesterdayAthenaDate() {
  const now = new Date();
  const y = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - 1));
  const yyyy = y.getUTCFullYear();
  const mm = String(y.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(y.getUTCDate()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd} 00:00:00.000`;
}

function row(cells) {
  return { Data: cells.map((v) => ({ VarCharValue: String(v) })) };
}

const CUR_COLUMNS = [
  "line_item_usage_start_date",
  "line_item_resource_id",
  "bill_payer_account_id",
  "line_item_usage_account_id",
  "line_item_product_code",
  "line_item_usage_type",
  "product_region_code",
  "line_item_availability_zone",
  "line_item_line_item_type",
  "line_item_unblended_cost",
  "line_item_net_unblended_cost",
  "reservation_effective_cost",
  "reservation_net_effective_cost",
  "savings_plan_savings_plan_effective_cost",
  "savings_plan_net_savings_plan_effective_cost",
  "bill_billing_entity",
];

const server = http.createServer((req, res) => {
  if (req.method === "GET" && req.url === "/healthz") {
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ status: "ok" }));
    return;
  }

  let body = "";
  req.on("data", (chunk) => {
    body += chunk;
  });
  req.on("end", () => {
    const target = String(req.headers["x-amz-target"] || "");
    let payload = {};
    try {
      payload = body ? JSON.parse(body) : {};
    } catch {
      payload = {};
    }

    res.writeHead(200, { "Content-Type": "application/x-amz-json-1.1" });

    if (target.endsWith("StartQueryExecution")) {
      const id = `seed-q-${++seq}`;
      const sql = String(payload.QueryString || "");
      queryTypes.set(id, sql.includes("information_schema.columns") ? "columns" : "costs");
      res.end(JSON.stringify({ QueryExecutionId: id }));
      return;
    }

    if (target.endsWith("GetQueryExecution")) {
      const id = String(payload.QueryExecutionId || "");
      res.end(
        JSON.stringify({
          QueryExecution: {
            QueryExecutionId: id,
            Status: { State: "SUCCEEDED" },
          },
        }),
      );
      return;
    }

    if (target.endsWith("GetQueryResults")) {
      const id = String(payload.QueryExecutionId || "");
      const kind = queryTypes.get(id) || "costs";
      if (kind === "columns") {
        res.end(
          JSON.stringify({
            ResultSet: {
              Rows: [row(["column_name"]), ...CUR_COLUMNS.map((c) => row([c]))],
            },
          }),
        );
        return;
      }

      const day = yesterdayAthenaDate();
      res.end(
        JSON.stringify({
          ResultSet: {
            Rows: [
              row([
                "usage_date",
                "line_item_resource_id",
                "bill_payer_account_id",
                "line_item_usage_account_id",
                "line_item_product_code",
                "line_item_usage_type",
                "product_region_code",
                "line_item_availability_zone",
                "is_kubernetes",
                "list_cost",
                "net_cost",
                "amortized_net_cost",
                "amortized_cost",
              ]),
              row([
                day,
                "i-seed01",
                "111122223333",
                "111122223333",
                "AmazonEC2",
                "USE1-BoxUsage:m5.large",
                "us-east-1",
                "us-east-1a",
                "true",
                "15.00",
                "12.00",
                "12.50",
                "13.50",
              ]),
              row([
                day,
                "seed-bucket-01",
                "111122223333",
                "111122223333",
                "AmazonS3",
                "USE1-TimedStorage-ByteHrs",
                "us-east-1",
                "us-east-1a",
                "false",
                "8.00",
                "7.00",
                "7.50",
                "7.80",
              ]),
            ],
          },
        }),
      );
      return;
    }

    res.end(JSON.stringify({}));
  });
});

server.listen(PORT, "0.0.0.0", () => {
  console.log(`Disposable Athena mock listening on http://0.0.0.0:${PORT}`);
});
