import { useEffect, useMemo, useState } from "react";
import { useAppTheme } from "~/components/theme-context";
import { useSettings } from "~/components/settings-context";
import {
  Tabs,
  TabList,
  Tab,
  TabPanels,
  TabPanel,
  Tile,
  Tag,
  DataTable,
  TableContainer,
  Table,
  TableHead,
  TableRow,
  TableHeader,
  TableBody,
  TableCell,
} from "@carbon/react";
import { ScaleTypes } from "@carbon/charts";
import { SwitchableChart } from "./switchable-chart";
import { ChartTypeToggle, type ChartMode } from "./chart-type-toggle";
import ExternalCostsService from "~/services/external-costs";
import { toCurrency } from "~/lib/legacy-util";

interface ChartPoint {
  group: string;
  key: string;
  value: number;
}

interface ExternalCostTableRow {
  id: string;
  name: string;
  cost: string;
  domain: string;
  status: string;
}

function buildChartData(timeseriesData: any): ChartPoint[] {
  const entries = Array.isArray(timeseriesData?.timeseries)
    ? timeseriesData.timeseries
    : Array.isArray(timeseriesData)
      ? timeseriesData
      : [];
  const points: ChartPoint[] = [];
  for (const entry of entries) {
    if (!entry) continue;
    const date = entry.window?.start
      ? new Date(entry.window.start).toLocaleDateString("en-US", {
          month: "2-digit",
          day: "2-digit",
        })
      : "?";
    if (Array.isArray(entry.customCosts)) {
      for (const item of entry.customCosts) {
        if (!item) continue;
        points.push({
          group: date,
          key: String(
            item.domain ?? item.resource_name ?? item.name ?? "Unallocated",
          ),
          value: Number(item.blendedCost ?? item.cost ?? 0),
        });
      }
    } else if (entry.externalCosts) {
      for (const [name, item] of Object.entries(entry.externalCosts) as [
        string,
        any,
      ][]) {
        if (!item) continue;
        points.push({
          group: date,
          key: name,
          value: Number(item.blendedCost ?? item.cost ?? 0),
        });
      }
    }
  }
  return points;
}

function buildTableData(
  tableData: any[],
  currency: string,
): ExternalCostTableRow[] {
  if (!Array.isArray(tableData)) return [];
  return tableData
    .filter(Boolean)
    .slice(0, 20)
    .map((item, i) => ({
      id: String(i),
      name: item.name ?? item.resourceName ?? item.resource_name ?? item.domain ?? "—",
      cost: toCurrency(item.blendedCost ?? item.cost ?? 0, currency, 2),
      domain: item.domain ?? "—",
      status: "Billed",
    }));
}

const headers = [
  { key: "name", header: "Service" },
  { key: "cost", header: "Cost" },
  { key: "domain", header: "Domain" },
  { key: "status", header: "Status" },
];

