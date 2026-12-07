import { useMemo, useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  XAxis,
  YAxis,
} from "recharts";
import type { CampaignMetrics, CampaignResult } from "@shared/campaigns";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
} from "@/components/ui/chart";
import { CampaignMessage, CampaignSelect } from "./CampaignControls";
import { dateLabel, moneyFormat, numberFormat } from "@/lib/campaignUi";

type ChartMetric = "netUnits" | "netAmount";
const chartConfig = {
  current: { label: "Campaña", color: "var(--chart-2)" },
  historical: { label: "Histórico", color: "var(--chart-4)" },
};
function TooltipContent({ amount }: { amount: boolean }) {
  return (
    <ChartTooltipContent
      className="font-sans rounded-none"
      formatter={(value, name) => (
        <div className="flex justify-between gap-4">
          <span>{name === "current" ? "Campaña" : "Histórico"}</span>
          <span className="font-sans font-bold tabular-nums">
            {amount ? moneyFormat(Number(value)) : numberFormat(Number(value))}
          </span>
        </div>
      )}
    />
  );
}
function GroupedHistory({
  result,
  dimension,
  metric,
}: {
  result: CampaignResult;
  dimension: "stores" | "products";
  metric: ChartMetric;
}) {
  const historical = result.comparison?.available
    ? result.comparison[dimension]
    : [];
  const current = result[dimension];
  const data = useMemo(() => {
    const map = new Map<
      string,
      { name: string; current: number | null; historical: number | null }
    >();
    const id = (
      row: CampaignMetrics & ({ branchSapId: string } | { productId: string })
    ) => ("branchSapId" in row ? row.branchSapId : row.productId);
    const name = (row: { branchName: string } | { productName: string }) =>
      "branchName" in row ? row.branchName : row.productName;
    for (const row of current)
      map.set(id(row), {
        name: name(row),
        current: row[metric],
        historical: null,
      });
    for (const row of historical) {
      const key = id(row);
      map.set(key, {
        name: name(row),
        current: map.get(key)?.current ?? null,
        historical: row[metric],
      });
    }
    return Array.from(map.values())
      .sort((a, b) => (b.current ?? -Infinity) - (a.current ?? -Infinity))
      .slice(0, 20);
  }, [current, historical, metric]);
  if (
    !historical.some(row => row.salesLines + row.returnLines > 0) ||
    !data.length
  )
    return null;
  const amount = metric === "netAmount";
  return (
    <Card>
      <CardHeader>
        <h3 className="font-heading uppercase text-lg">
          Campaña e histórico por{" "}
          {dimension === "stores" ? "tienda" : "producto"}
        </h3>
        <p className="text-sm text-muted-foreground">
          Hasta 20 {dimension === "stores" ? "tiendas" : "productos"}, ordenados
          por {amount ? "importe" : "unidades"} netos de campaña. La tabla y la
          exportación conservan todos los resultados acotados.
        </p>
      </CardHeader>
      <CardContent>
        <ChartContainer
          config={chartConfig}
          className="w-full aspect-auto"
          style={{ height: Math.max(240, data.length * 52) }}
        >
          <BarChart
            accessibilityLayer
            data={data}
            layout="vertical"
            margin={{ left: 10, right: 20 }}
          >
            <CartesianGrid horizontal={false} />
            <XAxis
              type="number"
              tickFormatter={value => numberFormat(Number(value))}
            />
            <YAxis
              type="category"
              dataKey="name"
              width={140}
              tickFormatter={value =>
                String(value).length > 23
                  ? `${String(value).slice(0, 22)}…`
                  : String(value)
              }
            />
            <ChartTooltip content={<TooltipContent amount={amount} />} />
            <Bar
              name="current"
              dataKey="current"
              fill="var(--color-current)"
              isAnimationActive={false}
            />
            <Bar
              name="historical"
              dataKey="historical"
              fill="var(--color-historical)"
              isAnimationActive={false}
            />
          </BarChart>
        </ChartContainer>
      </CardContent>
    </Card>
  );
}
export function CampaignCharts({
  result,
  restrictedToStore,
  comparisonEnabled,
}: {
  result: CampaignResult;
  restrictedToStore: boolean;
  comparisonEnabled: boolean;
}) {
  const [metric, setMetric] = useState<ChartMetric>("netUnits");
  const amount = metric === "netAmount";
  const stores = useMemo(
    () =>
      [...result.stores]
        .sort((a, b) => b[metric] - a[metric])
        .slice(0, 20)
        .map(row => ({ name: row.branchName, current: row[metric] })),
    [result.stores, metric]
  );
  const daily = useMemo(
    () => result.daily.map(row => ({ date: row.date, current: row[metric] })),
    [result.daily, metric]
  );
  return (
    <section className="space-y-4" aria-label="Gráficos de campaña">
      <div className="max-w-sm">
        <CampaignSelect
          label="Métrica de los gráficos"
          value={metric}
          onChange={value => setMetric(value as ChartMetric)}
          options={[
            { value: "netUnits", label: "Unidades netas" },
            { value: "netAmount", label: "Importe neto" },
          ]}
        />
      </div>
      {!restrictedToStore &&
        stores.length > 0 &&
        result.metrics.salesLines + result.metrics.returnLines > 0 && (
          <Card>
            <CardHeader>
              <h3 className="font-heading uppercase text-lg">
                {amount ? "Importe neto" : "Unidades netas"} por tienda
              </h3>
              <p className="text-sm text-muted-foreground">
                De mayor a menor · hasta 20 tiendas. Consulta el ranking y las
                tablas para ver el detalle completo.
              </p>
            </CardHeader>
            <CardContent>
              <ChartContainer
                config={chartConfig}
                className="w-full aspect-auto"
                style={{ height: Math.max(240, stores.length * 36) }}
              >
                <BarChart
                  accessibilityLayer
                  layout="vertical"
                  data={stores}
                  margin={{ left: 10, right: 20 }}
                >
                  <CartesianGrid horizontal={false} />
                  <XAxis
                    type="number"
                    tickFormatter={value => numberFormat(Number(value))}
                  />
                  <YAxis type="category" dataKey="name" width={140} />
                  <ChartTooltip content={<TooltipContent amount={amount} />} />
                  <Bar
                    name="current"
                    dataKey="current"
                    fill="var(--color-current)"
                    isAnimationActive={false}
                  />
                </BarChart>
              </ChartContainer>
            </CardContent>
          </Card>
        )}
      <Card>
        <CardHeader>
          <h3 className="font-heading uppercase text-lg">Evolución diaria</h3>
          <p className="text-sm text-muted-foreground">
            {amount ? "Importe neto" : "Unidades netas"} por día calendario del
            período efectivo, incluidos los días sin ventas.
          </p>
        </CardHeader>
        <CardContent>
          {daily.length > 0 &&
          result.metrics.salesLines + result.metrics.returnLines > 0 ? (
            <ChartContainer
              config={chartConfig}
              className="w-full h-80 aspect-auto"
            >
              <LineChart
                accessibilityLayer
                data={daily}
                margin={{ left: 10, right: 20 }}
              >
                <CartesianGrid vertical={false} />
                <XAxis
                  dataKey="date"
                  minTickGap={35}
                  tickFormatter={value => dateLabel(String(value))}
                />
                <YAxis tickFormatter={value => numberFormat(Number(value))} />
                <ChartTooltip
                  content={<TooltipContent amount={amount} />}
                  labelFormatter={value => dateLabel(String(value))}
                />
                <Line
                  name="current"
                  type="linear"
                  dataKey="current"
                  stroke="var(--color-current)"
                  strokeWidth={2}
                  dot={false}
                  isAnimationActive={false}
                />
              </LineChart>
            </ChartContainer>
          ) : (
            <CampaignMessage>
              No hay ventas ni devoluciones para graficar con estos filtros. Los
              indicadores absolutos se conservan arriba.
            </CampaignMessage>
          )}
        </CardContent>
      </Card>
      {comparisonEnabled && result.comparison?.available && (
        <>
          {!restrictedToStore && (
            <GroupedHistory
              result={result}
              dimension="stores"
              metric={metric}
            />
          )}
          <GroupedHistory
            result={result}
            dimension="products"
            metric={metric}
          />
        </>
      )}
    </section>
  );
}
