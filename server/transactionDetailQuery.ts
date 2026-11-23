import { salesDetailBranchJoin } from "./salesDetailDimensions";

/** La restricción NC se deriva del rol de sesión, nunca de un parámetro del cliente. */
export function buildTransactionDetailQuery(input: {
  headerId: string;
  includeIgv: boolean;
  branchSapId?: string;
  creditNotesOnly: boolean;
}) {
  const amountColumn = input.includeIgv ? "sd.total" : "sd.subtotal";
  const priceColumn = input.includeIgv ? "sd.price_tax" : "sd.price_no_tax";
  const params: unknown[] = [input.headerId];
  const storeFilter = input.branchSapId && input.branchSapId !== "all"
    ? (() => { params.push(input.branchSapId); return "AND b.sap_id = $2"; })()
    : "";
  // EXISTS preserva la cardinalidad de líneas aunque haya series NC repetidas.
  // Usa exactamente el criterio NC del listado de documentos: serie + is_nc.
  const documentScope = input.creditNotesOnly ? `
    AND EXISTS (
      SELECT 1
      FROM public.sales_header allowed_header
      INNER JOIN public.pos_by_branch nc_series
        ON nc_series.serie = allowed_header.order_serial
        AND nc_series.is_nc = TRUE
      WHERE allowed_header.id = sd.header_id
    )` : "";
  return {
    params,
    query: `
      SELECT
        COALESCE(p.name, sd.descripcion, 'Producto desconocido') AS producto_nombre,
        p.int_sku AS sku,
        sd.quantity AS cantidad,
        ${priceColumn} AS precio_unitario,
        ${amountColumn} AS monto_linea
      FROM public.sales_detail sd
      ${salesDetailBranchJoin("sd", "b")}
      LEFT JOIN public.products p ON p.id = sd.product_id
      WHERE sd.header_id = $1::uuid
        ${storeFilter}
        ${documentScope}
      ORDER BY ${amountColumn} DESC NULLS LAST;
    `,
  };
}
