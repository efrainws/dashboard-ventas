import { TRPCError } from "@trpc/server";
import { createHash } from "node:crypto";
import { cached, TTL } from "./queryCache";
import { queryWithRetry } from "./postgres";
import { canViewCampaigns, peruToday, type CampaignAnalysisInput, type CampaignAnalysisResponse, type CampaignAnalysisRow, type CampaignRecord, type CampaignResult, type CampaignComparison } from "../shared/campaigns";
import { compareMetric } from "../shared/comparisonMetrics";
import { buildCampaignSalesQuery, type CampaignWindow } from "./campaignQueries";
import { METRIC_KEYS, addMetrics, emptyMetrics, dateDays, shiftDay, weekday, mergeWindows, unionDates, selectRows, summarize, findOverlaps } from "./campaignAnalysisMath";

type Range = { start: string; end: string; products: Set<string> };
type History = { start: string; end: string; method: CampaignComparison["method"] };
type ScopeUser = { id: number; role: string; assignedStoreCode: string | null };

function scopedResult(result: CampaignResult, ownStore: string | null, filterStore: string | undefined): CampaignResult {
  const store = ownStore || (filterStore && filterStore !== "all" ? filterStore : null);
  if (!store) return result;
  const own = result.stores.find(row => row.branchSapId === store);
  const output = summarize(result.detail.filter(row => row.branchSapId === store), result.daily.map(row => row.date), result.id, result.name);
  if (ownStore) output.ownPosition = { unitsRank: own?.unitsRank || 0, amountRank: own?.amountRank || 0, participatingStores: result.stores.length };
  // Do not expose other shops' identities, metrics, ranks or denominators of their metrics.
  output.stores.forEach(row => { row.unitsRank = own?.unitsRank || 0; row.amountRank = own?.amountRank || 0; });
  return output;
}
function attachComparison(result: CampaignResult, rows: CampaignAnalysisRow[], history: History, currentDays: string[], products: Set<string>, ownStore: string | null, filterStore: string | undefined, fallback: boolean): CampaignComparison {
  let historicalRows = selectRows(rows, products, history.start, history.end);
  const store = ownStore || (filterStore && filterStore !== "all" ? filterStore : null);
  if (store) historicalRows = historicalRows.filter(row => row.branchSapId === store);
  if (history.method === "weekday_four_weeks") {
    const currentWeekdays = new Map<number, number>();
    currentDays.forEach(day => currentWeekdays.set(weekday(day), (currentWeekdays.get(weekday(day)) || 0) + 1));
    historicalRows = historicalRows.map(row => {
      const weighted = { ...row };
      const factor = (currentWeekdays.get(weekday(row.date)) || 0) / 4;
      METRIC_KEYS.forEach(key => { weighted[key] *= factor; });
      return weighted;
    });
  }
  const productsWithHistory = new Set(historicalRows.filter(row => row.salesLines > 0 || row.returnLines > 0).map(row => row.productId));
  const insufficientProducts = Array.from(products).filter(id => !productsWithHistory.has(id));
  const days = dateDays(history.start, history.end);
  const summary = summarize(historicalRows, days, null, "Histórico");
  const units = compareMetric(result.metrics.netUnits, summary.metrics.netUnits);
  const amount = compareMetric(result.metrics.netAmount, summary.metrics.netAmount);
  return { available: historicalRows.some(row => row.salesLines > 0 || row.returnLines > 0), method: history.method, dateFrom: history.start, dateTo: history.end, days: history.method === "weekday_four_weeks" ? currentDays.length : days.length, metrics: summary.metrics, unitsDifference: units.difference, amountDifference: amount.difference, unitsPercentage: units.percentage, amountPercentage: amount.percentage, insufficientProducts, stores: summary.stores, products: summary.products, explanation: history.method === "weekday_four_weeks" ? "Cada día observado se compara con el promedio de sus cuatro días equivalentes en las cuatro semanas anteriores al inicio de campaña. Los días sin registros aportan cero; la fuente no certifica cargas completas." : `${fallback ? "Se usa el período anterior por cobertura temporal insuficiente para cuatro semanas. " : ""}${history.method === "custom" ? "Fechas históricas personalizadas; los totales no se normalizan a la duración actual." : "Período inmediatamente anterior de igual duración."} Días sin registros aportan cero; no acreditan ausencia real de ventas.` };
}

/** Internal aggregate rows may contain all shops only to compute the authorized relative position.
 * Redaction happens before returning any response or export to a store user. */
