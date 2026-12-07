import { describe, expect, it } from "vitest";
import {
  campaignDraftSchema,
  type CampaignAnalysisInput,
  type CampaignAnalysisResponse,
  type CampaignAnalysisRow,
  type CampaignProduct,
  type CampaignResult,
} from "../../../../shared/campaigns";
import {
  aggregateStoreProducts,
  analysisValidation,
  campaignDateString,
  campaignExportSheets,
  completeOpenCampaignDates,
  emptyMetrics,
  excelSafe,
  MAX_CAMPAIGN_SELECTION,
  parseCampaignDate,
  percentageFormat,
  rankLabel,
  selectedProducts,
  toggleCampaignId,
} from "../../lib/campaignUi";

const product: CampaignProduct = {
  id: "11111111-1111-4111-8111-111111111111",
  name: "Avena orgánica",
  code: "001",
  sku: "001",
  upc: "7750001",
  active: true,
};
const input: CampaignAnalysisInput = {
  campaignIds: [1, 2],
  includeIgv: false,
  comparison: { enabled: false, method: "weekday_four_weeks" },
};
const metrics = {
  ...emptyMetrics(),
  grossUnits: 10,
  returnedUnits: 2,
  netUnits: 8,
  grossAmount: 100,
  returnedAmount: 20,
  netAmount: 80,
  salesLines: 1,
  returnLines: 1,
  missingReferenceLines: 1,
};
const detail: CampaignAnalysisRow = {
  ...metrics,
  date: "2026-01-01",
  branchSapId: "T1",
  branchName: "Tienda propia",
  productId: product.id,
  productName: product.name,
  productCode: product.code,
};
function result(id: number | null, amount = 80): CampaignResult {
  return {
    id,
    name: id === null ? "Combinado" : `Campaña ${id}`,
    dateFrom: "2026-01-01",
    dateTo: "2026-01-02",
    days: 2,
    metrics: { ...metrics, netAmount: amount },
    storesWithSales: 1,
    dailyUnits: 4,
    dailyAmount: amount / 2,
    comparison: null,
    stores: [
      {
        ...metrics,
        branchSapId: "T1",
        branchName: "Tienda propia",
        unitsRank: 2,
        amountRank: 3,
      },
    ],
    products: [
      {
        ...metrics,
        productId: product.id,
        productName: product.name,
        productCode: product.code,
      },
    ],
    detail: [detail],
    daily: [
      { ...metrics, date: "2026-01-01" },
      { ...emptyMetrics(), date: "2026-01-02" },
    ],
    ownPosition: null,
  };
}
function response(): CampaignAnalysisResponse {
  return {
    campaigns: [result(1), result(2)],
    combined: result(null, 90),
    overlaps: [
      {
        firstId: 1,
        secondId: 2,
        dateFrom: "2026-01-01",
        dateTo: "2026-01-02",
        productCount: 1,
      },
    ],
    restrictedToStore: false,
    includeIgv: false,
    generatedAt: "2026-12-07T20:00:00Z",
    warnings: ["Referencia faltante: la devolución permanece en el neto."],
  };
}

