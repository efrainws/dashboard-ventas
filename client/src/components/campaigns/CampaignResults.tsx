import { useMemo, useState } from "react";
import { ArrowDown, ArrowUp, ArrowUpDown } from "lucide-react";
import type {
  CampaignAnalysisResponse,
  CampaignComparison,
  CampaignMetrics,
  CampaignResult,
} from "@shared/campaigns";
import { compareMetric } from "@shared/comparisonMetrics";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  aggregateStoreProducts,
  comparisonLabels,
  dateLabel,
  moneyFormat,
  numberFormat,
  percentageFormat,
  rankLabel,
} from "@/lib/campaignUi";
import {
  CampaignMessage,
  CampaignPagination,
  CampaignSelect,
} from "./CampaignControls";
import { CampaignCharts } from "./CampaignCharts";

function Metric({
  label,
  value,
  main = false,
}: {
  label: string;
  value: string;
  main?: boolean;
}) {
  return (
    <div className={main ? "border-l-2 border-primary pl-3" : ""}>
      <p className="font-sans text-xs text-muted-foreground">{label}</p>
      <p
        className={`${main ? "text-2xl" : "text-lg"} font-sans font-bold tabular-nums`}
      >
        {value}
      </p>
    </div>
  );
}
export function CampaignMetricCard({
  result,
  comparisonEnabled,
}: {
  result: CampaignResult;
  comparisonEnabled: boolean;
}) {
  return (
    <Card>
      <CardHeader className="border-b bg-[var(--ff-card-header-bg)]">
        <h3 className="font-heading uppercase text-lg">
          {result.id === null ? "Resultado combinado" : "Resultado individual"}
        </h3>
        <p className="font-sans font-bold break-words">{result.name}</p>
        <p className="text-xs text-muted-foreground">
          {dateLabel(result.dateFrom)} — {dateLabel(result.dateTo)} ·{" "}
          {result.days} días calendario
        </p>
      </CardHeader>
      <CardContent className="space-y-5">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Metric
            label="Unidades netas"
            value={numberFormat(result.metrics.netUnits)}
            main
          />
          <Metric
            label="Importe neto"
            value={moneyFormat(result.metrics.netAmount)}
            main
          />
        </div>
        <div className="grid grid-cols-2 gap-4">
          <Metric
            label="Unidades brutas"
            value={numberFormat(result.metrics.grossUnits)}
          />
          <Metric
            label="Importe bruto"
            value={moneyFormat(result.metrics.grossAmount)}
          />
          <Metric
            label="Unidades devueltas"
            value={numberFormat(result.metrics.returnedUnits)}
          />
          <Metric
            label="Importe devuelto"
            value={moneyFormat(result.metrics.returnedAmount)}
          />
        </div>
        <div className="grid grid-cols-2 gap-4 border-t pt-4">
          <Metric
            label="Unidades netas por día"
            value={numberFormat(result.dailyUnits)}
          />
          <Metric
            label="Importe neto por día"
            value={moneyFormat(result.dailyAmount)}
          />
          <Metric
            label="Tiendas con ventas"
            value={numberFormat(result.storesWithSales)}
          />
          <Metric
            label="Líneas de devolución"
            value={numberFormat(result.metrics.returnLines)}
          />
        </div>
        {comparisonEnabled && (
          <ComparisonSummary comparison={result.comparison} />
        )}
      </CardContent>
    </Card>
  );
}
function ComparisonSummary({
  comparison: c,
}: {
  comparison: CampaignComparison | null;
}) {
  return (
    <section className="space-y-3 border-t pt-4">
      <h4 className="text-sm font-sans font-bold">Comparación histórica</h4>
      {c && (
        <p className="text-xs text-muted-foreground">
          {comparisonLabels[c.method]} · {dateLabel(c.dateFrom)} —{" "}
          {dateLabel(c.dateTo)} · {c.days} días
        </p>
      )}
      <p className="text-sm text-muted-foreground">
        {c?.explanation ??
          "No hay histórico disponible. Los resultados absolutos de la campaña siguen visibles."}
      </p>
      {c?.available ? (
        <>
          <div className="grid grid-cols-2 gap-3">
            <Metric
              label="Unidades netas históricas"
              value={numberFormat(c.metrics.netUnits)}
            />
            <Metric
              label="Importe neto histórico"
              value={moneyFormat(c.metrics.netAmount)}
            />
            <Metric
              label="Unidades netas históricas por día"
              value={
                c.days > 0
                  ? numberFormat(c.metrics.netUnits / c.days)
                  : "No calculable"
              }
            />
            <Metric
              label="Importe neto histórico por día"
              value={
                c.days > 0
                  ? moneyFormat(c.metrics.netAmount / c.days)
                  : "No calculable"
              }
            />
            <Metric
              label="Diferencia de unidades"
              value={numberFormat(c.unitsDifference)}
            />
            <Metric
              label="Diferencia de importe"
              value={moneyFormat(c.amountDifference)}
            />
            <Metric
              label="Variación de unidades"
              value={percentageFormat(c.unitsPercentage)}
            />
            <Metric
              label="Variación de importe"
              value={percentageFormat(c.amountPercentage)}
            />
          </div>
          <details className="text-xs">
            <summary className="cursor-pointer">
              Brutos y devoluciones del histórico
            </summary>
            <div className="grid grid-cols-2 gap-3 pt-3">
              <Metric
                label="Unidades brutas históricas"
                value={numberFormat(c.metrics.grossUnits)}
              />
              <Metric
                label="Importe bruto histórico"
                value={moneyFormat(c.metrics.grossAmount)}
              />
              <Metric
                label="Unidades devueltas históricas"
                value={numberFormat(c.metrics.returnedUnits)}
              />
              <Metric
                label="Importe devuelto histórico"
                value={moneyFormat(c.metrics.returnedAmount)}
              />
            </div>
          </details>
        </>
      ) : (
        <CampaignMessage>
          Histórico, diferencias y variaciones: No calculable. No tratamos un
          histórico ausente como una base cero.
        </CampaignMessage>
      )}
      {!!c?.insufficientProducts.length && (
        <p className="text-sm text-muted-foreground">
          {c.insufficientProducts.length} productos con histórico insuficiente;
          revisa las advertencias y la exportación.
        </p>
      )}
    </section>
  );
}
export type DisplayMetricRow = CampaignMetrics & {
  key: string;
  name: string;
  code: string;
  unitsRank?: number;
  amountRank?: number;
  historical?: CampaignMetrics;
};
type SortColumn =
  | "name"
  | "code"
  | "netUnits"
  | "netAmount"
  | "grossUnits"
  | "grossAmount"
  | "returnedUnits"
  | "returnedAmount"
  | "unitsRank"
  | "amountRank";
