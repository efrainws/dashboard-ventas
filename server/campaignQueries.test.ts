import { describe, expect, it } from "vitest";
import { buildCampaignSalesQuery } from "./campaignQueries";
const window = { productId: "11111111-1111-4111-8111-111111111111", startDate: "2026-12-01", endDate: "2026-12-07" };
describe("Consultas de campañas", () => {
  it("mantiene parámetros, índices de fecha/producto y semijoin sin duplicaciones", () => {
    const q = buildCampaignSalesQuery([window, window], true, "portal");
    expect(q.params[1]).toBe(window.startDate); expect(q.params[2]).toBe(window.endDate); expect(q.params[3]).toEqual([window.productId]);
    expect(q.query).toContain("sd.doc_date >= $2::date"); expect(q.query).toContain("sd.product_id = ANY($4::uuid[])"); expect(q.query).toContain("AND EXISTS (SELECT 1 FROM windows");
    expect(q.query).not.toMatch(/WHERE\s+.*DATE\(sd.doc_date\)/); expect(q.query).not.toContain(window.productId);
    expect(q.query).not.toMatch(/\b(INSERT|UPDATE|DELETE|CREATE|ALTER|DROP)\b/i);
  });
  it("incluye prefijos BC/FC y todas las NC del portal usando EXISTS", () => {
    const q = buildCampaignSalesQuery([window], true, "portal").query;
    expect(q).toContain("('BC', 'FC')"); expect(q).toContain("sh.is_nc = TRUE"); expect(q).toContain("nc.is_nc = TRUE");
    expect(q).not.toContain("INNER JOIN public.pos_by_branch");
  });
  it("no descuenta dos veces y busca original por serie/número, no concatenación de la columna indexada", () => {
    const q = buildCampaignSalesQuery([window], true, "portal").query;
    expect(q).toContain("THEN -ABS(quantity)"); expect(q).toContain("THEN -ABS(amount)");
    expect(q).toContain("original.order_serial = SPLIT_PART(l.reference, '-', 1)"); expect(q).toContain("original.order_number = SPLIT_PART(l.reference, '-', 2)");
    expect(q).toContain('AS "missingOriginalLines"'); expect(q).not.toContain("original.id IS NOT NULL\n      WHERE");
  });
  it("usa total/subtotal oficiales según IGV", () => { expect(buildCampaignSalesQuery([window], true, "portal").query).toContain("sd.total AS amount"); expect(buildCampaignSalesQuery([window], false, "portal").query).toContain("sd.subtotal AS amount"); });
  it("rechaza intervalos vacíos", () => expect(() => buildCampaignSalesQuery([], true, "portal")).toThrow());
});
