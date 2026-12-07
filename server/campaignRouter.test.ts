import { beforeEach, describe, expect, it, vi } from "vitest";
import { TRPCError } from "@trpc/server";
import { getTableName, type SQL } from "drizzle-orm";
import { getTableConfig, MySqlDialect } from "drizzle-orm/mysql-core";
import { drizzle } from "drizzle-orm/mysql2";
import type { TrpcContext } from "./_core/context";
import { router } from "./_core/trpc";
import { campaignRouter } from "./campaignRouter";
import { commercialCampaigns, commercialCampaignProducts, type CommercialCampaign } from "../drizzle/schema";
import { getCampaignStatus, type CampaignDraft } from "../shared/campaigns";

// Reemplazos COMPLETOS antes de cargar cualquier código: ni pool ni getDb reales.
const mocks = vi.hoisted(() => ({ getDb: vi.fn(), pg: vi.fn(), analyze: vi.fn() }));
vi.mock("./db", () => ({ getDb: mocks.getDb }));
vi.mock("./postgres", () => ({ pool: { query: mocks.pg }, queryWithRetry: mocks.pg }));
vi.mock("./campaignAnalysis", () => ({ analyzeCampaigns: mocks.analyze }));
// Aísla solamente el allowlist global que integra el padre, manteniendo auth real
// y TODAS las validaciones/middleware de campañas de producción.
vi.mock("../shared/roleAccess", async importOriginal => {
  const actual = await importOriginal<typeof import("../shared/roleAccess")>();
  return {
    ...actual,
    canCashierCoordinatorCallProcedure: (path: string, type: string) =>
      (type === "query" && ["campaigns.list", "campaigns.getById", "campaigns.catalog", "campaigns.stores", "campaigns.analyze"].includes(path)) ||
      (type === "mutation" && ["campaigns.create", "campaigns.update", "campaigns.cancel"].includes(path)) ||
      actual.canCashierCoordinatorCallProcedure(path, type),
  };
});

