/** Validación finita, sólo SELECT. No crea campañas ni usuarios en ninguna base. */
import { writeFileSync, mkdirSync } from "node:fs";
import { performance } from "node:perf_hooks";
import type { CampaignRecord, CampaignAnalysisInput } from "../shared/campaigns";

async function main() {
  process.env.PGOPTIONS = "-c default_transaction_read_only=on -c statement_timeout=30000";
  const { pool } = await import("../server/postgres");
  const { analyzeCampaigns } = await import("../server/campaignAnalysis");
  const { buildCampaignSalesQuery } = await import("../server/campaignQueries");
  const { shiftDay } = await import("../server/campaignAnalysisMath");
  try {
    const readonly = await pool.query("SELECT current_setting('transaction_read_only') AS readonly");
    if (readonly.rows[0]?.readonly !== "on") throw new Error("La conexión no confirmó modo de sólo lectura.");
    const latest = await pool.query("SELECT MAX(doc_date)::date::text AS day FROM public.sales_detail");
    const end = latest.rows[0].day as string;
    const start = shiftDay(end, -6);
    console.log(`Validación de campañas: ${start} a ${end}, conexión sólo lectura.`);
    const selected = await pool.query(`
      SELECT p.id::text AS id, p.name, p.sku, p.int_sku, p.upc, p.is_active
      FROM public.sales_detail sd JOIN public.sales_header sh ON sh.id=sd.header_id
      JOIN public.products p ON p.id=sd.product_id
      WHERE sd.doc_date >= $1::date AND sd.doc_date < $2::date + INTERVAL '1 day'
        AND (sh.is_nc=TRUE OR LEFT(sh.order_serial,2) IN ('BC','FC'))
      ORDER BY sd.doc_date DESC LIMIT 1
    `, [start,end]);
    if (!selected.rows.length) throw new Error("No se encontró un producto con NC para validar.");
    const p = selected.rows[0];
    const product = { id: String(p.id), name: String(p.name), code: String(p.int_sku ?? p.sku ?? ""), sku: String(p.sku ?? ""), upc: p.upc == null ? null : String(p.upc), active: p.is_active };
    function campaign(id: number, first: string, last: string): CampaignRecord {
      return { id, name: `Validación en memoria ${id}`, type: "product_offer", startDate: first, endDate: last, description: "Sólo validación; NO guardada", createdById: 0, createdByName: "Validación", createdAt: new Date(), updatedAt: new Date(), cancelledAt: null, cancelledById: null, cancellationReason: null, revision: 1, status: "finished", productCount: 1, products: [product] };
    }
    const first = campaign(1,start,end), second = campaign(2,shiftDay(start,3),end);
    const input: CampaignAnalysisInput = { campaignIds: [1,2], includeIgv: true, comparison: { enabled: true, method: "weekday_four_weeks" } };
    const began = performance.now();
    const result = await analyzeCampaigns([first,second],input,{ id: 0, role: "system_specialist", assignedStoreCode: null });
    console.log(`Análisis agregado listo en ${Math.round(performance.now()-began)} ms; ${result.combined.detail.length} grupos diarios.`);
    const independent = await pool.query(`
      SELECT COALESCE(LEFT(sh.order_serial,2) IN ('BC','FC') OR sh.is_nc=TRUE OR EXISTS(
        SELECT 1 FROM public.pos_by_branch nc WHERE nc.serie=sh.order_serial AND nc.is_nc=TRUE
      ),FALSE) AS returned,
        COALESCE(SUM(sd.quantity),0)::text AS signed_units,
        COALESCE(SUM(ABS(sd.quantity)),0)::text AS absolute_units,
        COALESCE(SUM(sd.total),0)::text AS signed_amount,
        COALESCE(SUM(ABS(sd.total)),0)::text AS absolute_amount,
        COUNT(*)::int AS lines
      FROM public.sales_detail sd LEFT JOIN public.sales_header sh ON sh.id=sd.header_id
      WHERE sd.product_id=$1::uuid AND sd.doc_date >= $2::date
        AND sd.doc_date < $3::date + INTERVAL '1 day'
      GROUP BY returned
    `,[product.id,start,end]);
    const independentDaily = await pool.query(`
      SELECT sd.doc_date::date::text AS date, sd.costing_code AS store,
        COALESCE(LEFT(sh.order_serial,2) IN ('BC','FC') OR sh.is_nc=TRUE OR EXISTS(
          SELECT 1 FROM public.pos_by_branch nc WHERE nc.serie=sh.order_serial AND nc.is_nc=TRUE
        ),FALSE) AS returned,
        COALESCE(SUM(sd.quantity),0)::text AS signed_units,
        COALESCE(SUM(ABS(sd.quantity)),0)::text AS absolute_units,
        COALESCE(SUM(sd.total),0)::text AS signed_amount,
        COALESCE(SUM(ABS(sd.total)),0)::text AS absolute_amount
      FROM public.sales_detail sd LEFT JOIN public.sales_header sh ON sh.id=sd.header_id
      WHERE sd.product_id=$1::uuid AND sd.doc_date >= $2::date
        AND sd.doc_date < $3::date + INTERVAL '1 day'
      GROUP BY sd.doc_date::date, sd.costing_code, returned
    `,[product.id,shiftDay(start,-28),end]);
    const shop = result.combined.stores[0]?.branchSapId;
    if (!shop) throw new Error("La validación no encontró una tienda.");
    const restricted = await analyzeCampaigns([first,second], { ...input, branchSapId: "INJECTED-OTHER-STORE" }, { id: 0, role: "store_user", assignedStoreCode: shop });
    if (restricted.combined.detail.some(row=>row.branchSapId!==shop) || restricted.campaigns.some(c=>c.stores.some(s=>s.branchSapId!==shop)) || restricted.combined.comparison?.stores.some(s=>s.branchSapId!==shop)) throw new Error("Falló privacidad de tienda.");
    console.log("Privacidad de tienda validada: sólo datos propios y posición relativa.");
    const q = buildCampaignSalesQuery([{ productId:product.id,startDate:start,endDate:end }],true,"portal");
    const explained = await pool.query(`EXPLAIN (FORMAT JSON) ${q.query}`,q.params);
    const plan = JSON.stringify(explained.rows);
    const indexes = Array.from(new Set((plan.match(/\"Index Name\":\"[^\"]+\"/g)||[]).map(v=>v.split(':')[1].replace(/\"/g,''))));
    const noIgv = await analyzeCampaigns([first], { ...input, campaignIds:[1],includeIgv:false,comparison:{enabled:false,method:"weekday_four_weeks"} },{ id:0,role:"system_specialist",assignedStoreCode:null });
    mkdirSync("reports",{recursive:true});
    writeFileSync("reports/campaign-validation-real.json",JSON.stringify({ window:{start,end}, product, independent:independent.rows, independentDaily:independentDaily.rows, result, restricted, noIgv: noIgv.combined.metrics, indexes, elapsedMs:Math.round(performance.now()-began), readonly:true, campaignsPersisted:false },null,2)+"\n");
    console.log("Resultado guardado en reports/campaign-validation-real.json; índices: "+indexes.join(", "));
  } finally { await pool.end(); }
}
main().catch(error=>{ console.error("Validación falló:",error.message);process.exitCode=1; });
