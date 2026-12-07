import { z } from "zod";

export const CAMPAIGN_TYPES = ["product_offer", "active_sale"] as const;
export const CAMPAIGN_TYPE_LABELS = { product_offer: "Oferta de productos", active_sale: "Venta activa" } as const;
export const CAMPAIGN_STATUS_LABELS = { scheduled: "Programada", active: "En curso", finished: "Finalizada", cancelled: "Cancelada" } as const;
export type CampaignStatus = keyof typeof CAMPAIGN_STATUS_LABELS;
export const CAMPAIGN_PATH = "/campaigns";
export const CAMPAIGN_VIEW_ROLES = ["system_specialist", "operations_specialist", "commercial_specialist", "management_user", "cashier_coordinator", "store_user"] as const;
export function canViewCampaigns(role: string | null | undefined): boolean {
  return CAMPAIGN_VIEW_ROLES.includes(role as typeof CAMPAIGN_VIEW_ROLES[number]);
}
export function canCreateCampaigns(role: string | null | undefined): boolean {
  return canViewCampaigns(role) && role !== "store_user";
}
export function canManageCampaign(user: { id: number; role: string }, creatorId: number): boolean {
  return canCreateCampaigns(user.role) && (user.role === "system_specialist" || user.id === creatorId);
}
export function peruToday(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Lima", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
}
export function isCalendarDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}
export const campaignDateSchema = z.string().refine(isCalendarDate, "Selecciona una fecha válida.");
export const campaignDraftSchema = z.object({
  name: z.string().trim().min(1, "Escribe el nombre de la campaña.").max(255),
  type: z.enum(CAMPAIGN_TYPES),
  startDate: campaignDateSchema,
  endDate: campaignDateSchema,
  description: z.string().trim().max(5000).optional().default(""),
  productIds: z.array(z.string().uuid()).min(1, "Selecciona al menos un producto.").max(500, "Selecciona como máximo 500 productos por campaña."),
}).superRefine((value, ctx) => {
  if (value.endDate < value.startDate) ctx.addIssue({ code: "custom", path: ["endDate"], message: "La fecha final no puede ser anterior al inicio." });
  if (new Set(value.productIds).size !== value.productIds.length) ctx.addIssue({ code: "custom", path: ["productIds"], message: "No repitas productos." });
});
export type CampaignDraft = z.infer<typeof campaignDraftSchema>;
export type CampaignProduct = { id: string; name: string; code: string; sku: string; upc: string | null; active: boolean | null };
export type CampaignRecord = {
  id: number; name: string; type: typeof CAMPAIGN_TYPES[number]; startDate: string; endDate: string;
  description: string | null; createdById: number; createdByName: string; createdAt: Date;
  updatedAt: Date; cancelledAt: Date | null; cancelledById: number | null;
  cancellationReason: string | null; revision: number; status: CampaignStatus;
  productCount: number; products: CampaignProduct[];
};
export function getCampaignStatus(record: { startDate: string; endDate: string; cancelledAt?: Date | string | null }, today = peruToday()): CampaignStatus {
  return record.cancelledAt ? "cancelled" : record.startDate > today ? "scheduled" : record.endDate < today ? "finished" : "active";
}
export type CampaignAnalysisInput = {
  campaignIds: number[]; branchSapId?: string; productIds?: string[];
  dateFrom?: string; dateTo?: string; includeIgv: boolean;
  comparison: { enabled: boolean; method: "weekday_four_weeks" | "previous_period" | "custom"; dateFrom?: string; dateTo?: string };
};
export type CampaignMetrics = {
  grossUnits: number; returnedUnits: number; netUnits: number;
  grossAmount: number; returnedAmount: number; netAmount: number;
  salesLines: number; returnLines: number; missingReferenceLines: number;
  malformedReferenceLines: number; missingOriginalLines: number; incompleteLines: number;
};
export type CampaignAnalysisRow = CampaignMetrics & { date: string; branchSapId: string; branchName: string; productId: string; productName: string; productCode: string };
export type CampaignComparison = {
  available: boolean; method: "weekday_four_weeks" | "previous_period" | "custom";
  dateFrom: string; dateTo: string; days: number; metrics: CampaignMetrics;
  unitsDifference: number; amountDifference: number; unitsPercentage: number | null; amountPercentage: number | null;
  insufficientProducts: string[]; explanation: string;
  stores: (CampaignMetrics & { branchSapId: string; branchName: string })[];
  products: (CampaignMetrics & { productId: string; productName: string; productCode: string })[];
};
export type CampaignResult = {
  id: number | null; name: string; dateFrom: string | null; dateTo: string | null;
  days: number; metrics: CampaignMetrics; storesWithSales: number;
  dailyUnits: number; dailyAmount: number; comparison: CampaignComparison | null;
  stores: (CampaignMetrics & { branchSapId: string; branchName: string; unitsRank: number; amountRank: number })[];
  products: (CampaignMetrics & { productId: string; productName: string; productCode: string })[];
  detail: CampaignAnalysisRow[];
  daily: (CampaignMetrics & { date: string })[];
  ownPosition: { unitsRank: number; amountRank: number; participatingStores: number } | null;
};
export type CampaignAnalysisResponse = {
  campaigns: CampaignResult[]; combined: CampaignResult;
  overlaps: { firstId: number; secondId: number; dateFrom: string; dateTo: string; productCount: number }[];
  restrictedToStore: boolean; includeIgv: boolean; generatedAt: string; warnings: string[];
};