export function CampaignMetricTable({
  title,
  rows,
  comparisonEnabled,
  showRanks = false,
}: {
  title: string;
  rows: DisplayMetricRow[];
  comparisonEnabled: boolean;
  showRanks?: boolean;
}) {
  const [sort, setSort] = useState<SortColumn>("netUnits");
  const [direction, setDirection] = useState<"asc" | "desc">("desc");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const ordered = useMemo(
    () =>
      [...rows].sort((a, b) => {
        const x = a[sort] ?? 0;
        const y = b[sort] ?? 0;
        const difference =
          typeof x === "string" && typeof y === "string"
            ? x.localeCompare(y, "es")
            : Number(x) - Number(y);
        return (
          (direction === "asc" ? difference : -difference) ||
          a.key.localeCompare(b.key)
        );
      }),
    [rows, sort, direction]
  );
  const safePage = Math.min(
    page,
    Math.max(1, Math.ceil(rows.length / pageSize))
  );
  const sortBy = (column: SortColumn) => {
    setSort(column);
    setDirection(sort === column && direction === "desc" ? "asc" : "desc");
    setPage(1);
  };
  const columns: { key: SortColumn; label: string; amount?: boolean }[] = [
    { key: "name", label: "Nombre" },
    { key: "code", label: "Código" },
    ...(showRanks
      ? [
          { key: "unitsRank" as const, label: "Pos. unidades" },
          { key: "amountRank" as const, label: "Pos. importe" },
        ]
      : []),
    { key: "netUnits", label: "Unid. netas" },
    { key: "netAmount", label: "Importe neto", amount: true },
    { key: "grossUnits", label: "Unid. brutas" },
    { key: "grossAmount", label: "Importe bruto", amount: true },
    { key: "returnedUnits", label: "Unid. devueltas" },
    { key: "returnedAmount", label: "Importe devuelto", amount: true },
  ];
  return (
    <Card>
      <CardHeader>
        <h3 className="font-heading uppercase text-lg">{title}</h3>
        <p className="text-sm text-muted-foreground">
          Ordena por unidades o importe neto. Los importes incluyen las
          devoluciones.
        </p>
      </CardHeader>
      <CardContent className="space-y-4">
        {rows.length === 0 ? (
          <CampaignMessage>
            Todavía no hay registros para estos filtros.
          </CampaignMessage>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                {columns.map(column => (
                  <TableHead
                    key={column.key}
                    className="uppercase"
                    aria-sort={
                      sort === column.key
                        ? direction === "asc"
                          ? "ascending"
                          : "descending"
                        : "none"
                    }
                  >
                    <button
                      type="button"
                      className="inline-flex items-center gap-1 uppercase font-heading py-2"
                      onClick={() => sortBy(column.key)}
                    >
                      {column.label}
                      {sort === column.key ? (
                        direction === "asc" ? (
                          <ArrowUp className="h-3 w-3" />
                        ) : (
                          <ArrowDown className="h-3 w-3" />
                        )
                      ) : (
                        <ArrowUpDown className="h-3 w-3" />
                      )}
                    </button>
                  </TableHead>
                ))}
                {comparisonEnabled && (
                  <>
                    <TableHead className="uppercase">
                      Unid. netas históricas
                    </TableHead>
                    <TableHead className="uppercase">
                      Importe neto histórico
                    </TableHead>
                    <TableHead className="uppercase">
                      Diferencia unidades
                    </TableHead>
                    <TableHead className="uppercase">
                      Diferencia importe
                    </TableHead>
                    <TableHead className="uppercase">
                      Variación unidades %
                    </TableHead>
                    <TableHead className="uppercase">
                      Variación importe %
                    </TableHead>
                  </>
                )}
              </TableRow>
            </TableHeader>
            <TableBody>
              {ordered
                .slice((safePage - 1) * pageSize, safePage * pageSize)
                .map(row => (
                  <TableRow key={row.key}>
                    {columns.map(column => (
                      <TableCell
                        key={column.key}
                        className={
                          column.key === "name"
                            ? "whitespace-normal min-w-40 font-sans"
                            : "tabular-nums font-sans"
                        }
                      >
                        {column.key === "name" || column.key === "code"
                          ? row[column.key]
                          : column.amount
                            ? moneyFormat(Number(row[column.key] ?? 0))
                            : numberFormat(Number(row[column.key] ?? 0))}
                      </TableCell>
                    ))}
                    {comparisonEnabled && (
                      <>
                        <TableCell className="tabular-nums">
                          {row.historical
                            ? numberFormat(row.historical.netUnits)
                            : "No calculable"}
                        </TableCell>
                        <TableCell className="tabular-nums">
                          {row.historical
                            ? moneyFormat(row.historical.netAmount)
                            : "No calculable"}
                        </TableCell>
                        <TableCell className="tabular-nums">
                          {row.historical
                            ? numberFormat(
                                compareMetric(
                                  row.netUnits,
                                  row.historical.netUnits
                                ).difference
                              )
                            : "No calculable"}
                        </TableCell>
                        <TableCell className="tabular-nums">
                          {row.historical
                            ? moneyFormat(
                                compareMetric(
                                  row.netAmount,
                                  row.historical.netAmount
                                ).difference
                              )
                            : "No calculable"}
                        </TableCell>
                        <TableCell className="tabular-nums">
                          {row.historical
                            ? percentageFormat(
                                compareMetric(
                                  row.netUnits,
                                  row.historical.netUnits
                                ).percentage
                              )
                            : "No calculable"}
                        </TableCell>
                        <TableCell className="tabular-nums">
                          {row.historical
                            ? percentageFormat(
                                compareMetric(
                                  row.netAmount,
                                  row.historical.netAmount
                                ).percentage
                              )
                            : "No calculable"}
                        </TableCell>
                      </>
                    )}
                  </TableRow>
                ))}
            </TableBody>
          </Table>
        )}
        <CampaignPagination
          page={safePage}
          pageSize={pageSize}
          total={rows.length}
          onPage={setPage}
          onPageSize={value => {
            setPageSize(value);
            setPage(1);
          }}
        />
      </CardContent>
    </Card>
  );
}
function ResultDetail({
  result,
  restrictedToStore,
  comparisonEnabled,
}: {
  result: CampaignResult;
  restrictedToStore: boolean;
  comparisonEnabled: boolean;
}) {
  const [rankMetric, setRankMetric] = useState("netUnits");
  const storeRows = useMemo(
    () =>
      result.stores.map(store => ({
        ...store,
        key: store.branchSapId,
        name: store.branchName,
        code: store.branchSapId,
        historical:
          comparisonEnabled && result.comparison?.available
            ? result.comparison.stores.find(
                row => row.branchSapId === store.branchSapId
              )
            : undefined,
      })),
    [result, comparisonEnabled]
  );
  const productRows = useMemo(
    () =>
      result.products.map(product => ({
        ...product,
        key: product.productId,
        name: product.productName,
        code: product.productCode,
        historical:
          comparisonEnabled && result.comparison?.available
            ? result.comparison.products.find(
                row => row.productId === product.productId
              )
            : undefined,
      })),
    [result, comparisonEnabled]
  );
  const detailRows = useMemo(
    () =>
      aggregateStoreProducts(result.detail).map(row => ({
        ...row,
        key: `${row.branchSapId}:${row.productId}`,
        name: `${row.branchName} · ${row.productName}`,
        code: `${row.branchSapId} · ${row.productCode}`,
      })),
    [result]
  );
  const sortedStores = [...result.stores].sort((a, b) =>
    rankMetric === "netAmount"
      ? b.netAmount - a.netAmount
      : b.netUnits - a.netUnits
  );
  return (
    <div className="space-y-6">
      {restrictedToStore ? (
        <Card>
          <CardHeader>
            <h3 className="font-heading uppercase">Posición de tu tienda</h3>
          </CardHeader>
          <CardContent>
            {result.ownPosition ? (
              <div className="grid gap-4 sm:grid-cols-3">
                <Metric
                  label="Posición por unidades netas"
                  value={rankLabel(result.ownPosition.unitsRank)}
                />
                <Metric
                  label="Posición por importe neto"
                  value={rankLabel(result.ownPosition.amountRank)}
                />
                <Metric
                  label="Tiendas participantes"
                  value={String(result.ownPosition.participatingStores)}
                />
              </div>
            ) : (
              <CampaignMessage>
                Tu tienda no tiene una posición calculable para estos filtros.
              </CampaignMessage>
            )}
            <p className="mt-3 text-sm text-muted-foreground">
              Solo mostramos tus cifras y tu posición. No se muestran nombres,
              cifras ni posiciones de otras tiendas.
            </p>
          </CardContent>
        </Card>
      ) : (
        <Card>
          <CardHeader>
            <h3 className="font-heading uppercase">Ranking de tiendas</h3>
          </CardHeader>
          <CardContent className="space-y-4">
            <CampaignSelect
              label="Ordenar de mayor a menor"
              value={rankMetric}
              onChange={setRankMetric}
              options={[
                { value: "netUnits", label: "Unidades netas" },
                { value: "netAmount", label: "Importe neto" },
              ]}
            />
            {sortedStores.length ? (
              <div className="max-h-80 overflow-y-auto border divide-y">
                {sortedStores.map(store => (
                  <div
                    key={store.branchSapId}
                    className="flex gap-3 justify-between p-3 text-sm"
                  >
                    <span className="font-sans break-words">
                      {rankMetric === "netAmount"
                        ? store.amountRank
                        : store.unitsRank}
                      . {store.branchName}
                    </span>
                    <span className="tabular-nums font-sans shrink-0">
                      {rankMetric === "netAmount"
                        ? moneyFormat(store.netAmount)
                        : numberFormat(store.netUnits)}
                    </span>
                  </div>
                ))}
              </div>
            ) : (
              <CampaignMessage>
                No hay tiendas con ventas en este período.
              </CampaignMessage>
            )}
          </CardContent>
        </Card>
      )}
      <CampaignCharts
        result={result}
        restrictedToStore={restrictedToStore}
        comparisonEnabled={comparisonEnabled}
      />
      <CampaignMetricTable
        title={
          restrictedToStore
            ? "Resultados de tu tienda"
            : "Resultados por tienda"
        }
        rows={storeRows}
        comparisonEnabled={comparisonEnabled}
        showRanks={!restrictedToStore}
      />
      <CampaignMetricTable
        title="Resultados por producto"
        rows={productRows}
        comparisonEnabled={comparisonEnabled}
      />
      <CampaignMetricTable
        title="Detalle por tienda y producto"
        rows={detailRows}
        comparisonEnabled={false}
      />
      <Card>
        <CardHeader>
          <h3 className="font-heading uppercase">Control de devoluciones</h3>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            <Metric
              label="Referencias faltantes"
              value={numberFormat(result.metrics.missingReferenceLines)}
            />
            <Metric
              label="Referencias malformadas"
              value={numberFormat(result.metrics.malformedReferenceLines)}
            />
            <Metric
              label="Originales no encontrados"
              value={numberFormat(result.metrics.missingOriginalLines)}
            />
            <Metric
              label="Líneas incompletas"
              value={numberFormat(result.metrics.incompleteLines)}
            />
          </div>
          <p className="mt-4 text-sm text-muted-foreground">
            Las devoluciones se mantienen en el resultado neto aunque su
            referencia falte o no pueda validarse. Estos contadores señalan
            incidencias; no exponen documentos ni datos personales.
          </p>
        </CardContent>
      </Card>
    </div>
  );
}
export function CampaignResults({
  response,
  comparisonEnabled,
}: {
  response: CampaignAnalysisResponse;
  comparisonEnabled: boolean;
}) {
  return (
    <div className="space-y-6">
      {!!response.warnings.length && (
        <CampaignMessage>
          <p className="font-sans font-bold mb-2">Advertencias del análisis</p>
          <ul className="list-disc pl-5 space-y-1">
            {response.warnings.map((warning, index) => (
              <li key={index}>{warning}</li>
            ))}
          </ul>
        </CampaignMessage>
      )}
      {!!response.overlaps.length && (
        <CampaignMessage>
          <p className="font-sans font-bold">
            Hay campañas con fechas y productos compartidos.
          </p>
          <p className="mt-1">
            Cada resultado individual conserva su alcance. El combinado cuenta
            cada línea una sola vez; no es la suma de las tarjetas individuales.
          </p>
          <ul className="mt-2 space-y-1">
            {response.overlaps.map((overlap, index) => (
              <li key={index}>
                Campañas{" "}
                {response.campaigns.find(
                  result => result.id === overlap.firstId
                )?.name ?? overlap.firstId}{" "}
                /{" "}
                {response.campaigns.find(
                  result => result.id === overlap.secondId
                )?.name ?? overlap.secondId}
                : {dateLabel(overlap.dateFrom)} — {dateLabel(overlap.dateTo)} ·{" "}
                {overlap.productCount} productos compartidos.
              </li>
            ))}
          </ul>
        </CampaignMessage>
      )}
      <div className="grid gap-4 xl:grid-cols-2">
        {response.campaigns.map(result => (
          <CampaignMetricCard
            key={result.id}
            result={result}
            comparisonEnabled={comparisonEnabled}
          />
        ))}
        <CampaignMetricCard
          result={response.combined}
          comparisonEnabled={comparisonEnabled}
        />
      </div>
      <Tabs defaultValue="combined" className="space-y-4">
        <div className="overflow-x-auto">
          <TabsList className="h-auto w-max rounded-none">
            {response.campaigns.map(result => (
              <TabsTrigger
                key={result.id}
                value={String(result.id)}
                className="rounded-none font-sans max-w-64 truncate"
              >
                {result.name}
              </TabsTrigger>
            ))}
            <TabsTrigger
              value="combined"
              className="font-heading uppercase rounded-none"
            >
              Combinado
            </TabsTrigger>
          </TabsList>
        </div>
        {response.campaigns.map(result => (
          <TabsContent key={result.id} value={String(result.id)}>
            <ResultDetail
              result={result}
              restrictedToStore={response.restrictedToStore}
              comparisonEnabled={comparisonEnabled}
            />
          </TabsContent>
        ))}
        <TabsContent value="combined">
          <ResultDetail
            result={response.combined}
            restrictedToStore={response.restrictedToStore}
            comparisonEnabled={comparisonEnabled}
          />
        </TabsContent>
      </Tabs>
    </div>
  );
}