const app = router({ campaigns: campaignRouter });
const dialect = new MySqlDialect();
const sqlOnlyDb = drizzle.mock(); // Solo construcción SQL; jamás se ejecuta este handle.
const PRODUCT_A = "f51ff5db-d8e0-47a3-8057-e85f0ae62fa4";
const PRODUCT_B = "bc20be58-3ad4-47c3-bebf-cae8607d99ce";
const draft: CampaignDraft = { name: "Campaña verano", type: "product_offer", startDate: "2026-01-01", endDate: "2026-01-10", description: "Oferta", productIds: [PRODUCT_A] };
function campaign(overrides: Partial<CommercialCampaign> = {}): CommercialCampaign {
  return {
    id: 42, name: draft.name, type: draft.type, startDate: draft.startDate, endDate: draft.endDate,
    description: draft.description, createdById: 7, createdByName: "Creadora original",
    createdAt: new Date("2026-01-01T10:00:00Z"), updatedAt: new Date("2026-01-01T10:00:00Z"),
    cancelledAt: null, cancelledById: null, cancellationReason: null, revision: 1, ...overrides,
  };
}
function product(id = PRODUCT_A, overrides: Record<string, unknown> = {}) {
  return { id, name: "Producto prueba", sku: "SKU-10", int_sku: "100", upc: "7890", is_active: false, ...overrides };
}
function caller(role = "system_specialist", id = 7, assignedStoreCode: string | null = "FF01") {
  return app.createCaller({
    user: { id, role, name: "Actor sesión", username: "actor", assignedStoreCode, assignedSupplierId: null } as TrpcContext["user"],
    req: {} as TrpcContext["req"], res: {} as TrpcContext["res"],
  }).campaigns;
}
type SelectRecord = { table: string; fields?: Record<string, unknown>; where?: SQL; limit?: number; offset?: number; sql: () => { sql: string; params: unknown[] } };
type WriteRecord = { kind: string; table: string; values?: unknown; where?: SQL };
function mockDatabase(options: {
  rows?: CommercialCampaign[]; selections?: { id: number; campaignId: number; productId: string }[];
  total?: number | string; affectedRows?: number; failProducts?: boolean;
} = {}) {
  const rows = options.rows ?? [campaign()];
  const selections = options.selections ?? [{ id: 1, campaignId: 42, productId: PRODUCT_A }];
  const queries: SelectRecord[] = [];
  const writes: WriteRecord[] = [];
  const committed: WriteRecord[] = [];
  const events: string[] = [];
  const handle: any = {};
  handle.select = vi.fn((fields?: Record<string, unknown>) => ({
    from: vi.fn((table: any) => {
      const tableName = getTableName(table);
      let builder: any = (fields ? sqlOnlyDb.select(fields as any) : sqlOnlyDb.select()).from(table).$dynamic();
      const record: SelectRecord = { table: tableName, fields, sql: () => builder.toSQL() };
      queries.push(record);
      const result = fields?.total ? [{ total: options.total ?? rows.length }]
        : tableName === "commercial_campaign_products" ? selections : rows;
      const chain = {
        where: vi.fn((where: SQL | undefined) => { record.where = where; builder = builder.where(where); return chain; }),
        orderBy: vi.fn((...orders: any[]) => { builder = builder.orderBy(...orders); return chain; }),
        limit: vi.fn((limit: number) => { record.limit = limit; builder = builder.limit(limit); return chain; }),
        offset: vi.fn((offset: number) => { record.offset = offset; builder = builder.offset(offset); return chain; }),
        then: (resolve: any, reject: any) => { events.push(fields?.total ? "count" : tableName === "commercial_campaign_products" ? "selections" : "campaigns"); return Promise.resolve(result).then(resolve, reject); },
      };
      return chain;
    }),
  }));
  handle.insert = vi.fn((table: any) => ({
    values: vi.fn((values: unknown) => {
      const record = { kind: "insert", table: getTableName(table), values };
      const response = () => {
        events.push(`insert:${record.table}`);
        writes.push(record);
        return options.failProducts && record.table === "commercial_campaign_products"
          ? Promise.reject(new Error("mock product insert failure SQL secret")) : Promise.resolve([{ insertId: 42 }]);
      };
      return { $returningId: async () => { await response(); return [{ id: 42 }]; }, then: (resolve: any, reject: any) => response().then(resolve, reject) };
    }),
  }));
  handle.update = vi.fn((table: any) => ({
    set: vi.fn((values: unknown) => ({ where: vi.fn(async (where: SQL) => {
      events.push("update"); writes.push({ kind: "update", table: getTableName(table), values, where });
      return [{ affectedRows: options.affectedRows ?? 1 }, []];
    }) })),
  }));
  handle.delete = vi.fn((table: any) => ({ where: vi.fn(async (where: SQL) => {
    events.push("delete"); writes.push({ kind: "delete", table: getTableName(table), where }); return [{ affectedRows: 1 }, []];
  }) }));
  handle.transaction = vi.fn(async (operation: (tx: any) => Promise<unknown>) => {
    events.push("begin"); const start = writes.length;
    try { const result = await operation(handle); committed.push(...writes.slice(start)); events.push("commit"); return result; }
    catch (error) { events.push("rollback"); throw error; }
  });
  mocks.getDb.mockResolvedValue(handle);
  return { handle, queries, writes, committed, events };
}
beforeEach(() => {
  vi.resetAllMocks();
  mocks.pg.mockImplementation(async (query: string) => {
    if (!/^\s*SELECT\b/i.test(query)) throw new Error("PostgreSQL debe ser solo lectura");
    return { rows: /public\.products/.test(query) ? [product()] : [] };
  });
  mocks.analyze.mockResolvedValue({ campaigns: [], restrictedToStore: false, includeIgv: true, warnings: [], generatedAt: "2026-01-01" });
  mockDatabase();
});

const allowedRoles = ["system_specialist", "operations_specialist", "commercial_specialist", "management_user", "cashier_coordinator", "store_user"];
const creators = allowedRoles.filter(role => role !== "store_user");
const forbiddenRoles = ["cst_user", "supplier_user", "own_brand_user", "admin", "unknown"];
const requests = [
  (rpc: ReturnType<typeof caller>) => rpc.list(), (rpc: ReturnType<typeof caller>) => rpc.getById({ id: 42 }),
  (rpc: ReturnType<typeof caller>) => rpc.catalog({ search: "" }), (rpc: ReturnType<typeof caller>) => rpc.stores(),
  (rpc: ReturnType<typeof caller>) => rpc.create(draft), (rpc: ReturnType<typeof caller>) => rpc.update({ ...draft, id: 42, revision: 1 }),
  (rpc: ReturnType<typeof caller>) => rpc.cancel({ id: 42, revision: 1, reason: "Cancelación" }),
  (rpc: ReturnType<typeof caller>) => rpc.analyze({ campaignIds: [42] }),
];

