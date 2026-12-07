import { TRPCError } from "@trpc/server";
import { and, count, desc, eq, gte, inArray, isNotNull, isNull, lt, lte, or, sql, type SQL } from "drizzle-orm";
import { commercialCampaigns, commercialCampaignProducts, type CommercialCampaign } from "../drizzle/schema";
import {
  canCreateCampaigns, canManageCampaign, canViewCampaigns, getCampaignStatus, peruToday,
  type CampaignDraft, type CampaignProduct, type CampaignRecord, type CampaignStatus,
} from "../shared/campaigns";
import { getDb } from "./db";
import { pool } from "./postgres";

export type CampaignActor = { id: number; role: string; name?: string | null; username?: string | null; assignedStoreCode: string | null };
export type CampaignListInput = {
  search?: string; status?: CampaignStatus; type?: CampaignDraft["type"];
  dateFrom?: string; dateTo?: string; page: number; pageSize: number;
};
type CampaignDb = NonNullable<Awaited<ReturnType<typeof getDb>>>;
type CampaignTransaction = Parameters<Parameters<CampaignDb["transaction"]>[0]>[0];
type ProductRow = { id: string; name: string | null; sku: string | number | null; int_sku: string | number | null; upc: string | number | null; is_active: boolean | null };

function requireView(actor: CampaignActor) {
  if (!canViewCampaigns(actor.role)) throw new TRPCError({ code: "FORBIDDEN", message: "No tienes acceso a campañas." });
  if (actor.role === "store_user" && !actor.assignedStoreCode) throw new TRPCError({ code: "FORBIDDEN", message: "No tienes una tienda asignada." });
}
function requireCreate(actor: CampaignActor) {
  requireView(actor);
  if (!canCreateCampaigns(actor.role)) throw new TRPCError({ code: "FORBIDDEN", message: "No puedes gestionar campañas." });
}
async function database(): Promise<CampaignDb> {
  const db = await getDb();
  if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "El módulo de campañas no está disponible." });
  return db;
}
function normalizedProductIds(ids: string[]): string[] {
  const normalized = ids.map(id => id.toLowerCase());
  if (!normalized.length || normalized.length > 500 || new Set(normalized).size !== normalized.length) {
    throw new TRPCError({ code: "BAD_REQUEST", message: "Selecciona entre 1 y 500 productos únicos." });
  }
  return normalized;
}
function toProduct(row: ProductRow): CampaignProduct {
  const sku = String(row.sku ?? "");
  return {
    id: String(row.id).toLowerCase(), name: row.name ?? "Producto sin nombre",
    code: String(row.int_sku ?? "").trim() || sku, sku,
    upc: row.upc == null ? null : String(row.upc), active: row.is_active ?? null,
  };
}
const productColumns = "p.id::text AS id, p.name, p.sku, p.int_sku, p.upc, p.is_active";

/** Única consulta SELECT parametrizada; permite productos históricos inactivos. */
async function fetchProducts(ids: string[]): Promise<Map<string, CampaignProduct>> {
  if (!ids.length) return new Map();
  const result = await pool.query<ProductRow>(
    `SELECT ${productColumns} FROM public.products p WHERE p.id = ANY($1::uuid[]) LIMIT $2`,
    [ids, ids.length],
  );
  return new Map(result.rows.map(row => {
    const product = toProduct(row);
    return [product.id, product];
  }));
}
async function validateProducts(ids: string[]): Promise<void> {
  const products = await fetchProducts(ids);
  if (ids.some(id => !products.has(id))) throw new TRPCError({ code: "BAD_REQUEST", message: "Uno o más productos seleccionados no existen en el catálogo." });
}

/** Enriquecimiento exclusivo de la página/selección; jamás descarga campañas completas. */
async function enrichCampaigns(db: CampaignDb, rows: CommercialCampaign[]): Promise<CampaignRecord[]> {
  if (!rows.length) return [];
  const selections = await db.select().from(commercialCampaignProducts)
    .where(inArray(commercialCampaignProducts.campaignId, rows.map(row => row.id)))
    .orderBy(commercialCampaignProducts.campaignId, commercialCampaignProducts.id)
    .limit(rows.length * 500 + 1);
  if (selections.length > rows.length * 500) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "La selección de productos excede el límite permitido." });
  const productIds = Array.from(new Set(selections.map(selection => selection.productId.toLowerCase())));
  const catalog = await fetchProducts(productIds);
  const byCampaign = new Map<number, CampaignProduct[]>();
  for (const selection of selections) {
    const products = byCampaign.get(selection.campaignId) ?? [];
    const id = selection.productId.toLowerCase();
    // Preserva UUIDs históricos borrados del catálogo para trazabilidad/analítica.
    products.push(catalog.get(id) ?? { id, name: "Producto no disponible en catálogo", code: "", sku: "", upc: null, active: null });
    byCampaign.set(selection.campaignId, products);
  }
  const today = peruToday();
  return rows.map(row => {
    const products = byCampaign.get(row.id) ?? [];
    if (products.length > 500) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "La selección de productos excede el límite permitido." });
    return { ...row, status: getCampaignStatus(row, today), productCount: products.length, products };
  });
}