export default function ExternalServicesChartWidget({
  window = "7d",
  currency: currencyProp,
}: {
  window?: string;
  currency?: string;
}) {
  const { defaultCurrency } = useSettings();
  const currency = currencyProp ?? defaultCurrency;
  const [chartData, setChartData] = useState<ChartPoint[]>([]);
  const [rawTableData, setRawTableData] = useState<any[]>([]);
  const tableData = useMemo(
    () => buildTableData(rawTableData, currency),
    [rawTableData, currency],
  );
  const [loading, setLoading] = useState(true);
  const { theme } = useAppTheme();
  const chartOptions = {
    theme,
    title: "External Services Cost Trend",
    axes: {
      left: { mapsTo: "value", scaleType: ScaleTypes.LINEAR },
      bottom: { mapsTo: "group", scaleType: ScaleTypes.LABELS },
    },
    height: "400px",
  };
  const [chartMode, setChartMode] = useState<ChartMode>("bar");
  const [selectedService, setSelectedService] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      setLoading(true);
      try {
        const [timeseries, totals] = await Promise.allSettled([
          ExternalCostsService.fetchExternalGraphCosts(
            window,
            "domain",
            [],
            "blended",
            "cost",
            "desc",
          ),
          ExternalCostsService.fetchExternalTableCosts(
            window,
            "domain",
            [],
            "blended",
            "cost",
            "desc",
          ),
        ]);
        if (!cancelled) {
          if (timeseries.status === "fulfilled")
            setChartData(buildChartData(timeseries.value ?? []));
          if (totals.status === "fulfilled") {
            const rawTotals = Array.isArray(totals.value?.customCosts)
              ? totals.value.customCosts
              : Array.isArray(totals.value)
                ? totals.value
                : [];
            setRawTableData(rawTotals);
          }
        }
      } catch {
        // leave empty
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    load();
    return () => {
      cancelled = true;
    };
  }, [window]);

  return (
    <div className="w-full">
      <Tabs>
        <TabList aria-label="External Services Tabs">
          <Tab>Chart</Tab>
          <Tab>Details</Tab>
        </TabList>
        <TabPanels>
          <TabPanel>
            <div className="flex justify-end mt-2 mb-1">
              <ChartTypeToggle mode={chartMode} onChange={setChartMode} />
            </div>
            <div className="w-full h-[400px]">
              {loading ? (
                <div className="h-[400px] flex items-center justify-center text-[var(--cds-text-placeholder)]">
                  Loading…
                </div>
              ) : chartData.length > 0 ? (
                <SwitchableChart
                  data={chartData}
                  options={chartOptions}
                  mode={chartMode}
                  stacked={false}
                />
              ) : (
                <div className="h-[400px] flex items-center justify-center text-[var(--cds-text-placeholder)]">
                  No external cost data available. Configure external cost
                  integrations to see data here.
                </div>
              )}
            </div>
          </TabPanel>
          <TabPanel>
            <div className="mt-4">
              {loading ? (
                <p className="text-[var(--cds-text-placeholder)]">Loading…</p>
              ) : tableData.length === 0 ? (
                <p className="text-[var(--cds-text-placeholder)]">
                  No external cost data available.
                </p>
              ) : (
                <DataTable rows={tableData} headers={headers}>
                  {({
                    rows,
                    headers,
                    getTableProps,
                    getHeaderProps,
                    getRowProps,
                  }: any) => (
                    <TableContainer>
                      <Table {...getTableProps()}>
                        <TableHead>
                          <TableRow>
                            {headers.map((header: any) => (
                              <TableHeader
                                {...getHeaderProps({ header })}
                                key={header.key}
                              >
                                {header.header}
                              </TableHeader>
                            ))}
                          </TableRow>
                        </TableHead>
                        <TableBody>
                          {rows.map((row: any) => (
                            <TableRow
                              {...getRowProps({ row })}
                              key={row.id}
                              onClick={() =>
                                setSelectedService(row.cells[0].value)
                              }
                              className="cursor-pointer"
                            >
                              {row.cells.map((cell: any) => (
                                <TableCell key={cell.id}>
                                  {cell.info.header === "status" ? (
                                    <Tag type="gray">{cell.value}</Tag>
                                  ) : (
                                    cell.value
                                  )}
                                </TableCell>
                              ))}
                            </TableRow>
                          ))}
                        </TableBody>
                      </Table>
                    </TableContainer>
                  )}
                </DataTable>
              )}

              {selectedService && (
                <Tile className="mt-4 p-4 bg-[var(--cds-layer-accent)]">
                  <h4 className="font-semibold mb-2">
                    {selectedService} Details
                  </h4>
                  <p className="text-sm text-[var(--cds-text-secondary)]">
                    Service: {selectedService}
                  </p>
                </Tile>
              )}
            </div>
          </TabPanel>
        </TabPanels>
      </Tabs>
    </div>
  );
}