describe("campañas — matriz de permisos y sesión", () => {
  it("no permite ninguna operación sin sesión", async () => {
    const rpc = app.createCaller({ user: null, req: {} as any, res: {} as any }).campaigns;
    for (const request of requests) await expect(request(rpc)).rejects.toMatchObject({ code: "UNAUTHORIZED" });
    expect(mocks.getDb).not.toHaveBeenCalled(); expect(mocks.pg).not.toHaveBeenCalled();
  });
  it.each(forbiddenRoles)("%s no accede a ningún endpoint", async role => {
    for (const request of requests) await expect(request(caller(role))).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(mocks.getDb).not.toHaveBeenCalled(); expect(mocks.pg).not.toHaveBeenCalled(); expect(mocks.analyze).not.toHaveBeenCalled();
  });
  it.each(allowedRoles)("%s puede consultar y analizar campañas de otro autor", async role => {
    mockDatabase({ rows: [campaign({ createdById: 999 })] });
    expect(await caller(role).list()).toMatchObject({ total: 1, page: 1, pageSize: 25 });
    expect(await caller(role).getById({ id: 42 })).toMatchObject({ id: 42, createdById: 999 });
    await caller(role).analyze({ campaignIds: [42] }); expect(mocks.analyze).toHaveBeenCalledTimes(1);
  });
  it.each(creators)("%s crea con autor y nombre exclusivamente de sesión", async role => {
    const db = mockDatabase();
    expect(await caller(role).create({ ...draft, createdById: 999, createdByName: "Forjado" } as any)).toEqual({ id: 42 });
    expect(db.writes[0]).toMatchObject({ values: { createdById: 7, createdByName: "Actor sesión", revision: 1 } });
    expect(db.events).toEqual(["begin", "insert:commercial_campaigns", "insert:commercial_campaign_products", "commit"]);
    expect(mocks.pg).toHaveBeenCalledTimes(1);
  });
  it.each(creators)("%s edita y cancela propias", async role => {
    expect(await caller(role).update({ ...draft, id: 42, revision: 1 })).toEqual({ id: 42 });
    expect(await caller(role).cancel({ id: 42, revision: 1, reason: "Cancelación" })).toEqual({ id: 42 });
  });
  it.each(creators.filter(role => role !== "system_specialist"))("%s no edita ni cancela ajenas", async role => {
    const db = mockDatabase({ rows: [campaign({ createdById: 999 })] });
    await expect(caller(role).update({ ...draft, id: 42, revision: 1 })).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(caller(role).cancel({ id: 42, revision: 1, reason: "No" })).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(db.writes).toEqual([]); expect(mocks.pg).not.toHaveBeenCalled();
  });
  it("Sistemas administra cualquier autor sin cambiar snapshot", async () => {
    const db = mockDatabase({ rows: [campaign({ createdById: 999 })] });
    await caller().update({ ...draft, id: 42, revision: 1 });
    await caller().cancel({ id: 42, revision: 1, reason: "Sistemas cancela" });
    const sets = db.writes.filter(write => write.kind === "update").map(write => write.values);
    expect(sets[0]).not.toHaveProperty("createdById"); expect(sets[0]).not.toHaveProperty("createdByName");
    expect(sets[1]).toMatchObject({ cancelledById: 7 });
  });
  it("Tienda no muta ni consulta catálogo de creación", async () => {
    const rpc = caller("store_user");
    for (const request of [requests[2], requests[4], requests[5], requests[6]]) await expect(request(rpc)).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(mocks.getDb).not.toHaveBeenCalled(); expect(mocks.pg).not.toHaveBeenCalled();
  });
  it("Tienda sin asignación falla cerrada en todas las lecturas", async () => {
    for (const request of requests) await expect(request(caller("store_user", 7, null))).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(mocks.getDb).not.toHaveBeenCalled(); expect(mocks.pg).not.toHaveBeenCalled();
  });
});

