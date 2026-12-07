export type CampaignWindow = { productId: string; startDate: string; endDate: string };
export type CreditNoteScope = "prefix" | "portal";

/** All values are bound. PostgreSQL remains strictly read-only. */
export function buildCampaignSalesQuery(windows: CampaignWindow[], includeIgv: boolean, creditNoteScope: CreditNoteScope) {
  if (!windows.length) throw new Error("No hay intervalos de consulta.");
  const starts = windows.map(w => w.startDate).sort();
  const ends = windows.map(w => w.endDate).sort();
  const amount = includeIgv ? "sd.total" : "sd.subtotal";
  const prefix = "LEFT(COALESCE(sh.order_serial, ''), 2) IN ('BC', 'FC')";
  const isReturn = creditNoteScope === "prefix" ? prefix : `(${prefix} OR sh.is_nc = TRUE OR EXISTS (
    SELECT 1 FROM public.pos_by_branch nc WHERE nc.serie = sh.order_serial AND nc.is_nc = TRUE
  ))`;
  return {
    params: [JSON.stringify(windows.map(w => ({ product_id: w.productId, start_date: w.startDate, end_date: w.endDate }))), starts[0], ends[ends.length - 1], Array.from(new Set(windows.map(w => w.productId)))],
    query: `
      WITH windows AS MATERIALIZED (
        SELECT * FROM jsonb_to_recordset($1::jsonb)
          AS w(product_id uuid, start_date date, end_date date)
      ), lines AS MATERIALIZED (
        SELECT sd.id, sd.product_id, sd.doc_date::date AS sale_date,
          COALESCE(NULLIF(sd.costing_code, ''), 'SIN-EQUIVALENCIA') AS branch_sap_id,
          sd.quantity, ${amount} AS amount, sh.id AS header_id,
          ${isReturn} AS is_return,
          NULLIF(BTRIM(sh.nc_reference), '') AS reference
        FROM public.sales_detail sd
        LEFT JOIN public.sales_header sh ON sh.id = sd.header_id
        WHERE sd.doc_date >= $2::date AND sd.doc_date < $3::date + INTERVAL '1 day'
          AND sd.product_id = ANY($4::uuid[])
          AND EXISTS (SELECT 1 FROM windows w WHERE w.product_id = sd.product_id
            AND sd.doc_date >= w.start_date AND sd.doc_date < w.end_date + INTERVAL '1 day')
      ), classified AS (
        SELECT l.*, original.id AS original_id,
          COALESCE(l.is_return, FALSE) AS returned,
          l.reference ~ '^[^-]+-[^-]+$' AS reference_valid
        FROM lines l
        LEFT JOIN public.sales_header original
          ON l.is_return = TRUE AND l.reference ~ '^[^-]+-[^-]+$'
          AND original.order_serial = SPLIT_PART(l.reference, '-', 1)
          AND original.order_number = SPLIT_PART(l.reference, '-', 2)
      )
      SELECT sale_date::text AS date, branch_sap_id AS "branchSapId", product_id::text AS "productId",
        COALESCE(SUM(quantity) FILTER (WHERE NOT returned), 0)::text AS "grossUnits",
        COALESCE(SUM(ABS(quantity)) FILTER (WHERE returned), 0)::text AS "returnedUnits",
        COALESCE(SUM(CASE WHEN returned THEN -ABS(quantity) ELSE quantity END), 0)::text AS "netUnits",
        COALESCE(SUM(amount) FILTER (WHERE NOT returned), 0)::text AS "grossAmount",
        COALESCE(SUM(ABS(amount)) FILTER (WHERE returned), 0)::text AS "returnedAmount",
        COALESCE(SUM(CASE WHEN returned THEN -ABS(amount) ELSE amount END), 0)::text AS "netAmount",
        COUNT(*) FILTER (WHERE NOT returned)::int AS "salesLines",
        COUNT(*) FILTER (WHERE returned)::int AS "returnLines",
        COUNT(*) FILTER (WHERE returned AND reference IS NULL)::int AS "missingReferenceLines",
        COUNT(*) FILTER (WHERE returned AND reference IS NOT NULL AND NOT reference_valid)::int AS "malformedReferenceLines",
        COUNT(*) FILTER (WHERE returned AND reference_valid AND original_id IS NULL)::int AS "missingOriginalLines",
        COUNT(*) FILTER (WHERE quantity IS NULL OR amount IS NULL OR header_id IS NULL)::int AS "incompleteLines"
      FROM classified
      GROUP BY sale_date, branch_sap_id, product_id
      ORDER BY sale_date, branch_sap_id, product_id
      LIMIT 50001
    `,
  };
}
