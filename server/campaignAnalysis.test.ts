import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import type { CampaignAnalysisInput, CampaignAnalysisRow, CampaignRecord } from "../shared/campaigns";
import { emptyMetrics, dateDays, mergeWindows, shiftDay, summarize, weekday } from "./campaignAnalysisMath";
const mocks = vi.hoisted(() => ({ rows: [] as any[], coverage: { first_date: "2025-01-01", last_date: "2026-12-07" }, query: vi.fn() }));
vi.mock("./postgres", () => ({ queryWithRetry: mocks.query }));
vi.mock("./queryCache", () => ({ TTL: { DYNAMIC: 60, STATIC: 300 }, cached: async (_key: string, _ttl: number, fn: () => any) => fn() }));
import { analyzeCampaigns } from "./campaignAnalysis";
const product = { id: "11111111-1111-4111-8111-111111111111", name: "Producto", code: "100", sku: "SKU100", upc: "789", active: true };
function campaign(id = 1, startDate = "2026-12-01", endDate = "2026-12-02"): CampaignRecord { return { id, name: `Campaña ${id}`, type: "product_offer", startDate, endDate, description: "", createdById: 1, createdByName: "Autor", createdAt: new Date(), updatedAt: new Date(), cancelledAt: null, cancelledById: null, cancellationReason: null, revision: 1, status: "active", productCount: 1, products: [product] }; }
function row(date: string, store = "FF01", netAmount = 100, netUnits = 10): CampaignAnalysisRow { return { ...emptyMetrics(), date, branchSapId: store, branchName: store === "FF01" ? "Mi tienda" : "OTHER_STORE_MARKER", productId: product.id, productName: product.name, productCode: product.code, grossUnits: netUnits, netUnits, grossAmount: netAmount, netAmount, salesLines: 1 }; }
const user = { id: 1, role: "commercial_specialist", assignedStoreCode: null };
function input(comparison = false, method: CampaignAnalysisInput["comparison"]["method"] = "weekday_four_weeks"): CampaignAnalysisInput { return { campaignIds: [1], includeIgv: true, comparison: { enabled: comparison, method } }; }
beforeEach(() => {
  vi.useFakeTimers(); vi.setSystemTime(new Date("2026-12-07T20:00:00Z"));
  mocks.rows = []; mocks.coverage = { first_date: "2025-01-01", last_date: "2026-12-07" }; mocks.query.mockReset();
  mocks.query.mockImplementation(async (sql: string) => ({ rows: sql.includes("first_date") ? [mocks.coverage] : sql.includes("DISTINCT ON (sap_id)") ? [{ sap_id: "FF01", name: "Mi tienda" }, { sap_id: "FF02", name: "OTHER_STORE_MARKER" }] : mocks.rows }));
});
afterEach(() => vi.useRealTimers());
describe("Análisis de campañas con datos agregados simulados exclusivamente para pruebas", () => {
  it("muestra absolutos sin solicitar histórico", async () => { mocks.rows = [row("2026-12-01")]; const r = await analyzeCampaigns([campaign()], input(), user); expect(r.combined.metrics.netAmount).toBe(100); expect(r.combined.comparison).toBeNull(); expect(r.combined.days).toBe(2); expect(r.combined.daily).toHaveLength(2); expect(r.combined.daily[1].netAmount).toBe(0); expect(mocks.query.mock.calls.some(call => String(call[0]).includes("first_date"))).toBe(false); });
  it("conserva neto y devoluciones aunque la venta original no esté cargada", async () => { const x = row("2026-12-01", "FF01", 80, 8); x.grossAmount = 100; x.returnedAmount = 20; x.grossUnits = 10; x.returnedUnits = 2; x.returnLines = 1; x.missingOriginalLines = 1; mocks.rows = [x]; const r = await analyzeCampaigns([campaign()], input(), user); expect(r.combined.metrics).toMatchObject({ grossAmount: 100, returnedAmount: 20, netAmount: 80 }); expect(r.warnings.some(w => w.includes("original no cargada"))).toBe(true); });
  it("no duplica venta legítima al seleccionar campañas solapadas", async () => { mocks.rows = [row("2026-12-01", "FF01", 50), row("2026-12-02", "FF01", 70), row("2026-12-03", "FF01", 30)]; const r = await analyzeCampaigns([campaign(), campaign(2, "2026-12-02", "2026-12-03")], { ...input(), campaignIds: [1,2] }, user); expect(r.campaigns.map(c => c.metrics.netAmount)).toEqual([120,100]); expect(r.combined.metrics.netAmount).toBe(150); expect(r.combined.days).toBe(3); expect(r.overlaps).toMatchObject([{ dateFrom: "2026-12-02", dateTo: "2026-12-02", productCount: 1 }]); });
  it("usa días únicos en conjunto disjunto, no huecos calendario", async () => { mocks.rows = [row("2026-12-01"), row("2026-12-05")]; const r = await analyzeCampaigns([campaign(1, "2026-12-01", "2026-12-01"), campaign(2, "2026-12-05", "2026-12-05")], { ...input(), campaignIds: [1,2] }, user); expect(r.combined.days).toBe(2); expect(r.combined.dailyAmount).toBe(100); expect(r.overlaps).toEqual([]); });
  it("redacta todas las tiendas ajenas y calcula sólo mi posición", async () => { mocks.rows = [row("2026-12-01", "FF01", 100), row("2026-12-01", "FF02", 300, 30)]; const r = await analyzeCampaigns([campaign()], { ...input(true, "previous_period"), branchSapId: "FF02" }, { id: 9, role: "store_user", assignedStoreCode: "FF01" }); expect(r.restrictedToStore).toBe(true); expect(r.combined.metrics.netAmount).toBe(100); expect(r.combined.ownPosition).toEqual({ unitsRank: 2, amountRank: 2, participatingStores: 2 }); expect(JSON.stringify(r)).not.toContain("FF02"); expect(JSON.stringify(r)).not.toContain("OTHER_STORE_MARKER"); });
  it("filtra cifras de especialista por tienda sin modificar la posición global", async () => { mocks.rows = [row("2026-12-01", "FF01", 100), row("2026-12-01", "FF02", 300, 30)]; const r = await analyzeCampaigns([campaign()], { ...input(), branchSapId: "FF01" }, user); expect(r.combined.metrics.netAmount).toBe(100); expect(r.combined.stores[0].amountRank).toBe(2); });
  it("media cuatro equivalentes por día con ceros incluidos", async () => { const start = "2026-12-01"; mocks.rows = [row(start, "FF01", 60), row(shiftDay(start,-7), "FF01", 40), row(shiftDay(start,-14), "FF01", 80)]; const r = await analyzeCampaigns([campaign(1,start,start)], input(true), user); expect(r.combined.comparison?.method).toBe("weekday_four_weeks"); expect(r.combined.comparison?.metrics.netAmount).toBe(30); expect(r.campaigns[0].comparison?.metrics.netAmount).toBe(30); expect(r.combined.comparison?.amountPercentage).toBe(100); });
  it("conjunto de campañas idénticas no duplica el histórico equivalente", async () => { mocks.rows = [row("2026-12-01", "FF01", 60), row("2026-11-24", "FF01", 80)]; const r = await analyzeCampaigns([campaign(1,"2026-12-01","2026-12-01"), campaign(2,"2026-12-01","2026-12-01")], { ...input(true), campaignIds: [1,2] }, user); expect(r.combined.comparison?.metrics.netAmount).toBe(20); expect(r.combined.metrics.netAmount).toBe(60); });
  it("base cero retorna porcentaje nulo y productos sin historial", async () => { mocks.rows = [row("2026-12-01")]; const r = await analyzeCampaigns([campaign()], input(true), user); expect(r.combined.comparison?.amountPercentage).toBeNull(); expect(r.combined.comparison?.insufficientProducts).toEqual([product.id]); expect(r.combined.comparison?.available).toBe(false); });
  it("fallback común si no hay cobertura para cuatro semanas", async () => { mocks.coverage.first_date = "2026-11-28"; mocks.rows = [row("2026-12-01"), row("2026-11-29", "FF01", 40)]; const r = await analyzeCampaigns([campaign()], input(true), user); expect(r.combined.comparison?.method).toBe("previous_period"); expect(r.campaigns[0].comparison?.dateFrom).toBe("2026-11-29"); expect(r.combined.comparison?.metrics.netAmount).toBe(40); });
  it("custom conserva totales reales aunque la duración difiera", async () => { mocks.rows = [row("2026-12-01"), row("2026-11-25", "FF01", 20)]; const i = input(true,"custom"); i.comparison.dateFrom = "2026-11-24"; i.comparison.dateTo = "2026-11-26"; const r = await analyzeCampaigns([campaign()], i, user); expect(r.campaigns[0].comparison?.days).toBe(3); expect(r.combined.comparison?.metrics.netAmount).toBe(20); });
  it("rechaza custom solapado con período observado", async () => { const i = input(true,"custom"); i.comparison.dateFrom = "2026-11-30"; i.comparison.dateTo = "2026-12-01"; await expect(analyzeCampaigns([campaign()],i,user)).rejects.toMatchObject({ code: "BAD_REQUEST" }); });
  it("campañas futuras no consultan ventas ni diluyen promedios", async () => { const r = await analyzeCampaigns([campaign(1,"2026-12-10","2026-12-15")],input(true),user); expect(r.combined.days).toBe(0); expect(r.combined.metrics.netAmount).toBe(0); expect(mocks.query).not.toHaveBeenCalled(); });
  it("campaña en curso corta al día de Lima", async () => { mocks.rows = [row("2026-12-07")]; const r = await analyzeCampaigns([campaign(1,"2026-12-05","2026-12-15")],input(),user); expect(r.combined.dateTo).toBe("2026-12-07"); expect(r.combined.days).toBe(3); });
  it("advierte día actual parcial incluso si la campaña finaliza hoy", async () => { const r = await analyzeCampaigns([campaign(1,"2026-12-05","2026-12-07")],input(),user); expect(r.warnings.some(w => w.includes("día actual de Lima, que está incompleto"))).toBe(true); const closed = await analyzeCampaigns([campaign()],input(),user); expect(closed.warnings.some(w => w.includes("día actual de Lima, que está incompleto"))).toBe(false); });
  it("cancelada conserva análisis histórico", async () => { const c = campaign(); c.cancelledAt = new Date(); mocks.rows = [row("2026-12-01")]; const r = await analyzeCampaigns([c],input(),user); expect(r.combined.metrics.netAmount).toBe(100); expect(r.warnings.some(w => w.includes("cancelada"))).toBe(true); });
  it.each(["supplier_user", "own_brand_user", "cst_user"])("deniega análisis a %s", async role => { await expect(analyzeCampaigns([campaign()],input(),{ ...user, role })).rejects.toMatchObject({ code: "FORBIDDEN" }); expect(mocks.query).not.toHaveBeenCalled(); });
  it("deniega tienda sin asignación antes de consultar", async () => { await expect(analyzeCampaigns([campaign()],input(),{ ...user, role: "store_user" })).rejects.toMatchObject({ code: "FORBIDDEN" }); expect(mocks.query).not.toHaveBeenCalled(); });
  it("una campaña excluida por producto no cambia el método", async () => {
    const excluded = campaign(2,"2025-01-02","2025-01-03"); excluded.products = [{ ...product, id:"22222222-2222-4222-8222-222222222222" }];
    mocks.rows = [row("2026-12-01"),row("2026-11-24")];
    const r = await analyzeCampaigns([campaign(),excluded], { ...input(true),campaignIds:[1,2],productIds:[product.id] }, user);
    expect(r.campaigns[0].comparison?.method).toBe("weekday_four_weeks");
  });
  it("advierte originales faltantes también en el histórico con recuento entero", async () => {
    const history = row("2026-11-24"); history.missingOriginalLines = 1; history.returnLines = 1;
    mocks.rows = [row("2026-12-01"),history];
    const r = await analyzeCampaigns([campaign(),campaign(2)], { ...input(true),campaignIds:[1,2] }, user);
    expect(r.warnings.some(w => w.startsWith("Histórico: 1 líneas NC apuntan"))).toBe(true);
  });
  it("historia de otro weekday no acredita cobertura del producto", async () => {
    mocks.rows = [row("2026-12-01"),row("2026-11-25")];
    const r = await analyzeCampaigns([campaign(1,"2026-12-01","2026-12-01")], input(true), user);
    expect(r.campaigns[0].comparison?.insufficientProducts).toEqual([product.id]);
    expect(r.campaigns[0].comparison?.available).toBe(false);
  });
  it("campaña futura no agrega productos sin historial a un conjunto observado", async () => {
    const future = campaign(2,"2026-12-15","2026-12-16"); future.products = [{ ...product,id:"22222222-2222-4222-8222-222222222222" }];
    mocks.rows = [row("2026-12-01"),row("2026-11-24")];
    const r = await analyzeCampaigns([campaign(),future], { ...input(true),campaignIds:[1,2] }, user);
    expect(r.combined.comparison?.insufficientProducts).toEqual([]);
  });
  it("500 productos, 20 campañas y 366 días no reconstruyen calendarios por combinación", async () => {
    const products = Array.from({length:500},(_,i)=>({ ...product,id:`00000000-0000-4000-8000-${String(i+1).padStart(12,"0")}` }));
    const campaigns = Array.from({length:20},(_,i)=>({ ...campaign(i+1,"2025-12-07","2026-12-07"),products,productCount:500 }));
    mocks.rows = products.map(p=>({ ...row("2025-11-30"),productId:p.id }));
    const began = performance.now();
    const r = await analyzeCampaigns(campaigns, { ...input(true),campaignIds:campaigns.map(c=>c.id) }, user);
    expect(r.combined.comparison?.available).toBe(true);
    expect(performance.now()-began).toBeLessThan(3000);
  },10000);
});
describe("Calendario y agregación", () => {
  it("cuenta fin inclusivo y bisiestos con UTC", () => { expect(dateDays("2024-02-28","2024-03-01")).toHaveLength(3); expect(shiftDay("2026-01-01",-1)).toBe("2025-12-31"); expect(weekday("2026-12-01")).toBe(weekday("2026-11-24")); });
  it("fusiona intervalos de producto sin fusionar productos distintos", () => { const w = mergeWindows([{ productId: "a",startDate:"2026-12-01",endDate:"2026-12-02" },{ productId:"a",startDate:"2026-12-02",endDate:"2026-12-04" },{ productId:"b",startDate:"2026-12-02",endDate:"2026-12-03" }]); expect(w).toHaveLength(2); expect(w[0].endDate).toBe("2026-12-04"); });
  it("preserva empates de ranking con puesto relativo SQL RANK", () => { const r = summarize([row("2026-12-01","FF01",100),row("2026-12-01","FF02",100)], ["2026-12-01"],1,"Campaña"); expect(r.stores.map(s => s.amountRank)).toEqual([1,1]); });
});