describe("campañas — listado y selección SQL bounded", () => {
  it("paginación y COUNT comparten filtros y enriquecen solo IDs de página", async () => {
    const row = campaign({ id: 44 });
    const db = mockDatabase({ rows: [row], selections: [{ id: 1, campaignId: 44, productId: PRODUCT_A }], total: "91" });
    const result = await caller().list({ page: 3, pageSize: 10, search: " Oferta%_ ", type: "active_sale", status: "active", dateFrom: "2026-01-01", dateTo: "2026-02-01" });
    expect(result).toMatchObject({ total: 91, page: 3, pageSize: 10, items: [{ id: 44, productCount: 1, products: [{ code: "100", sku: "SKU-10", active: false }] }] });
    const [page, count, selections] = db.queries;
    expect(page.limit).toBe(10); expect(page.offset).toBe(20); expect(page.where).toBe(count.where);
    expect(count.sql().sql).toMatch(/^select count\(\*\)/); expect(count.limit).toBeUndefined(); expect(count.offset).toBeUndefined();
    expect(page.sql().sql).toContain("order by `commercial_campaigns`.`created_at` desc, `commercial_campaigns`.`id` desc limit ? offset ?");
    expect(page.sql().params).toContain("%Oferta!%!_%"); expect(page.sql().params).toContain("active_sale");
    expect(selections.sql().params).toEqual([44, 501]);
    expect(mocks.pg).toHaveBeenCalledWith(expect.stringContaining("ANY($1::uuid[])"), [[PRODUCT_A], 1]);
    expect(db.writes).toEqual([]);
  });
  it.each(["scheduled", "active", "finished", "cancelled"] as const)("status %s se filtra en SQL y deriva con día Perú", async status => {
    const db = mockDatabase({ rows: [campaign({ cancelledAt: status === "cancelled" ? new Date() : null })] });
    const result = await caller().list({ status });
    expect(result.items[0].status).toBe(getCampaignStatus(campaign({ cancelledAt: status === "cancelled" ? new Date() : null })));
    const where = dialect.sqlToQuery(db.queries[0].where!);
    expect(where.sql).toContain(status === "cancelled" ? "is not null" : "is null");
    if (status === "scheduled") expect(where.sql).toContain("start_date` >");
    if (status === "finished") expect(where.sql).toContain("end_date` <");
    if (status === "active") { expect(where.sql).toContain("start_date` <="); expect(where.sql).toContain("end_date` >="); }
  });
  it("página vacía conserva total y no consulta selección/catálogo", async () => {
    const db = mockDatabase({ rows: [], total: 55 });
    expect(await caller().list({ page: 100 })).toEqual({ items: [], total: 55, page: 100, pageSize: 25 });
    expect(db.queries).toHaveLength(2); expect(mocks.pg).not.toHaveBeenCalled();
  });
  it("selección analítica carga IDs en lote y preserva orden solicitado", async () => {
    const db = mockDatabase({ rows: [campaign({ id: 10 }), campaign({ id: 42 })], selections: [
      { id: 1, campaignId: 10, productId: PRODUCT_A }, { id: 2, campaignId: 42, productId: PRODUCT_A },
    ] });
    await caller().analyze({ campaignIds: [42, 10] });
    expect(db.queries).toHaveLength(2); expect(db.queries[0].sql().params).toEqual([42, 10, 2]);
    expect(db.queries[1].limit).toBe(1001); expect(mocks.pg).toHaveBeenCalledTimes(1);
    expect(mocks.analyze.mock.calls[0][0].map((row: any) => row.id)).toEqual([42, 10]);
  });
  it("IDs faltantes impiden analítica sin consultar productos", async () => {
    const db = mockDatabase();
    await expect(caller().analyze({ campaignIds: [42, 43] })).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect(db.queries).toHaveLength(1); expect(mocks.pg).not.toHaveBeenCalled(); expect(mocks.analyze).not.toHaveBeenCalled();
  });
  it("getById inexistente devuelve NOT_FOUND", async () => {
    mockDatabase({ rows: [] }); await expect(caller().getById({ id: 99 })).rejects.toMatchObject({ code: "NOT_FOUND" });
  });
  it("UUID histórico borrado mantiene selección y contador", async () => {
    mocks.pg.mockResolvedValue({ rows: [] });
    expect(await caller().getById({ id: 42 })).toMatchObject({ productCount: 1, products: [{ id: PRODUCT_A, active: null }] });
  });
});

