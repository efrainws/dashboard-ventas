import { describe, expect, it } from "vitest";
import { buildTransactionDetailQuery } from "./transactionDetailQuery";

const HEADER_ID = "d7d0e7cf-c06f-4a14-9e5a-ec99f8280ff1";
const normalize = (sql: string) => sql.replace(/\s+/g, " ").trim();

/** Pure SQL-builder tests: no pool, credentials, network, or database. */
describe("buildTransactionDetailQuery — NC authorization boundary", () => {
  it("correlates an EXISTS with the requested header and the NC series, without multiplying lines", () => {
    const built = buildTransactionDetailQuery({
      headerId: HEADER_ID,
      includeIgv: true,
      creditNotesOnly: true,
    });
    const sql = normalize(built.query);
    expect(sql).toContain("WHERE sd.header_id = $1::uuid");
    expect(sql).toMatch(
      /AND EXISTS \( SELECT 1 FROM public\.sales_header (\w+) INNER JOIN public\.pos_by_branch (\w+) ON \2\.serie = \1\.order_serial AND \2\.is_nc = TRUE WHERE \1\.id = sd\.header_id \)/
    );
    // Both joins are inside the correlated subquery, not in the outer line query.
    const [outer, exists] = sql.split("AND EXISTS");
    expect(outer).not.toContain("pos_by_branch");
    expect(exists).toContain("is_nc = TRUE");
    expect(sql).not.toMatch(/sd\.(total|subtotal)\s*<\s*0/);
    expect(sql).not.toMatch(/order_serial\s+(LIKE|IN)/i);
    expect(built.params).toEqual([HEADER_ID]);
    expect(sql).not.toContain(HEADER_ID);
  });

  it.each([true, false])(
    "retains store scope together with the NC gate (includeIgv=%s)",
    includeIgv => {
      const built = buildTransactionDetailQuery({
        headerId: HEADER_ID,
        includeIgv,
        branchSapId: "FF99",
        creditNotesOnly: true,
      });
      const sql = normalize(built.query);
      expect(built.params).toEqual([HEADER_ID, "FF99"]);
      expect(sql).toContain(
        "LEFT JOIN public.branches b ON b.sap_id = sd.costing_code"
      );
      expect(sql).toContain("AND b.sap_id = $2");
      expect(sql).toContain("AND EXISTS");
      expect(sql).toContain(
        `${includeIgv ? "sd.price_tax" : "sd.price_no_tax"} AS precio_unitario`
      );
      expect(sql).toContain(
        `${includeIgv ? "sd.total" : "sd.subtotal"} AS monto_linea`
      );
      expect(sql).toContain(
        `ORDER BY ${includeIgv ? "sd.total" : "sd.subtotal"} DESC NULLS LAST`
      );
      expect(sql).not.toContain("FF99");
    }
  );

  it.each([undefined, "", "all"])(
    "does not constrain all-store scope (%s)",
    branchSapId => {
      const built = buildTransactionDetailQuery({
        headerId: HEADER_ID,
        includeIgv: true,
        branchSapId,
        creditNotesOnly: true,
      });
      expect(built.params).toEqual([HEADER_ID]);
      expect(built.query).not.toContain("AND b.sap_id =");
      expect(built.query).toContain("AND EXISTS");
    }
  );

  it.each([undefined, "all", "FF01"])(
    "does not add NC restrictions to legacy callers (store=%s)",
    branchSapId => {
      const built = buildTransactionDetailQuery({
        headerId: HEADER_ID,
        includeIgv: false,
        branchSapId,
        creditNotesOnly: false,
      });
      expect(built.query).not.toContain("EXISTS");
      expect(built.query).not.toContain("pos_by_branch");
      expect(built.query).not.toContain("is_nc");
      expect(built.params).toEqual(
        branchSapId === "FF01" ? [HEADER_ID, "FF01"] : [HEADER_ID]
      );
      expect(built.query.includes("AND b.sap_id = $2")).toBe(
        branchSapId === "FF01"
      );
    }
  );

  it("binds untrusted header and store strings rather than interpolating them", () => {
    // The router validates UUIDs; the builder still must never interpolate any input.
    const header = "x'::uuid OR TRUE --";
    const store = "FF99' OR TRUE --";
    const built = buildTransactionDetailQuery({
      headerId: header,
      includeIgv: true,
      branchSapId: store,
      creditNotesOnly: true,
    });
    expect(built.params).toEqual([header, store]);
    expect(built.query).not.toContain(header);
    expect(built.query).not.toContain(store);
    expect(built.query).toContain("sd.header_id = $1::uuid");
    expect(built.query).toContain("AND b.sap_id = $2");
  });
});
