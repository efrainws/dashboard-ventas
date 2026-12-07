import type {
  CampaignAnalysisInput,
  CampaignAnalysisResponse,
  CampaignAnalysisRow,
  CampaignMetrics,
  CampaignProduct,
  CampaignRecord,
  CampaignResult,
} from "../../../shared/campaigns";
import { isCalendarDate, peruToday } from "../../../shared/campaigns";

export const MAX_CAMPAIGN_SELECTION = 20;
export const numberFormat = (value: number) =>
  value.toLocaleString("es-PE", { maximumFractionDigits: 2 });
export const moneyFormat = (value: number) =>
  `S/ ${value.toLocaleString("es-PE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
export const percentageFormat = (value: number | null) =>
  value === null
    ? "No calculable"
    : `${value > 0 ? "+" : ""}${numberFormat(value)}%`;
export const comparisonLabels = {
  weekday_four_weeks: "Mismos días de semana · 4 semanas",
  previous_period: "Período anterior",
  custom: "Fechas personalizadas",
} as const;
export function parseCampaignDate(value?: string): Date | undefined {
  if (!value) return undefined;
  const [year, month, day] = value.split("-").map(Number);
  return new Date(year, month - 1, day);
}
export function campaignDateString(value: Date): string {
  return `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, "0")}-${String(value.getDate()).padStart(2, "0")}`;
}
export function dateLabel(value: string | null | undefined): string {
  return value
    ? parseCampaignDate(value)!.toLocaleDateString("es-PE", {
        day: "2-digit",
        month: "short",
        year: "numeric",
      })
    : "Sin intersección";
}
export function toggleCampaignId(ids: number[], id: number): number[] {
  return ids.includes(id)
    ? ids.filter(value => value !== id)
    : ids.length < MAX_CAMPAIGN_SELECTION
      ? [...ids, id]
      : ids;
}
export function selectedProducts(
  records: { products: CampaignProduct[] }[]
): CampaignProduct[] {
  return Array.from(
    new Map(
      records
        .flatMap(record => record.products)
        .map(product => [product.id, product])
    ).values()
  );
}
export function completeOpenCampaignDates(
  dateFrom: string,
  dateTo: string,
  records: Pick<CampaignRecord, "startDate" | "endDate">[]
): { dateFrom?: string; dateTo?: string } {
  if (!dateFrom && !dateTo) return {};
  const starts = records.map(record => record.startDate).sort();
  const ends = records.map(record => record.endDate).sort();
  return {
    dateFrom: dateFrom || [starts[0], dateTo].filter(Boolean).sort()[0],
    dateTo:
      dateTo || [ends[ends.length - 1], dateFrom].filter(Boolean).sort().at(-1),
  };
}
export const rankLabel = (rank: number) =>
  rank > 0 ? String(rank) : "No calculable";
export const metricKeys = [
  "grossUnits",
  "returnedUnits",
  "netUnits",
  "grossAmount",
  "returnedAmount",
  "netAmount",
  "salesLines",
  "returnLines",
  "missingReferenceLines",
  "malformedReferenceLines",
  "missingOriginalLines",
  "incompleteLines",
] as const satisfies readonly (keyof CampaignMetrics)[];
export function emptyMetrics(): CampaignMetrics {
  return Object.fromEntries(metricKeys.map(key => [key, 0])) as CampaignMetrics;
}
export type StoreProductAggregate = CampaignMetrics &
  Pick<
    CampaignAnalysisRow,
    "branchSapId" | "branchName" | "productId" | "productName" | "productCode"
  >;
/** Only sums the bounded daily detail returned by analyze; never downloads database rows. */
export function aggregateStoreProducts(
  rows: CampaignAnalysisRow[]
): StoreProductAggregate[] {
  const grouped = new Map<string, StoreProductAggregate>();
  for (const row of rows) {
    const key = JSON.stringify([row.branchSapId, row.productId]);
    let target = grouped.get(key);
    if (!target) {
      target = {
        ...emptyMetrics(),
        branchSapId: row.branchSapId,
        branchName: row.branchName,
        productId: row.productId,
        productName: row.productName,
        productCode: row.productCode,
      };
      grouped.set(key, target);
    }
    for (const metric of metricKeys) target[metric] += row[metric];
  }
  return Array.from(grouped.values());
}
export function analysisValidation(
  input: CampaignAnalysisInput,
  records: Pick<CampaignRecord, "id" | "startDate" | "endDate">[] = [],
  today = peruToday()
): string | null {
  if (
    input.campaignIds.length < 1 ||
    input.campaignIds.length > MAX_CAMPAIGN_SELECTION
  )
    return "Selecciona entre 1 y 20 campañas.";
  if (
    [input.dateFrom, input.dateTo].some(
      value => value && !isCalendarDate(value)
    )
  )
    return "Selecciona fechas válidas para el análisis.";
  if (input.dateFrom && input.dateTo && input.dateFrom > input.dateTo)
    return "La fecha final no puede ser anterior al inicio.";
  const days = (from: string, to: string) =>
    (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) /
      86_400_000 +
    1;
  if (
    input.dateFrom &&
    input.dateTo &&
    days(input.dateFrom, input.dateTo) > 366
  )
    return "Acota el rango de análisis a un máximo de 366 días.";
  if (input.productIds && input.productIds.length > 500)
    return "Filtra como máximo 500 productos únicos para el análisis.";
  if (input.comparison.enabled && input.comparison.method === "custom") {
    if (!input.comparison.dateFrom || !input.comparison.dateTo)
      return "Selecciona las dos fechas del período histórico personalizado.";
    if (
      !isCalendarDate(input.comparison.dateFrom) ||
      !isCalendarDate(input.comparison.dateTo)
    )
      return "Selecciona fechas válidas para el histórico.";
    if (input.comparison.dateFrom > input.comparison.dateTo)
      return "Revisa el orden de las fechas históricas.";
    if (days(input.comparison.dateFrom, input.comparison.dateTo) > 366)
      return "El histórico personalizado admite como máximo 366 días.";
    const starts = records
      .filter(record => input.campaignIds.includes(record.id))
      .map(record => ({
        start:
          input.dateFrom && input.dateFrom > record.startDate
            ? input.dateFrom
            : record.startDate,
        end: [record.endDate, input.dateTo || record.endDate, today].sort()[0],
      }))
      .filter(range => range.start <= range.end)
      .map(range => range.start);
    if (starts.some(start => input.comparison.dateTo! >= start))
      return "El histórico personalizado debe terminar antes del período observado de todas las campañas seleccionadas.";
  }
  return null;
}

const metricLabels: Record<keyof CampaignMetrics, string> = {
  grossUnits: "Unidades brutas",
  returnedUnits: "Unidades devueltas",
  netUnits: "Unidades netas",
  grossAmount: "Importe bruto",
  returnedAmount: "Importe devuelto",
  netAmount: "Importe neto",
  salesLines: "Líneas de venta",
  returnLines: "Líneas de devolución",
  missingReferenceLines: "Referencias faltantes",
  malformedReferenceLines: "Referencias malformadas",
  missingOriginalLines: "Originales no encontrados",
  incompleteLines: "Líneas incompletas",
};
export type ExportCell = string | number | boolean | null;
export type CampaignExportSheet = { name: string; rows: ExportCell[][] };
/** Prevent spreadsheet formula execution in names, descriptions and backend warnings. */
export function excelSafe(value: ExportCell): ExportCell {
  return typeof value === "string" && /^[=+@\-\t\r]/.test(value)
    ? `'${value}`
    : value;
}
export function campaignExportSheets(
  response: CampaignAnalysisResponse,
  applied: CampaignAnalysisInput
): CampaignExportSheet[] {
  const results: CampaignResult[] = [...response.campaigns, response.combined];
  const metricHeaders = metricKeys.map(key => metricLabels[key]);
  const values = (metrics: CampaignMetrics) =>
    metricKeys.map(key => metrics[key]);
  const scope = (result: CampaignResult): ExportCell[] => [
    result.id === null ? "Combinado (sin duplicar líneas)" : "Individual",
    result.id,
    result.name,
  ];
  const scopeHead = ["Alcance", "ID campaña", "Campaña"];
  const sheets: CampaignExportSheet[] = [
    {
      name: "Filtros y metodología",
      rows: [
        ["Campo", "Valor"],
        ["Generado", response.generatedAt],
        ["Campañas aplicadas", applied.campaignIds.join(", ")],
        [
          "Desde solicitado",
          applied.dateFrom ?? "Ventana completa de cada campaña",
        ],
        [
          "Hasta solicitado",
          applied.dateTo ?? "Ventana completa de cada campaña",
        ],
        [
          "Tienda aplicada",
          response.restrictedToStore
            ? "Solo tienda propia"
            : (applied.branchSapId ?? "Todas"),
        ],
        [
          "Productos aplicados",
          applied.productIds?.join(", ") ||
            "Todos los productos de las campañas seleccionadas",
        ],
        ["IGV", response.includeIgv ? "Con IGV" : "Sin IGV"],
        [
          "Comparación",
          applied.comparison.enabled
            ? comparisonLabels[applied.comparison.method]
            : "Desactivada",
        ],
        [
          "Histórico solicitado desde",
          applied.comparison.enabled
            ? (applied.comparison.dateFrom ?? "Calculado por método")
            : "No aplica",
        ],
        [
          "Histórico solicitado hasta",
          applied.comparison.enabled
            ? (applied.comparison.dateTo ?? "Calculado por método")
            : "No aplica",
        ],
        [
          "Combinado",
          "Usa el resultado combinado del servidor; no suma campañas individuales ni duplica líneas en solapamientos.",
        ],
        ...response.warnings.map(warning => ["Advertencia", warning]),
      ],
    },
    {
      name: "Resumen",
      rows: [
        [
          ...scopeHead,
          "Desde efectivo",
          "Hasta efectivo",
          "Días",
          "Tiendas con ventas",
          "Unidades netas por día",
          "Importe neto por día",
          ...metricHeaders,
        ],
        ...results.map(result => [
          ...scope(result),
          result.dateFrom,
          result.dateTo,
          result.days,
          result.storesWithSales,
          result.dailyUnits,
          result.dailyAmount,
          ...values(result.metrics),
        ]),
      ],
    },
    {
      name: "Solapamientos",
      rows: [
        ["Campaña 1", "Campaña 2", "Desde", "Hasta", "Productos compartidos"],
        ...response.overlaps.map(overlap => [
          overlap.firstId,
          overlap.secondId,
          overlap.dateFrom,
          overlap.dateTo,
          overlap.productCount,
        ]),
      ],
    },
    {
      name: "Tiendas",
      rows: [
        [
          ...scopeHead,
          "Código tienda",
          "Tienda",
          ...(response.restrictedToStore
            ? []
            : ["Posición unidades", "Posición importe"]),
          ...metricHeaders,
        ],
        ...results.flatMap(result =>
          result.stores.map(store => [
            ...scope(result),
            store.branchSapId,
            store.branchName,
            ...(response.restrictedToStore
              ? []
              : [store.unitsRank, store.amountRank]),
            ...values(store),
          ])
        ),
      ],
    },
    {
      name: "Productos",
      rows: [
        [...scopeHead, "ID producto", "Código", "Producto", ...metricHeaders],
        ...results.flatMap(result =>
          result.products.map(product => [
            ...scope(result),
            product.productId,
            product.productCode,
            product.productName,
            ...values(product),
          ])
        ),
      ],
    },
    {
      name: "Tienda producto",
      rows: [
        [
          ...scopeHead,
          "Código tienda",
          "Tienda",
          "ID producto",
          "Código producto",
          "Producto",
          ...metricHeaders,
        ],
        ...results.flatMap(result =>
          aggregateStoreProducts(result.detail).map(row => [
            ...scope(result),
            row.branchSapId,
            row.branchName,
            row.productId,
            row.productCode,
            row.productName,
            ...values(row),
          ])
        ),
      ],
    },
    {
      name: "Detalle diario",
      rows: [
        [
          ...scopeHead,
          "Fecha",
          "Código tienda",
          "Tienda",
          "ID producto",
          "Código producto",
          "Producto",
          ...metricHeaders,
        ],
        ...results.flatMap(result =>
          result.detail.map(row => [
            ...scope(result),
            row.date,
            row.branchSapId,
            row.branchName,
            row.productId,
            row.productCode,
            row.productName,
            ...values(row),
          ])
        ),
      ],
    },
    {
      name: "Evolución diaria",
      rows: [
        [...scopeHead, "Fecha", ...metricHeaders],
        ...results.flatMap(result =>
          result.daily.map(row => [...scope(result), row.date, ...values(row)])
        ),
      ],
    },
  ];
  if (response.restrictedToStore)
    sheets.push({
      name: "Posición propia",
      rows: [
        [
          ...scopeHead,
          "Posición unidades",
          "Posición importe",
          "Tiendas participantes",
        ],
        ...results
          .filter(result => result.ownPosition)
          .map(result => [
            ...scope(result),
            result.ownPosition!.unitsRank > 0
              ? result.ownPosition!.unitsRank
              : "No calculable",
            result.ownPosition!.amountRank > 0
              ? result.ownPosition!.amountRank
              : "No calculable",
            result.ownPosition!.participatingStores,
          ]),
      ],
    });
  if (applied.comparison.enabled) {
    sheets.push({
      name: "Comparación",
      rows: [
        [
          ...scopeHead,
          "Disponible",
          "Método",
          "Desde histórico",
          "Hasta histórico",
          "Días",
          "Unidades netas históricas por día",
          "Importe neto histórico por día",
          "Explicación",
          "Productos insuficientes",
          "Diferencia unidades",
          "Diferencia importe",
          "Variación unidades %",
          "Variación importe %",
          ...metricHeaders,
        ],
        ...results.map(result => {
          const c = result.comparison;
          return [
            ...scope(result),
            c?.available ?? false,
            c ? comparisonLabels[c.method] : "No disponible",
            c?.dateFrom ?? null,
            c?.dateTo ?? null,
            c?.days ?? 0,
            c?.available && c.days > 0
              ? c.metrics.netUnits / c.days
              : "No calculable",
            c?.available && c.days > 0
              ? c.metrics.netAmount / c.days
              : "No calculable",
            c?.explanation ?? "Sin histórico disponible",
            c?.insufficientProducts.join(", ") ?? "",
            c?.available ? c.unitsDifference : "No calculable",
            c?.available ? c.amountDifference : "No calculable",
            c?.available
              ? (c.unitsPercentage ?? "No calculable")
              : "No calculable",
            c?.available
              ? (c.amountPercentage ?? "No calculable")
              : "No calculable",
            ...(c?.available
              ? values(c.metrics)
              : metricKeys.map(() => "No calculable")),
          ];
        }),
      ],
    });
    for (const dimension of ["stores", "products"] as const)
      sheets.push({
        name:
          dimension === "stores" ? "Histórico tiendas" : "Histórico productos",
        rows: [
          [...scopeHead, "Código / ID", "Nombre", ...metricHeaders],
          ...results.flatMap(result =>
            (result.comparison?.available
              ? result.comparison[dimension]
              : []
            ).map(row => [
              ...scope(result),
              "branchSapId" in row ? row.branchSapId : row.productId,
              "branchName" in row ? row.branchName : row.productName,
              ...values(row),
            ])
          ),
        ],
      });
  }
  return sheets.map(sheet => ({
    ...sheet,
    rows: sheet.rows.map(row => row.map(excelSafe)),
  }));
}
export async function downloadCampaignExcel(
  response: CampaignAnalysisResponse,
  applied: CampaignAnalysisInput
): Promise<void> {
  const XLSX = await import("xlsx");
  const workbook = XLSX.utils.book_new();
  for (const sheet of campaignExportSheets(response, applied)) {
    const worksheet = XLSX.utils.aoa_to_sheet(sheet.rows);
    worksheet["!cols"] = sheet.rows[0]?.map(() => ({ wch: 24 }));
    XLSX.utils.book_append_sheet(workbook, worksheet, sheet.name);
  }
  XLSX.writeFile(
    workbook,
    `campanas_${response.generatedAt.slice(0, 10)}.xlsx`
  );
}