describe("campañas — catálogo/tiendas de SOLO LECTURA", () => {
  it("catálogo exact codes + nombre ILIKE parametrizado y límite+1", async () => {
    mocks.pg.mockResolvedValue({ rows: [product(), product(PRODUCT_B, { int_sku: null, sku: "FALLBACK", upc: null })] });
    expect(await caller("commercial_specialist").catalog({ search: " O'Brian%_ ", cursor: 50, limit: 1 })).toMatchObject({ items: [{ code: "100" }], hasMore: true });
    const [query, params] = mocks.pg.mock.calls[0];
    expect(params).toEqual(["O'Brian%_", "%O'Brian!%!_%", 2, 50]); expect(query).not.toContain("O'Brian");
    expect(query).toContain("p.int_sku::text = $1"); expect(query).toContain("p.sku::text = $1"); expect(query).toContain("p.upc::text = $1");
    expect(query).toContain("p.name ILIKE $2 ESCAPE '!'"); expect(query).not.toMatch(/is_active\s*=/); expect(query).toContain("LIMIT $3 OFFSET $4");
    expect(mocks.getDb).not.toHaveBeenCalled();
  });
  it("fallback SKU y conversión de UPC/estado conservan el contrato", async () => {
    mocks.pg.mockResolvedValue({ rows: [product(PRODUCT_B, { int_sku: "", sku: "FALLBACK", upc: 123, is_active: null })] });
    expect(await caller().catalog({ search: "", limit: 50 })).toEqual({ items: [{ id: PRODUCT_B, name: "Producto prueba", code: "FALLBACK", sku: "FALLBACK", upc: "123", active: null }], hasMore: false });
    expect(mocks.pg.mock.calls[0][1]).toEqual(["", "%%", 51, 0]);
  });
  it.each(allowedRoles)("stores %s realiza único SELECT deduplicado SAP y scope correcto", async role => {
    const rows = [{ sapId: "FF01", name: "Tienda 1" }]; mocks.pg.mockResolvedValue({ rows });
    expect(await caller(role).stores()).toEqual(rows);
    expect(mocks.pg).toHaveBeenCalledTimes(1);
    const [query, params] = mocks.pg.mock.calls[0];
    expect(query).toMatch(/^SELECT DISTINCT ON \(b\.sap_id\)/); expect(query).toContain("ORDER BY b.sap_id ASC, b.name ASC NULLS LAST, b.id ASC");
    expect(params).toEqual(role === "store_user" ? ["FF01"] : []);
    expect(query.includes("AND b.sap_id = $1")).toBe(role === "store_user"); expect(mocks.getDb).not.toHaveBeenCalled();
  });
  it("seleccionados históricos inactivos válidos se aceptan con ANY uuid", async () => {
    const db = mockDatabase(); await caller().create(draft);
    const [query, params] = mocks.pg.mock.calls[0];
    expect(query).toMatch(/^SELECT /); expect(query).toContain("FROM public.products p WHERE p.id = ANY($1::uuid[])");
    expect(query).not.toMatch(/is_active\s*=/); expect(params).toEqual([[PRODUCT_A], 1]); expect(db.committed).toHaveLength(2);
  });
  it("seleccionados inexistentes se rechazan antes de escribir", async () => {
    const db = mockDatabase(); mocks.pg.mockResolvedValue({ rows: [] });
    await expect(caller().create(draft)).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(db.writes).toEqual([]); expect(db.handle.transaction).not.toHaveBeenCalled();
  });
});