export async function analyzeCampaigns(campaigns: CampaignRecord[], input: CampaignAnalysisInput, user: ScopeUser): Promise<CampaignAnalysisResponse> {
  if (!canViewCampaigns(user.role)) throw new TRPCError({ code: "FORBIDDEN" });
  const ownStore = user.role === "store_user" ? user.assignedStoreCode : null;
  if (user.role === "store_user" && !ownStore) throw new TRPCError({ code: "FORBIDDEN", message: "No tienes una tienda asignada." });
  const today = peruToday();
  const productFilter = input.productIds?.length ? new Set(input.productIds) : null;
  const ranges = new Map<number, Range>();
  const windows: CampaignWindow[] = [];
  const histories = new Map<number, History>();
  const warnings: string[] = ["Ventas observadas durante las fechas de campaña; no demuestran atribución ni causalidad.", "El neto descuenta notas de crédito BC/FC y todas las series NC del portal, incluyendo BN, usando valores absolutos. No se elimina además la venta original.", "Devoluciones y sus referencias se evalúan por la fecha de la nota de crédito, no por la fecha de la venta original."];
  campaigns.forEach(campaign => {
    const start = input.dateFrom && input.dateFrom > campaign.startDate ? input.dateFrom : campaign.startDate;
    let end = input.dateTo && input.dateTo < campaign.endDate ? input.dateTo : campaign.endDate;
    if (end > today) end = today;
    const products = new Set(campaign.products.map(p => p.id).filter(id => !productFilter || productFilter.has(id)));
    if (dateDays(start, end).length > 366) throw new TRPCError({ code: "BAD_REQUEST", message: "Limita el período observado a 366 días por campaña." });
    ranges.set(campaign.id, { start, end, products });
    if (start <= end) products.forEach(productId => windows.push({ productId, startDate: start, endDate: end }));
    if (campaign.endDate > today) warnings.push(`${campaign.name}: el período observado se corta al día actual de Lima; la vigencia futura no se incluye en promedios.`);
    if (start <= today && end === today && products.size > 0) warnings.push(`${campaign.name}: el análisis incluye el día actual de Lima, que está incompleto; los totales y promedios pueden cambiar durante el día.`);
    if (campaign.cancelledAt) warnings.push(`${campaign.name}: campaña cancelada; sus ventas observadas se conservan para consulta.`);
  });
  const selectedProducts = new Set<string>();
  ranges.forEach(range => range.products.forEach(id => selectedProducts.add(id)));
  const selectedDays = unionDates(Array.from(ranges.values()).filter(r => r.products.size > 0).map(r => ({ start: r.start, end: r.end })));
  if (selectedProducts.size > 500 || selectedDays.length > 366) throw new TRPCError({ code: "BAD_REQUEST", message: "Acota la selección a 500 productos y 366 días observados únicos. Puedes reducirla con los filtros sin truncar cifras." });
  let fallback = false;
  if (input.comparison.enabled && windows.length) {
    let method = input.comparison.method;
    if (method === "weekday_four_weeks") {
      const coverage = await cached("campaigns:source-coverage", TTL.DYNAMIC, () => queryWithRetry("SELECT MIN(doc_date)::date::text AS first_date, MAX(doc_date)::date::text AS last_date FROM public.sales_detail"));
      const first = coverage.rows[0]?.first_date as string | null;
      const last = coverage.rows[0]?.last_date as string | null;
      fallback = campaigns.some(c => { const r = ranges.get(c.id)!; return r.products.size > 0 && r.start <= r.end && (!first || !last || first > shiftDay(c.startDate, -28) || last < shiftDay(c.startDate, -1)); });
      if (fallback) { method = "previous_period"; warnings.push("Cobertura temporal insuficiente para las cuatro semanas de alguna campaña: se aplica período anterior a toda la selección para mantener un método común."); }
    }
    campaigns.forEach(c => {
      const r = ranges.get(c.id)!;
      const duration = dateDays(r.start, r.end).length;
      if (!duration || !r.products.size) return;
      let start: string, end: string;
      if (method === "custom") {
        start = input.comparison.dateFrom!; end = input.comparison.dateTo!;
        if (!start || !end || start > end || end >= r.start || dateDays(start, end).length > 366) throw new TRPCError({ code: "BAD_REQUEST", message: "El histórico personalizado debe ser anterior al período observado y abarcar hasta 366 días." });
      } else if (method === "weekday_four_weeks") { start = shiftDay(c.startDate, -28); end = shiftDay(c.startDate, -1); }
      else { end = shiftDay(r.start, -1); start = shiftDay(r.start, -duration); }
      histories.set(c.id, { start, end, method });
      r.products.forEach(productId => windows.push({ productId, startDate: start, endDate: end }));
    });
  }
  let rows: CampaignAnalysisRow[] = [];
  if (windows.length) {
    const query = buildCampaignSalesQuery(mergeWindows(windows), input.includeIgv, "portal");
    const key = `campaigns:aggregate:${createHash("sha256").update(JSON.stringify(query.params)).digest("hex")}:${input.includeIgv}`;
    const [data, branches] = await Promise.all([
      cached(key, TTL.DYNAMIC, () => queryWithRetry(query.query, query.params)),
      cached("campaigns:branches", TTL.STATIC, () => queryWithRetry("SELECT DISTINCT ON (sap_id) sap_id, name FROM public.branches WHERE sap_id IS NOT NULL ORDER BY sap_id, is_active DESC NULLS LAST, id")),
    ]);
    if (data.rows.length > 50000) throw new TRPCError({ code: "BAD_REQUEST", message: "El detalle supera 50 000 grupos diarios. Reduce campañas, productos o fechas para analizar sin truncar resultados." });
    const branchMap = new Map(branches.rows.map(b => [String(b.sap_id), String(b.name || "Tienda sin equivalencia")] as [string,string]));
    const productMap = new Map(campaigns.flatMap(c => c.products).map(p => [p.id, p] as const));
    rows = data.rows.map(raw => {
      const metrics = {} as CampaignAnalysisRow;
      METRIC_KEYS.forEach(key => { metrics[key] = Number(raw[key] || 0); });
      const product = productMap.get(String(raw.productId));
      return { ...metrics, date: String(raw.date), branchSapId: String(raw.branchSapId), branchName: branchMap.get(String(raw.branchSapId)) || "Tienda sin equivalencia", productId: String(raw.productId), productName: product?.name || "Producto sin catálogo", productCode: product?.code || "" };
    });
  }
  const results = campaigns.map(campaign => {
    const r = ranges.get(campaign.id)!;
    const dates = dateDays(r.start, r.end);
    const global = summarize(selectRows(rows, r.products, r.start, r.end), dates, campaign.id, campaign.name);
    const result = scopedResult(global, ownStore, input.branchSapId);
    const history = histories.get(campaign.id);
    if (history) result.comparison = attachComparison(result, rows, history, dates, r.products, ownStore, input.branchSapId, fallback);
    return result;
  });
  const currentRows = rows.filter(row => campaigns.some(c => { const r = ranges.get(c.id)!; return r.products.has(row.productId) && row.date >= r.start && row.date <= r.end; }));
  const currentDates = selectedDays;
  const combined = scopedResult(summarize(currentRows, currentDates, null, "Total conjunto sin duplicación"), ownStore, input.branchSapId);
  const historicalQuality = emptyMetrics();
  if (histories.size) {
    const method = Array.from(histories.values())[0].method;
    const store = ownStore || (input.branchSapId && input.branchSapId !== "all" ? input.branchSapId : null);
    let historyRows = rows.filter(row => (!store || row.branchSapId === store) && campaigns.some(c => { const r = ranges.get(c.id)!; const h = histories.get(c.id); return h && r.products.has(row.productId) && row.date >= h.start && row.date <= h.end; }));
    historyRows.forEach(row => addMetrics(historicalQuality, row));
    if (method === "weekday_four_weeks" && historyRows.length) {
      // Each product/current-day contributes once. If overlapping campaigns have
      // different baseline windows, use the average of their compatible baselines.
      const weights = new Map<string, number>();
      const productIds = new Set(historyRows.map(row => row.productId));
      const currentWeekdays = currentDates.map(day => ({ day, dow: weekday(day) }));
      const baselineDays = new Map<number, string[][]>();
      histories.forEach((history, id) => {
        const groups: string[][] = Array.from({ length: 7 }, () => []);
        dateDays(history.start, history.end).forEach(day => groups[weekday(day)].push(day));
        baselineDays.set(id, groups);
      });
      productIds.forEach(productId => {
        const candidates = campaigns.filter(c => histories.has(c.id) && ranges.get(c.id)!.products.has(productId)).map(c => ({
          range: ranges.get(c.id)!, baseline: baselineDays.get(c.id)!, shares: Array.from({ length: 7 }, () => 0),
        }));
        currentWeekdays.forEach(({ day, dow }) => {
          const eligible = candidates.filter(c => day >= c.range.start && day <= c.range.end);
          if (eligible.length) eligible.forEach(c => { c.shares[dow] += 1 / eligible.length; });
        });
        candidates.forEach(c => c.baseline.forEach((dates, dow) => dates.forEach(date => {
          const key = `${productId}:${date}`;
          weights.set(key, (weights.get(key) || 0) + c.shares[dow] / 4);
        })));
      });
      historyRows = historyRows.map(row => { const weighted = { ...row }; const factor = weights.get(`${row.productId}:${row.date}`) || 0; METRIC_KEYS.forEach(key => { weighted[key] *= factor; }); return weighted; });
    }
    const dates = unionDates(Array.from(histories.values()).map(h => ({ start: h.start, end: h.end })));
    const summary = summarize(historyRows, dates, null, "Histórico conjunto");
    const units = compareMetric(combined.metrics.netUnits, summary.metrics.netUnits), amount = compareMetric(combined.metrics.netAmount, summary.metrics.netAmount);
    const withHistory = new Set(historyRows.filter(r => r.salesLines > 0 || r.returnLines > 0).map(r => r.productId));
    const allProducts = new Set<string>(); ranges.forEach((r, id) => { if (histories.has(id)) r.products.forEach(productId => allProducts.add(productId)); });
    combined.comparison = { available: historyRows.some(r => r.salesLines > 0 || r.returnLines > 0), method, dateFrom: dates[0], dateTo: dates[dates.length-1], days: method === "weekday_four_weeks" ? currentDates.length : dates.length, metrics: summary.metrics, unitsDifference: units.difference, amountDifference: amount.difference, unitsPercentage: units.percentage, amountPercentage: amount.percentage, insufficientProducts: Array.from(allProducts).filter(id => !withHistory.has(id)), stores: summary.stores, products: summary.products, explanation: method === "weekday_four_weeks" ? "Histórico equivalente por producto/día, contado una vez. Cuando se solapan campañas con ventanas históricas diferentes, se promedian sus bases para ese producto/día; no se suman dos veces. Las fechas indicadas abarcan todas las bases, no necesariamente un intervalo continuo." : "Unión de los días/productos históricos de las campañas, sin duplicar registros. Los promedios usan días únicos, no los huecos entre intervalos." };
  }
  const overlaps = findOverlaps(campaigns, ranges);
  if (overlaps.length) warnings.push("Hay campañas con fechas/productos solapados: los resultados individuales pueden compartir ventas; el total conjunto cuenta cada línea una sola vez.");
  const m = combined.metrics;
  if (m.missingReferenceLines) warnings.push(`${m.missingReferenceLines} líneas NC no tienen nc_reference; permanecen descontadas del neto.`);
  if (m.malformedReferenceLines) warnings.push(`${m.malformedReferenceLines} líneas NC tienen una referencia distinta de Serie-Número; permanecen descontadas del neto.`);
  if (m.missingOriginalLines) warnings.push(`${m.missingOriginalLines} líneas NC apuntan a una transacción original no cargada. El neto puede quedar reducido porque falta esa venta en la fuente.`);
  if (m.incompleteLines) warnings.push(`${m.incompleteLines} líneas tienen cantidad, monto o cabecera incompletos; los valores nulos aportan cero.`);
  if (historicalQuality.missingReferenceLines) warnings.push(`Histórico: ${historicalQuality.missingReferenceLines} líneas NC no tienen nc_reference; permanecen descontadas de la base comparativa.`);
  if (historicalQuality.malformedReferenceLines) warnings.push(`Histórico: ${historicalQuality.malformedReferenceLines} líneas NC tienen una referencia mal formada; permanecen descontadas de la base comparativa.`);
  if (historicalQuality.missingOriginalLines) warnings.push(`Histórico: ${historicalQuality.missingOriginalLines} líneas NC apuntan a una transacción original no cargada; esto puede reducir la base y afectar las variaciones.`);
  if (historicalQuality.incompleteLines) warnings.push(`Histórico: ${historicalQuality.incompleteLines} líneas tienen datos incompletos; los valores nulos aportan cero.`);
  if (combined.detail.some(r => r.branchName === "Tienda sin equivalencia")) warnings.push("Hay líneas sin una equivalencia de tienda; no se atribuyen a una tienda conocida.");
  if (combined.comparison?.insufficientProducts.length) warnings.push("Hay productos sin ventas históricas en la base seleccionada. Ausencia de registros no permite distinguir cero real de carga incompleta; base cero se muestra como No calculable.");
  return { campaigns: results, combined, overlaps, restrictedToStore: !!ownStore, includeIgv: input.includeIgv, generatedAt: new Date().toISOString(), warnings: Array.from(new Set(warnings)) };
}