export async function listCampaigns(input: CampaignListInput, actor: CampaignActor): Promise<{ items: CampaignRecord[]; total: number; page: number; pageSize: number }> {
  requireView(actor);
  const db = await database();
  const filters: SQL[] = [];
  if (input.search) {
    const term = `%${input.search.replace(/[!%_]/g, character => `!${character}`)}%`;
    filters.push(or(sql`${commercialCampaigns.name} LIKE ${term} ESCAPE '!'`, sql`${commercialCampaigns.description} LIKE ${term} ESCAPE '!'`)!);
  }
  if (input.type) filters.push(eq(commercialCampaigns.type, input.type));
  // Rango de campañas que se superponen con el filtro, sin restringir su duración.
  if (input.dateFrom) filters.push(gte(commercialCampaigns.endDate, input.dateFrom));
  if (input.dateTo) filters.push(lte(commercialCampaigns.startDate, input.dateTo));
  if (input.status === "cancelled") filters.push(isNotNull(commercialCampaigns.cancelledAt));
  else if (input.status) {
    const today = peruToday();
    filters.push(isNull(commercialCampaigns.cancelledAt));
    if (input.status === "scheduled") filters.push(sql`${commercialCampaigns.startDate} > ${today}`);
    else if (input.status === "finished") filters.push(lt(commercialCampaigns.endDate, today));
    else filters.push(lte(commercialCampaigns.startDate, today), gte(commercialCampaigns.endDate, today));
  }
  const where = and(...filters);
  const [rows, totals] = await Promise.all([
    db.select().from(commercialCampaigns).where(where)
      .orderBy(desc(commercialCampaigns.createdAt), desc(commercialCampaigns.id))
      .limit(input.pageSize).offset((input.page - 1) * input.pageSize),
    db.select({ total: count() }).from(commercialCampaigns).where(where),
  ]);
  return { items: await enrichCampaigns(db, rows), total: Number(totals[0]?.total ?? 0), page: input.page, pageSize: input.pageSize };
}

/** Todos los IDs analíticos en una lectura local y selecciones en una sola lectura. */
export async function getCampaignsByIds(ids: number[], actor: CampaignActor): Promise<CampaignRecord[]> {
  requireView(actor);
  if (!ids.length || ids.length > 20 || new Set(ids).size !== ids.length) throw new TRPCError({ code: "BAD_REQUEST", message: "Selecciona entre 1 y 20 campañas únicas." });
  const db = await database();
  const rows = await db.select().from(commercialCampaigns).where(inArray(commercialCampaigns.id, ids)).limit(ids.length);
  if (rows.length !== ids.length || ids.some(id => !rows.some(row => row.id === id))) throw new TRPCError({ code: "NOT_FOUND", message: "Una o más campañas no existen." });
  const records = await enrichCampaigns(db, rows);
  const byId = new Map(records.map(record => [record.id, record]));
  return ids.map(id => byId.get(id)!);
}
export async function getCampaignById(id: number, actor: CampaignActor): Promise<CampaignRecord> {
  return (await getCampaignsByIds([id], actor))[0];
}

export async function catalogCampaignProducts(input: { search: string; cursor?: number; limit: number }, actor: CampaignActor): Promise<{ items: CampaignProduct[]; hasMore: boolean }> {
  requireCreate(actor);
  const search = input.search.trim();
  const namePattern = `%${search.replace(/[!%_]/g, character => `!${character}`)}%`;
  const result = await pool.query<ProductRow>(
    `SELECT ${productColumns} FROM public.products p
     WHERE ($1 = '' OR p.int_sku::text = $1 OR p.sku::text = $1 OR p.upc::text = $1 OR p.name ILIKE $2 ESCAPE '!')
     ORDER BY CASE WHEN p.int_sku::text = $1 OR p.sku::text = $1 OR p.upc::text = $1 THEN 0 ELSE 1 END,
       LOWER(p.name) ASC NULLS LAST, p.id ASC
     LIMIT $3 OFFSET $4`,
    [search, namePattern, input.limit + 1, input.cursor ?? 0],
  );
  return { items: result.rows.slice(0, input.limit).map(toProduct), hasMore: result.rows.length > input.limit };
}

