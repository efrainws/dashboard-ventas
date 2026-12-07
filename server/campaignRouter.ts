import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { protectedProcedure, router } from "./_core/trpc";
import {
  CAMPAIGN_TYPES, campaignDateSchema, campaignDraftSchema, canCreateCampaigns, canViewCampaigns,
  type CampaignAnalysisInput, type CampaignRecord,
} from "../shared/campaigns";
import {
  cancelCampaign, catalogCampaignProducts, createCampaign, getCampaignById,
  getCampaignsByIds, listCampaigns, listCampaignStores, updateCampaign,
} from "./campaignRepository";
import { analyzeCampaigns } from "./campaignAnalysis";

const positiveId = z.number().int().positive().max(2147483647);
function validateDatePair(value: { dateFrom?: string; dateTo?: string }, ctx: z.RefinementCtx, bounded: boolean) {
  if (!!value.dateFrom !== !!value.dateTo) {
    ctx.addIssue({ code: "custom", path: [value.dateFrom ? "dateTo" : "dateFrom"], message: "Indica ambas fechas del período." });
  }
  if (value.dateFrom && value.dateTo) {
    if (value.dateFrom > value.dateTo) ctx.addIssue({ code: "custom", path: ["dateTo"], message: "La fecha final no puede ser anterior al inicio." });
    else if (bounded && inclusiveDays(value.dateFrom, value.dateTo) > 366) ctx.addIssue({ code: "custom", path: ["dateTo"], message: "El análisis admite como máximo 366 días por período." });
  }
}
function inclusiveDays(from: string, to: string): number {
  return (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000 + 1;
}
export const campaignListSchema = z.object({
  search: z.string().trim().max(255).optional(),
  status: z.enum(["scheduled", "active", "finished", "cancelled"]).optional(),
  type: z.enum(CAMPAIGN_TYPES).optional(),
  dateFrom: campaignDateSchema.optional(), dateTo: campaignDateSchema.optional(),
  page: positiveId.default(1), pageSize: z.number().int().min(1).max(100).default(25),
}).superRefine((value, ctx) => {
  // Listado acepta límites abiertos; el análisis requiere pares completos.
  if (value.dateFrom && value.dateTo && value.dateFrom > value.dateTo) ctx.addIssue({ code: "custom", path: ["dateTo"], message: "La fecha final no puede ser anterior al inicio." });
}).default({ page: 1, pageSize: 25 });
const comparisonSchema = z.object({
  enabled: z.boolean().default(false),
  method: z.enum(["weekday_four_weeks", "previous_period", "custom"]).default("weekday_four_weeks"),
  dateFrom: campaignDateSchema.optional(), dateTo: campaignDateSchema.optional(),
}).superRefine((value, ctx) => {
  validateDatePair(value, ctx, true);
  if (value.enabled && value.method === "custom" && (!value.dateFrom || !value.dateTo)) ctx.addIssue({ code: "custom", path: ["dateFrom"], message: "La comparación personalizada requiere ambas fechas." });
}).default({ enabled: false, method: "weekday_four_weeks" });
export const campaignAnalysisSchema = z.object({
  campaignIds: z.array(positiveId).min(1).max(20),
  branchSapId: z.string().trim().min(1).max(32).optional(),
  productIds: z.array(z.string().uuid()).min(1).max(500).optional(),
  dateFrom: campaignDateSchema.optional(), dateTo: campaignDateSchema.optional(),
  includeIgv: z.boolean().default(true), comparison: comparisonSchema,
}).superRefine((value, ctx) => {
  validateDatePair(value, ctx, true);
  if (new Set(value.campaignIds).size !== value.campaignIds.length) ctx.addIssue({ code: "custom", path: ["campaignIds"], message: "No repitas campañas." });
  if (value.productIds && new Set(value.productIds.map(id => id.toLowerCase())).size !== value.productIds.length) ctx.addIssue({ code: "custom", path: ["productIds"], message: "No repitas productos." });
});
const updateSchema = campaignDraftSchema.safeExtend({ id: positiveId, revision: positiveId });

/** Defensa local para cada endpoint; no hereda el scope genérico de ventas. */
const campaignReadProcedure = protectedProcedure.use(({ ctx, next }) => {
  if (!canViewCampaigns(ctx.user.role)) throw new TRPCError({ code: "FORBIDDEN", message: "No tienes acceso a campañas." });
  if (ctx.user.role === "store_user" && !ctx.user.assignedStoreCode) throw new TRPCError({ code: "FORBIDDEN", message: "No tienes una tienda asignada." });
  return next({ ctx });
});
const campaignWriteProcedure = campaignReadProcedure.use(({ ctx, next }) => {
  if (!canCreateCampaigns(ctx.user.role)) throw new TRPCError({ code: "FORBIDDEN", message: "No puedes gestionar campañas." });
  return next({ ctx });
});
async function safe<T>(operation: () => Promise<T>): Promise<T> {
  try { return await operation(); }
  catch (error) {
    if (error instanceof TRPCError && ["BAD_REQUEST", "UNAUTHORIZED", "FORBIDDEN", "NOT_FOUND", "CONFLICT"].includes(error.code)) throw error;
    // No enviar causas, SQL ni datos de conexión al cliente.
    throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "No se pudo completar la operación de campañas." });
  }
}
function validateAnalysisSelection(campaigns: CampaignRecord[], input: CampaignAnalysisInput) {
  for (const campaign of campaigns) {
    const from = input.dateFrom && input.dateFrom > campaign.startDate ? input.dateFrom : campaign.startDate;
    const to = input.dateTo && input.dateTo < campaign.endDate ? input.dateTo : campaign.endDate;
    if (from <= to && inclusiveDays(from, to) > 366) throw new TRPCError({ code: "BAD_REQUEST", message: "Acota el análisis a un máximo de 366 días por campaña." });
  }
  if (input.productIds) {
    const available = new Set(campaigns.flatMap(campaign => campaign.products.map(product => product.id.toLowerCase())));
    if (input.productIds.some(id => !available.has(id.toLowerCase()))) throw new TRPCError({ code: "BAD_REQUEST", message: "Los productos del análisis deben pertenecer a las campañas seleccionadas." });
  }
}

