import type { CampaignMetrics, CampaignAnalysisRow, CampaignRecord, CampaignResult } from "../shared/campaigns";
import type { CampaignWindow } from "./campaignQueries";

export const METRIC_KEYS = ["grossUnits", "returnedUnits", "netUnits", "grossAmount", "returnedAmount", "netAmount", "salesLines", "returnLines", "missingReferenceLines", "malformedReferenceLines", "missingOriginalLines", "incompleteLines"] as const;
export function emptyMetrics(): CampaignMetrics {
  return { grossUnits: 0, returnedUnits: 0, netUnits: 0, grossAmount: 0, returnedAmount: 0, netAmount: 0, salesLines: 0, returnLines: 0, missingReferenceLines: 0, malformedReferenceLines: 0, missingOriginalLines: 0, incompleteLines: 0 };
}
export function addMetrics(target: CampaignMetrics, source: CampaignMetrics, factor = 1): CampaignMetrics {
  METRIC_KEYS.forEach(key => { target[key] += source[key] * factor; });
  return target;
}
export function shiftDay(value: string, offset: number): string {
  const date = new Date(`${value}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + offset);
  return date.toISOString().slice(0, 10);
}
export function dateDays(start: string, end: string): string[] {
  if (end < start) return [];
  const days: string[] = [];
  for (let day = start; day <= end; day = shiftDay(day, 1)) {
    if (days.length >= 3660) throw new Error("El intervalo supera el límite de calendario.");
    days.push(day);
  }
  return days;
}
export function weekday(day: string): number { return new Date(`${day}T00:00:00Z`).getUTCDay(); }
export function unionDates(ranges: { start: string; end: string }[]): string[] {
  const dates = new Set<string>();
  ranges.forEach(range => dateDays(range.start, range.end).forEach(day => dates.add(day)));
  return Array.from(dates).sort();
}
export function mergeWindows(windows: CampaignWindow[]): CampaignWindow[] {
  const byProduct = new Map<string, CampaignWindow[]>();
  windows.forEach(w => { const rows = byProduct.get(w.productId) || []; rows.push(w); byProduct.set(w.productId, rows); });
  const output: CampaignWindow[] = [];
  byProduct.forEach(rows => {
    rows.sort((a, b) => a.startDate.localeCompare(b.startDate) || a.endDate.localeCompare(b.endDate));
    rows.forEach(row => {
      const previous = output[output.length - 1];
      if (previous && previous.productId === row.productId && row.startDate <= shiftDay(previous.endDate, 1)) {
        if (row.endDate > previous.endDate) previous.endDate = row.endDate;
      } else output.push({ ...row });
    });
  });
  return output;
}
export function selectRows(rows: CampaignAnalysisRow[], products: Set<string>, start: string, end: string): CampaignAnalysisRow[] {
  return rows.filter(row => products.has(row.productId) && row.date >= start && row.date <= end);
}
export function summarize(rows: CampaignAnalysisRow[], dates: string[], id: number | null, name: string): CampaignResult {
  const metrics = emptyMetrics();
  const stores = new Map<string, CampaignResult["stores"][number]>();
  const products = new Map<string, CampaignResult["products"][number]>();
  const daily = new Map<string, CampaignResult["daily"][number]>();
  dates.forEach(date => daily.set(date, { ...emptyMetrics(), date }));
  rows.forEach(row => {
    addMetrics(metrics, row);
    const store = stores.get(row.branchSapId) || { ...emptyMetrics(), branchSapId: row.branchSapId, branchName: row.branchName, unitsRank: 0, amountRank: 0 };
    addMetrics(store, row); stores.set(row.branchSapId, store);
    const product = products.get(row.productId) || { ...emptyMetrics(), productId: row.productId, productName: row.productName, productCode: row.productCode };
    addMetrics(product, row); products.set(row.productId, product);
    const day = daily.get(row.date) || { ...emptyMetrics(), date: row.date };
    addMetrics(day, row); daily.set(row.date, day);
  });
  const storeRows = Array.from(stores.values());
  (["netUnits", "netAmount"] as const).forEach(metric => {
    const ordered = storeRows.slice().sort((a, b) => b[metric] - a[metric] || a.branchSapId.localeCompare(b.branchSapId));
    let rank = 0, previous: number | undefined;
    ordered.forEach((row, index) => { if (previous === undefined || row[metric] !== previous) rank = index + 1; row[metric === "netUnits" ? "unitsRank" : "amountRank"] = rank; previous = row[metric]; });
  });
  return { id, name, dateFrom: dates[0] || null, dateTo: dates[dates.length - 1] || null, days: dates.length, metrics, storesWithSales: storeRows.filter(s => s.salesLines > 0).length, dailyUnits: dates.length ? metrics.netUnits / dates.length : 0, dailyAmount: dates.length ? metrics.netAmount / dates.length : 0, comparison: null, stores: storeRows, products: Array.from(products.values()), detail: rows, daily: Array.from(daily.values()).sort((a,b) => a.date.localeCompare(b.date)), ownPosition: null };
}
export function findOverlaps(campaigns: CampaignRecord[], ranges: Map<number, { start: string; end: string; products: Set<string> }>) {
  const overlaps: { firstId: number; secondId: number; dateFrom: string; dateTo: string; productCount: number }[] = [];
  campaigns.forEach((first, index) => campaigns.slice(index + 1).forEach(second => {
    const a = ranges.get(first.id), b = ranges.get(second.id);
    if (!a || !b) return;
    const dateFrom = a.start > b.start ? a.start : b.start;
    const dateTo = a.end < b.end ? a.end : b.end;
    let productCount = 0;
    a.products.forEach(product => { if (b.products.has(product)) productCount++; });
    if (dateFrom <= dateTo && productCount) overlaps.push({ firstId: first.id, secondId: second.id, dateFrom, dateTo, productCount });
  }));
  return overlaps;
}