describe("campañas — CAS y atomicidad transaccional local", () => {
  it("update compara ID/revision/cancel y reemplaza productos solamente después CAS", async () => {
    const db = mockDatabase(); await caller().update({ ...draft, id: 42, revision: 1 });
    expect(db.events).toEqual(["begin", "campaigns", "update", "delete", "insert:commercial_campaign_products", "commit"]);
    const update = db.writes[0]; expect(dialect.sqlToQuery(update.where!).params).toEqual([42, 1]);
    expect(dialect.sqlToQuery(update.where!).sql).toContain("cancelled_at` is null");
    const values = update.values as any; expect(dialect.sqlToQuery(values.revision).sql).toContain("revision` + 1");
    expect(db.writes[1].kind).toBe("delete"); expect(db.committed).toHaveLength(3);
  });
  it.each(["update", "cancel"] as const)("%s CAS perdido nunca borra productos y revierte", async action => {
    const db = mockDatabase({ affectedRows: 0 });
    const request = action === "update" ? caller().update({ ...draft, id: 42, revision: 1 }) : caller().cancel({ id: 42, revision: 1, reason: "Motivo" });
    await expect(request).rejects.toMatchObject({ code: "CONFLICT" });
    expect(db.events.at(-1)).toBe("rollback"); expect(db.handle.delete).not.toHaveBeenCalled(); expect(db.handle.insert).not.toHaveBeenCalled(); expect(db.committed).toEqual([]);
  });
  it.each(["update", "cancel"] as const)("%s revision stale falla sin escribir", async action => {
    const db = mockDatabase({ rows: [campaign({ revision: 2 })] });
    const request = action === "update" ? caller().update({ ...draft, id: 42, revision: 1 }) : caller().cancel({ id: 42, revision: 1, reason: "Motivo" });
    await expect(request).rejects.toMatchObject({ code: "CONFLICT" }); expect(db.writes).toEqual([]); expect(mocks.pg).not.toHaveBeenCalled();
  });
  it.each(["update", "cancel"] as const)("%s no modifica campaña cancelada incluso con revisión actual", async action => {
    const db = mockDatabase({ rows: [campaign({ cancelledAt: new Date(), revision: 2 })] });
    const request = action === "update" ? caller().update({ ...draft, id: 42, revision: 2 }) : caller().cancel({ id: 42, revision: 2, reason: "Otra razón" });
    await expect(request).rejects.toMatchObject({ code: "CONFLICT" }); expect(db.writes).toEqual([]); expect(mocks.pg).not.toHaveBeenCalled();
  });
  it("cancel persiste razón/actor/revisión sin tocar productos", async () => {
    const db = mockDatabase(); await caller().cancel({ id: 42, revision: 1, reason: "  Fin anticipado  " });
    expect(db.writes).toHaveLength(1); expect(db.writes[0]).toMatchObject({ kind: "update", values: { cancellationReason: "Fin anticipado", cancelledById: 7, cancelledAt: expect.any(Date) } });
    expect(db.handle.delete).not.toHaveBeenCalled(); expect(db.handle.insert).not.toHaveBeenCalled(); expect(mocks.pg).not.toHaveBeenCalled();
  });
  it.each(["create", "update"] as const)("%s fallo INSERT productos rollback atómico y error seguro", async action => {
    const db = mockDatabase({ failProducts: true });
    const request = action === "create" ? caller().create(draft) : caller().update({ ...draft, id: 42, revision: 1 });
    await expect(request).rejects.toMatchObject({ code: "INTERNAL_SERVER_ERROR", message: "No se pudo completar la operación de campañas." });
    expect(db.events.at(-1)).toBe("rollback"); expect(db.committed).toEqual([]);
  });
  it("update productos inexistentes conserva metadatos/productos", async () => {
    const db = mockDatabase(); mocks.pg.mockResolvedValue({ rows: [] });
    await expect(caller().update({ ...draft, id: 42, revision: 1 })).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(db.writes).toEqual([]); expect(db.events.at(-1)).toBe("rollback");
  });
  it("create normaliza UUIDs y rechaza duplicados case insensitive", async () => {
    const db = mockDatabase();
    await expect(caller().create({ ...draft, productIds: [PRODUCT_A, PRODUCT_A.toUpperCase()] })).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(db.writes).toEqual([]); expect(mocks.pg).not.toHaveBeenCalled();
  });
});