export async function listCampaignStores(actor: CampaignActor): Promise<{ sapId: string; name: string }[]> {
  requireView(actor);
  const scoped = actor.role === "store_user";
  const result = await pool.query<{ sapId: string; name: string }>(
    `SELECT DISTINCT ON (b.sap_id) b.sap_id AS "sapId", b.name
     FROM public.branches b
     WHERE b.sap_id IS NOT NULL AND BTRIM(b.sap_id) <> ''${scoped ? " AND b.sap_id = $1" : ""}
     ORDER BY b.sap_id ASC, b.name ASC NULLS LAST, b.id ASC`,
    scoped ? [actor.assignedStoreCode] : [],
  );
  return result.rows;
}

async function editableCampaign(tx: CampaignTransaction, id: number, revision: number, actor: CampaignActor): Promise<CommercialCampaign> {
  const [campaign] = await tx.select().from(commercialCampaigns).where(eq(commercialCampaigns.id, id)).limit(1);
  if (!campaign) throw new TRPCError({ code: "NOT_FOUND", message: "La campaña no existe." });
  if (!canManageCampaign(actor, campaign.createdById)) throw new TRPCError({ code: "FORBIDDEN", message: "Solo puedes gestionar tus propias campañas." });
  // También el segundo intento de cancelación es un conflicto, nunca una sobrescritura.
  if (campaign.revision !== revision || campaign.cancelledAt) throw new TRPCError({ code: "CONFLICT", message: "La campaña cambió o está cancelada. Actualiza los datos." });
  return campaign;
}
function expectAffectedRow(result: [{ affectedRows: number }, unknown]): void {
  if (result[0].affectedRows !== 1) throw new TRPCError({ code: "CONFLICT", message: "La campaña cambió. Actualiza los datos antes de continuar." });
}

export async function createCampaign(draft: CampaignDraft, actor: CampaignActor): Promise<{ id: number }> {
  requireCreate(actor);
  const productIds = normalizedProductIds(draft.productIds);
  await validateProducts(productIds);
  const db = await database();
  return db.transaction(async tx => {
    const [inserted] = await tx.insert(commercialCampaigns).values({
      name: draft.name, type: draft.type, startDate: draft.startDate, endDate: draft.endDate,
      description: draft.description, createdById: actor.id,
      createdByName: (actor.name || actor.username || "Usuario").slice(0, 255), revision: 1,
    }).$returningId();
    if (!inserted?.id) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "No se pudo crear la campaña." });
    await tx.insert(commercialCampaignProducts).values(productIds.map(productId => ({ campaignId: inserted.id, productId })));
    return { id: inserted.id };
  });
}
export async function updateCampaign(input: CampaignDraft & { id: number; revision: number }, actor: CampaignActor): Promise<{ id: number }> {
  requireCreate(actor);
  const productIds = normalizedProductIds(input.productIds);
  const db = await database();
  return db.transaction(async tx => {
    await editableCampaign(tx, input.id, input.revision, actor);
    await validateProducts(productIds);
    const result = await tx.update(commercialCampaigns).set({
      name: input.name, type: input.type, startDate: input.startDate, endDate: input.endDate,
      description: input.description, revision: sql`${commercialCampaigns.revision} + 1`, updatedAt: new Date(),
    }).where(and(eq(commercialCampaigns.id, input.id), eq(commercialCampaigns.revision, input.revision), isNull(commercialCampaigns.cancelledAt)));
    expectAffectedRow(result);
    // Solamente tras el CAS exitoso; rollback restaura todos los cambios si el INSERT falla.
    await tx.delete(commercialCampaignProducts).where(eq(commercialCampaignProducts.campaignId, input.id));
    await tx.insert(commercialCampaignProducts).values(productIds.map(productId => ({ campaignId: input.id, productId })));
    return { id: input.id };
  });
}
export async function cancelCampaign(input: { id: number; revision: number; reason: string }, actor: CampaignActor): Promise<{ id: number }> {
  requireCreate(actor);
  const db = await database();
  return db.transaction(async tx => {
    await editableCampaign(tx, input.id, input.revision, actor);
    const now = new Date();
    const result = await tx.update(commercialCampaigns).set({
      cancelledAt: now, cancelledById: actor.id, cancellationReason: input.reason,
      revision: sql`${commercialCampaigns.revision} + 1`, updatedAt: now,
    }).where(and(eq(commercialCampaigns.id, input.id), eq(commercialCampaigns.revision, input.revision), isNull(commercialCampaigns.cancelledAt)));
    expectAffectedRow(result);
    return { id: input.id };
  });
}