describe("campañas: helpers puros de UI", () => {
  it("completa fechas abiertas sin invalidar una intersección vacía fuera de campaña", () => {
    const records = [{ startDate: "2026-01-10", endDate: "2026-01-20" }];
    expect(completeOpenCampaignDates("", "", records)).toEqual({});
    expect(completeOpenCampaignDates("2026-01-15", "", records)).toEqual({
      dateFrom: "2026-01-15",
      dateTo: "2026-01-20",
    });
    expect(completeOpenCampaignDates("2026-02-01", "", records)).toEqual({
      dateFrom: "2026-02-01",
      dateTo: "2026-02-01",
    });
    expect(completeOpenCampaignDates("", "2026-01-01", records)).toEqual({
      dateFrom: "2026-01-01",
      dateTo: "2026-01-01",
    });
  });
  it("no inventa una posición cero", () => {
    expect(rankLabel(0)).toBe("No calculable");
    expect(rankLabel(2)).toBe("2");
  });
  it("conserva IDs de otras páginas y limita la selección a 20", () => {
    const ids = Array.from(
      { length: MAX_CAMPAIGN_SELECTION },
      (_, index) => index + 1
    );
    expect(toggleCampaignId(ids, 21)).toEqual(ids);
    expect(toggleCampaignId([2, 40], 100)).toEqual([2, 40, 100]);
    expect(toggleCampaignId(ids, 2)).not.toContain(2);
  });
  it("deduplica solo los productos adjuntos a las campañas seleccionadas", () => {
    expect(
      selectedProducts([{ products: [product] }, { products: [product] }])
    ).toEqual([product]);
    expect(selectedProducts([])).toEqual([]);
  });
  it("agrega filas diarias por tienda/producto conservando brutos, netos y devoluciones", () => {
    const rows = aggregateStoreProducts([
      detail,
      { ...detail, date: "2026-01-02" },
      { ...detail, branchSapId: "T2", branchName: "Otra tienda" },
    ]);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({
      grossUnits: 20,
      returnedUnits: 4,
      netUnits: 16,
      grossAmount: 200,
      returnedAmount: 40,
      netAmount: 160,
      missingReferenceLines: 2,
    });
  });
  it("no confunde tiendas/productos de IDs parecidos al agrupar", () => {
    expect(
      aggregateStoreProducts([
        { ...detail, branchSapId: "a:b", productId: "c" },
        { ...detail, branchSapId: "a", productId: "b:c" },
      ])
    ).toHaveLength(2);
  });
  it("tolera cero sin convertir la variación indefinida en cero por ciento", () => {
    expect(percentageFormat(null)).toBe("No calculable");
    expect(percentageFormat(0)).toBe("0%");
    expect(percentageFormat(10)).toBe("+10%");
  });
  it("convierte fechas de calendario sin recortarlas al UTC o impedir fechas futuras", () => {
    expect(campaignDateString(parseCampaignDate("2030-02-01")!)).toBe(
      "2030-02-01"
    );
    expect(
      campaignDraftSchema.safeParse({
        name: "Campaña futura",
        type: "active_sale",
        startDate: "2030-02-01",
        endDate: "2030-03-01",
        description: "",
        productIds: [product.id],
      }).success
    ).toBe(true);
  });
  it("la creación no interpreta productos vacíos como todo el catálogo", () => {
    const parsed = campaignDraftSchema.safeParse({
      name: "Campaña",
      type: "active_sale",
      startDate: "2030-02-01",
      endDate: "2030-03-01",
      productIds: [],
    });
    expect(parsed.success).toBe(false);
  });
  it("valida la selección y el orden de fechas antes de consultar", () => {
    expect(analysisValidation({ ...input, campaignIds: [] })).toContain(
      "1 y 20"
    );
    expect(
      analysisValidation({
        ...input,
        dateFrom: "2026-02-01",
        dateTo: "2026-01-01",
      })
    ).toContain("anterior");
    expect(analysisValidation({ ...input, dateFrom: "2026-02-30" })).toContain(
      "válidas"
    );
    expect(analysisValidation(input)).toBeNull();
  });
  it("el histórico personalizado puede tener distinta duración, pero debe terminar antes", () => {
    const records = [
      { id: 1, startDate: "2026-01-10", endDate: "2026-01-12" },
      { id: 2, startDate: "2026-01-20", endDate: "2026-01-22" },
    ];
    const custom = {
      ...input,
      comparison: {
        enabled: true,
        method: "custom" as const,
        dateFrom: "2025-12-01",
        dateTo: "2026-01-09",
      },
    };
    expect(analysisValidation(custom, records, "2026-12-07")).toBeNull();
    expect(
      analysisValidation(
        {
          ...custom,
          comparison: { ...custom.comparison, dateTo: "2026-01-10" },
        },
        records,
        "2026-12-07"
      )
    ).toContain("antes");
    expect(
      analysisValidation({
        ...custom,
        comparison: { ...custom.comparison, dateTo: undefined },
      })
    ).toContain("dos fechas");
  });
  it("acota rangos y productos sin truncar cifras", () => {
    expect(
      analysisValidation({
        ...input,
        dateFrom: "2024-01-01",
        dateTo: "2026-01-01",
      })
    ).toContain("366");
    expect(
      analysisValidation({
        ...input,
        productIds: Array.from({ length: 501 }, (_, i) => String(i)),
      })
    ).toContain("500");
  });
  it("exporta el combinado del servidor y no suma individuales solapados", () => {
    const sheets = campaignExportSheets(response(), input);
    const summary = sheets.find(sheet => sheet.name === "Resumen")!;
    const amountIndex = summary.rows[0].indexOf("Importe neto");
    expect(summary.rows.at(-1)![amountIndex]).toBe(90);
    expect(
      sheets.find(sheet => sheet.name === "Solapamientos")!.rows
    ).toHaveLength(2);
    expect(
      sheets.find(sheet => sheet.name === "Detalle diario")!.rows
    ).toHaveLength(4);
    expect(
      sheets.find(sheet => sheet.name === "Evolución diaria")!.rows
    ).toHaveLength(7);
    expect(sheets.some(sheet => sheet.name === "Comparación")).toBe(false);
  });
  it("la exportación incluye IGV aplicado, incidencias y alcance sin comparaciones ocultas", () => {
    const sheets = campaignExportSheets(response(), input);
    expect(sheets[0].rows).toContainEqual(["IGV", "Sin IGV"]);
    expect(sheets[0].rows.some(row => row[0] === "Advertencia")).toBe(true);
    expect(sheets.find(sheet => sheet.name === "Resumen")!.rows[0]).toContain(
      "Referencias faltantes"
    );
  });
  it("un histórico ausente exporta No calculable, no métricas históricas cero", () => {
    const sheets = campaignExportSheets(response(), {
      ...input,
      comparison: { enabled: true, method: "previous_period" },
    });
    const historical = sheets.find(sheet => sheet.name === "Comparación")!;
    expect(historical.rows[1].at(-1)).toBe("No calculable");
    expect(
      sheets.find(sheet => sheet.name === "Histórico tiendas")!.rows
    ).toHaveLength(1);
  });
  it("tiendas exporta solamente el alcance de respuesta y ownPosition, sin ranking ajeno", () => {
    const data = response();
    data.restrictedToStore = true;
    data.combined.ownPosition = {
      unitsRank: 2,
      amountRank: 3,
      participatingStores: 10,
    };
    const sheets = campaignExportSheets(data, input);
    const text = JSON.stringify(sheets);
    expect(text).not.toContain("Otra tienda");
    expect(
      sheets.find(sheet => sheet.name === "Tiendas")!.rows[0]
    ).not.toContain("Posición unidades");
    expect(
      sheets.find(sheet => sheet.name === "Posición propia")!.rows[1].slice(-3)
    ).toEqual([2, 3, 10]);
  });
  it("neutraliza fórmulas en nombres y advertencias del Excel", () => {
    expect(excelSafe('=HYPERLINK("https://example.com")')).toMatch(/^'/);
    expect(excelSafe("+cmd")).toBe("'+cmd");
    expect(excelSafe(-12)).toBe(-12);
    expect(excelSafe(product.name)).toBe(product.name);
  });
});