describe("campañas — validación runtime y contrato analítico", () => {
  it.each([
    { ...draft, name: " " }, { ...draft, endDate: "2026-02-30" }, { ...draft, endDate: "2025-12-31" },
    { ...draft, productIds: [] }, { ...draft, productIds: [PRODUCT_A, PRODUCT_A] },
    { ...draft, productIds: ["not-a-uuid"] }, { ...draft, productIds: Array(501).fill(PRODUCT_A) },
  ])("draft inválido caso %# se rechaza sin BD", async input => {
    await expect(caller().create(input)).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(mocks.getDb).not.toHaveBeenCalled(); expect(mocks.pg).not.toHaveBeenCalled();
  });
  it.each([{ page: 0 }, { pageSize: 101 }, { status: "draft" }, { dateFrom: "2026-02-30" }, { dateFrom: "2026-02-01", dateTo: "2026-01-01" }])("list inválido %j sin BD", async input => {
    await expect(caller().list(input as any)).rejects.toMatchObject({ code: "BAD_REQUEST" }); expect(mocks.getDb).not.toHaveBeenCalled();
  });
  it.each([
    { campaignIds: [] }, { campaignIds: Array(21).fill(42) }, { campaignIds: [42, 42] },
    { campaignIds: [42], dateFrom: "2026-01-01" }, { campaignIds: [42], dateTo: "2026-01-01" },
    { campaignIds: [42], dateFrom: "2026-02-30", dateTo: "2026-03-01" },
    { campaignIds: [42], dateFrom: "2026-03-01", dateTo: "2026-02-01" },
    { campaignIds: [42], dateFrom: "2025-01-01", dateTo: "2026-01-02" },
    { campaignIds: [42], productIds: Array(501).fill(PRODUCT_A) },
    { campaignIds: [42], productIds: [PRODUCT_A, PRODUCT_A.toUpperCase()] },
    { campaignIds: [42], comparison: { enabled: true, method: "custom" } },
    { campaignIds: [42], comparison: { method: "invalid" } },
    { campaignIds: [42], comparison: { dateFrom: "2026-01-01" } },
    { campaignIds: [42], comparison: { enabled: true, method: "custom", dateFrom: "2026-02-01", dateTo: "2026-01-01" } },
    { campaignIds: [42], comparison: { enabled: true, method: "custom", dateFrom: "2025-01-01", dateTo: "2026-01-02" } },
  ])("análisis inválido caso %# sin BD", async input => {
    await expect(caller().analyze(input as any)).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(mocks.getDb).not.toHaveBeenCalled(); expect(mocks.pg).not.toHaveBeenCalled(); expect(mocks.analyze).not.toHaveBeenCalled();
  });
  it.each(["weekday_four_weeks", "previous_period", "custom"] as const)("comparación método %s acepta defaults y delega resultado intacto", async method => {
    const response = { campaigns: [{ id: 42 }], combined: { stores: [], products: [] }, warnings: ["Del motor"], includeIgv: false };
    mocks.analyze.mockResolvedValue(response);
    const input = { campaignIds: [42], includeIgv: false, comparison: { enabled: true, method, ...(method === "custom" ? { dateFrom: "2025-01-01", dateTo: "2025-01-10" } : {}) } };
    expect(await caller().analyze(input)).toEqual(response);
    expect(mocks.analyze.mock.calls[0][1]).toMatchObject(input);
  });
  it("defaults IGV true/comparación off y force tienda sesión antes del motor", async () => {
    await caller("store_user").analyze({ campaignIds: [42], branchSapId: "FF99" });
    expect(mocks.analyze.mock.calls[0][1]).toMatchObject({ includeIgv: true, branchSapId: "FF01", comparison: { enabled: false, method: "weekday_four_weeks" } });
    expect(mocks.analyze.mock.calls[0][2]).toMatchObject({ id: 7, role: "store_user", assignedStoreCode: "FF01" });
  });
  it("campaña de más de 366 días es metadata válida, requiere acotar análisis", async () => {
    const long = { ...draft, startDate: "2020-01-01", endDate: "2026-12-31" };
    await caller().create(long);
    mockDatabase({ rows: [campaign(long)] });
    await expect(caller().analyze({ campaignIds: [42] })).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(mocks.analyze).not.toHaveBeenCalled();
    await caller().analyze({ campaignIds: [42], dateFrom: "2026-01-01", dateTo: "2026-12-31" });
    expect(mocks.analyze).toHaveBeenCalledTimes(1);
  });
  it("límite acepta exactamente 366 días inclusivos en año bisiesto", async () => {
    mockDatabase({ rows: [campaign({ startDate: "2024-01-01", endDate: "2024-12-31" })] });
    await caller().analyze({ campaignIds: [42], dateFrom: "2024-01-01", dateTo: "2024-12-31" });
    expect(mocks.analyze).toHaveBeenCalledTimes(1);
  });
  it("producto filtro debe pertenecer al conjunto seleccionado", async () => {
    await expect(caller().analyze({ campaignIds: [42], productIds: [PRODUCT_B] })).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(mocks.analyze).not.toHaveBeenCalled();
  });
  it.each([0, -1, 1.2])("id %s inválido sin BD", async id => {
    await expect(caller().getById({ id })).rejects.toMatchObject({ code: "BAD_REQUEST" }); expect(mocks.getDb).not.toHaveBeenCalled();
  });
  it.each(["", " ", "a".repeat(1001)])("cancel reason inválida sin BD", async reason => {
    await expect(caller().cancel({ id: 42, revision: 1, reason })).rejects.toMatchObject({ code: "BAD_REQUEST" }); expect(mocks.getDb).not.toHaveBeenCalled();
  });
  it("update no pierde refinamientos de draft", async () => {
    await expect(caller().update({ ...draft, id: 42, revision: 1, endDate: "2025-01-01" })).rejects.toMatchObject({ code: "BAD_REQUEST" }); expect(mocks.getDb).not.toHaveBeenCalled();
  });
  it("errores PostgreSQL/DB/analítica no filtran SQL o causas", async () => {
    mocks.pg.mockRejectedValue(new Error("password=secret SELECT public.products"));
    const error = await caller().catalog({ search: "" }).catch(error => error);
    expect(error).toMatchObject({ code: "INTERNAL_SERVER_ERROR", message: "No se pudo completar la operación de campañas." }); expect(error.cause).toBeUndefined();
    mocks.getDb.mockRejectedValue(new Error("mysql secret"));
    await expect(caller().list()).rejects.toMatchObject({ code: "INTERNAL_SERVER_ERROR", message: "No se pudo completar la operación de campañas." });
  });
  it("errores TRPC internos del motor también se sanitizan", async () => {
    mocks.analyze.mockRejectedValue(new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "SELECT credenciales" }));
    await expect(caller().analyze({ campaignIds: [42] })).rejects.toMatchObject({ code: "INTERNAL_SERVER_ERROR", message: "No se pudo completar la operación de campañas." });
  });
});