export const campaignsRouter = router({
  list: campaignReadProcedure.input(campaignListSchema).query(({ input, ctx }) => safe(() => listCampaigns(input, ctx.user))),
  getById: campaignReadProcedure.input(z.object({ id: positiveId })).query(({ input, ctx }) => safe(() => getCampaignById(input.id, ctx.user))),
  catalog: campaignWriteProcedure.input(z.object({
    search: z.string().trim().max(255), cursor: z.number().int().min(0).max(1_000_000).optional(),
    limit: z.number().int().min(1).max(50).default(25),
  })).query(({ input, ctx }) => safe(() => catalogCampaignProducts(input, ctx.user))),
  stores: campaignReadProcedure.query(({ ctx }) => safe(() => listCampaignStores(ctx.user))),
  create: campaignWriteProcedure.input(campaignDraftSchema).mutation(({ input, ctx }) => safe(() => createCampaign(input, ctx.user))),
  update: campaignWriteProcedure.input(updateSchema).mutation(({ input, ctx }) => safe(() => updateCampaign(input, ctx.user))),
  cancel: campaignWriteProcedure.input(z.object({ id: positiveId, revision: positiveId, reason: z.string().trim().min(1).max(1000) }))
    .mutation(({ input, ctx }) => safe(() => cancelCampaign(input, ctx.user))),
  analyze: campaignReadProcedure.input(campaignAnalysisSchema).query(({ input, ctx }) => safe(async () => {
    const campaigns = await getCampaignsByIds(input.campaignIds, ctx.user);
    validateAnalysisSelection(campaigns, input);
    return analyzeCampaigns(campaigns, {
      ...input, productIds: input.productIds?.map(id => id.toLowerCase()),
      // No existe ningún scope de tienda que pueda sobrescribir la sesión.
      branchSapId: ctx.user.role === "store_user" ? ctx.user.assignedStoreCode! : input.branchSapId,
    }, ctx.user);
  })),
});

// Alias singular para permitir integración sin acoplar el nombre del módulo.
export const campaignRouter = campaignsRouter;
