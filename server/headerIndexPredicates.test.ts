import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const router = readFileSync(resolve(import.meta.dirname, "salesRouter.ts"), "utf8");

describe("predicados indexables de ventas", () => {
  it("evita envolver la fecha de cabecera en DATE() dentro de filtros", () => {
    const creditNoteBlock = router.slice(
      router.indexOf("const ncFilters: string[]"),
      router.indexOf("getCreditNotesByCashier"),
    );

    expect(creditNoteBlock).toContain("sh2.doc_date >= $1::date");
    expect(creditNoteBlock).toContain("sh2.doc_date < ($2::date + INTERVAL '1 day')");
    expect(creditNoteBlock).not.toContain("DATE(sh2.doc_date) >=");
    expect(creditNoteBlock).not.toContain("DATE(sh2.doc_date) <=");
  });

  it("aplica el filtro de tienda a ambos aliases de cabecera", () => {
    const creditNoteBlock = router.slice(
      router.indexOf("const ncFilters: string[]"),
      router.indexOf("getCreditNotesByCashier"),
    );

    expect(creditNoteBlock).toContain('ncFilters.push("AND b.sap_id = $3")');
    expect(creditNoteBlock).toContain('salesFilters.push("AND b2.sap_id = $3")');
  });
});