describe("campañas — esquema local declarativo sin migraciones", () => {
  it("fechas varchar(10), revisión default 1 e índices start/end/autor", () => {
    const config = getTableConfig(commercialCampaigns);
    expect(config.name).toBe("commercial_campaigns");
    expect(commercialCampaigns.startDate.getSQLType()).toBe("varchar(10)");
    expect(commercialCampaigns.endDate.getSQLType()).toBe("varchar(10)");
    expect(commercialCampaigns.revision.default).toBe(1);
    expect(config.indexes.map(index => index.config.columns.map(column => (column as any).name))).toEqual([
      ["start_date"], ["end_date"], ["created_by_id"],
    ]);
    expect(config.columns.map(column => column.name)).toEqual(expect.arrayContaining([
      "created_by_name", "cancelled_at", "cancelled_by_id", "cancellation_reason", "revision",
    ]));
    expect(mocks.getDb).not.toHaveBeenCalled(); expect(mocks.pg).not.toHaveBeenCalled();
  });
  it("product_id varchar(36), unique compuesto y sin FK a PostgreSQL", () => {
    const config = getTableConfig(commercialCampaignProducts);
    expect(config.name).toBe("commercial_campaign_products");
    expect(commercialCampaignProducts.productId.getSQLType()).toBe("varchar(36)");
    expect(config.foreignKeys).toHaveLength(0);
    expect(config.indexes).toHaveLength(1);
    expect(config.indexes[0].config.unique).toBe(true);
    expect(config.indexes[0].config.columns.map(column => (column as any).name)).toEqual(["campaign_id", "product_id"]);
    expect(mocks.getDb).not.toHaveBeenCalled(); expect(mocks.pg).not.toHaveBeenCalled();
  });
});
