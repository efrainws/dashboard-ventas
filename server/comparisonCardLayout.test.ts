import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const source = (file: string) => readFileSync(path.resolve(process.cwd(), file), "utf8");
const FLUID_GRID = "grid-cols-[repeat(auto-fit,minmax(min(100%,22rem),1fr))]";

describe("tarjetas comparativas fluidas", () => {
  it("permite que las tarjetas de productos usen todo el ancho disponible", () => {
    const cards = source("client/src/components/TopProductsStoreCards.tsx");
    const page = source("client/src/pages/TopProducts.tsx");

    expect(cards).toContain(FLUID_GRID);
    expect(cards).toContain('className="w-full border-border/60 transition-shadow');
    expect(page).toContain("comparisonRows={temporal.applied.comparison ? comparisonCardsData?.data : undefined}");
  });

  it("identifica cada tarjeta de productos con el período y sus fechas", () => {
    const cards = source("client/src/components/TopProductsStoreCards.tsx");
    const page = source("client/src/pages/TopProducts.tsx");

    expect(cards).toContain('<p className="ff-eyebrow text-[10px]">{periodLabel}</p>');
    expect(page).toContain('periodLabel={`Período principal · ${dateRangeText}`}');
    expect(page).toContain('comparisonPeriodLabel={`Período comparativo · ${comparisonDateRangeText}`}');
  });

  it("empareja las tarjetas principal y comparativa de una misma tienda", () => {
    const cards = source("client/src/components/TopProductsStoreCards.tsx");

    expect(cards).toContain("const pairedStores = useMemo");
    expect(cards).toContain("const comparisonBySapId = useMemo");
    expect(cards).toContain("<StoreProductsCard store={primaryStore} periodLabel={periodLabel} />");
    expect(cards).toContain("<StoreProductsCard store={comparisonStore} periodLabel={comparisonPeriodLabel} />");
    expect(cards).toContain("<EmptyStorePeriodCard store={store} periodLabel={comparisonPeriodLabel} />");
  });

  it("mantiene las parejas de clientes legibles y contextualizadas por rango", () => {
    const page = source("client/src/pages/TopCustomers.tsx");
    const card = source("client/src/components/CustomerStoreRankingCard.tsx");

    expect(page).toContain(FLUID_GRID);
    expect(page).toContain("function fmtIsoPeriod(start: string, end: string)");
    expect(page).toContain("Período principal · ${fmtIsoPeriod(fechaMin, fechaMax)}");
    expect(page).toContain("Período comparativo · ${fmtIsoPeriod(comparisonFechaMin, comparisonFechaMax)}");
    expect(card).toContain('className="w-full border border-border/60"');
  });
});
