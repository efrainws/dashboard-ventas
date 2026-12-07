import { useEffect, useMemo, useState } from "react";
import { Download, Plus, X } from "lucide-react";
import { trpc } from "@/lib/trpc";
import { useIgv } from "@/contexts/IgvContext";
import { IgvToggle } from "@/components/IgvToggle";
import type {
  CampaignAnalysisInput,
  CampaignAnalysisResponse,
  CampaignRecord,
} from "@shared/campaigns";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Switch } from "@/components/ui/switch";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  analysisValidation,
  comparisonLabels,
  completeOpenCampaignDates,
  dateLabel,
  downloadCampaignExcel,
  MAX_CAMPAIGN_SELECTION,
  selectedProducts,
} from "@/lib/campaignUi";
import {
  CampaignDatePicker,
  CampaignLoading,
  CampaignMessage,
  CampaignSelect,
} from "./CampaignControls";
import { CampaignResults } from "./CampaignResults";

function CampaignSelection({
  records,
  onToggle,
}: {
  records: CampaignRecord[];
  onToggle: (record: CampaignRecord) => void;
}) {
  const [search, setSearch] = useState("");
  const [debounced, setDebounced] = useState("");
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(search.trim()), 350);
    return () => clearTimeout(timer);
  }, [search]);
  const list = trpc.campaigns.list.useQuery(
    { search: debounced || undefined, page: 1, pageSize: 25 },
    { enabled: open, refetchOnWindowFocus: false }
  );
  const selected = new Set(records.map(record => record.id));
  return (
    <section className="space-y-4">
      <div className="flex flex-wrap justify-between items-center gap-3">
        <h3 className="font-heading uppercase text-lg">
          Campañas seleccionadas ({records.length}/{MAX_CAMPAIGN_SELECTION})
        </h3>
        <Button
          type="button"
          variant="outline"
          onClick={() => setOpen(current => !current)}
        >
          {open ? "Cerrar selector" : "Agregar campañas"}
        </Button>
      </div>
      <div className="space-y-2">
        {records.length === 0 ? (
          <CampaignMessage>
            Selecciona al menos una campaña para analizar.
          </CampaignMessage>
        ) : (
          records.map(record => (
            <div
              key={record.id}
              className="flex items-center justify-between gap-3 border p-3"
            >
              <div className="font-sans">
                <p className="text-sm font-bold break-words">{record.name}</p>
                <p className="text-xs text-muted-foreground">
                  {dateLabel(record.startDate)} — {dateLabel(record.endDate)} ·{" "}
                  {record.productCount} productos
                </p>
              </div>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label={`Quitar campaña ${record.name}`}
                onClick={() => onToggle(record)}
              >
                <X />
              </Button>
            </div>
          ))
        )}
      </div>
      {open && (
        <div className="border p-4 space-y-3">
          <Label htmlFor="campaign-analysis-search" className="font-sans">
            Buscar campañas por nombre
          </Label>
          <Input
            id="campaign-analysis-search"
            value={search}
            onChange={event => setSearch(event.target.value)}
            maxLength={255}
          />
          {list.isFetching && (
            <CampaignLoading>Buscando campañas…</CampaignLoading>
          )}
          {list.error && (
            <CampaignMessage error>
              No pudimos cargar las campañas.{" "}
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => list.refetch()}
              >
                Reintentar
              </Button>
            </CampaignMessage>
          )}
          {list.data && (
            <>
              <div className="max-h-64 overflow-y-auto divide-y">
                {list.data.items.length === 0 && (
                  <p className="text-sm text-muted-foreground py-3">
                    No encontramos campañas para esta búsqueda.
                  </p>
                )}
                {list.data.items.map(record => (
                  <div
                    key={record.id}
                    className="flex items-center justify-between gap-3 py-3"
                  >
                    <div className="font-sans">
                      <p className="text-sm break-words">{record.name}</p>
                      <p className="text-xs text-muted-foreground">
                        {dateLabel(record.startDate)} —{" "}
                        {dateLabel(record.endDate)}
                      </p>
                    </div>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={
                        !selected.has(record.id) &&
                        records.length >= MAX_CAMPAIGN_SELECTION
                      }
                      onClick={() => onToggle(record)}
                    >
                      {selected.has(record.id) ? <X /> : <Plus />}
                      {selected.has(record.id) ? "Quitar" : "Agregar"}
                    </Button>
                  </div>
                ))}
              </div>
              {list.data.total > 25 && (
                <p className="text-xs text-muted-foreground">
                  Mostramos 25 resultados. Precisa tu búsqueda o utiliza la
                  paginación del listado para seleccionar otras campañas.
                </p>
              )}
            </>
          )}
        </div>
      )}
    </section>
  );
}
export function CampaignAnalysis({
  records,
  onToggle,
  isStoreUser,
  assignedStoreCode,
}: {
  records: CampaignRecord[];
  onToggle: (record: CampaignRecord) => void;
  isStoreUser: boolean;
  assignedStoreCode?: string | null;
}) {
  const { includeIgv, setIncludeIgv } = useIgv();
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [branch, setBranch] = useState("all");
  const [productIds, setProductIds] = useState<string[]>([]);
  const [productSearch, setProductSearch] = useState("");
  const [comparisonEnabled, setComparisonEnabled] = useState(false);
  const [method, setMethod] =
    useState<CampaignAnalysisInput["comparison"]["method"]>(
      "weekday_four_weeks"
    );
  const [historicalFrom, setHistoricalFrom] = useState("");
  const [historicalTo, setHistoricalTo] = useState("");
  const [applied, setApplied] = useState<CampaignAnalysisInput | null>(null);
  const [snapshot, setSnapshot] = useState<{
    response: CampaignAnalysisResponse;
    input: CampaignAnalysisInput;
  } | null>(null);
  const [error, setError] = useState("");
  const [exportOpen, setExportOpen] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState("");
  const products = useMemo(() => selectedProducts(records), [records]);
  const knownProducts = useMemo(
    () => new Set(products.map(product => product.id)),
    [products]
  );
  const filteredProductIds = useMemo(
    () => productIds.filter(id => knownProducts.has(id)),
    [productIds, knownProducts]
  );
  const productResults = useMemo(() => {
    const term = productSearch.trim().toLocaleLowerCase("es-PE");
    return products.filter(
      product =>
        !term ||
        [product.name, product.code, product.upc ?? ""].some(value =>
          value.toLocaleLowerCase("es-PE").includes(term)
        )
    );
  }, [products, productSearch]);
  const stores = trpc.campaigns.stores.useQuery(undefined, {
    enabled: !isStoreUser,
    staleTime: 60_000,
    refetchOnWindowFocus: false,
  });
  // Open analysis limits are completed using the outer selected campaign window. This preserves each campaign's intersection and satisfies the router's paired-date validation.
  const draft = useMemo<CampaignAnalysisInput>(() => {
    return {
      campaignIds: records.map(record => record.id),
      ...completeOpenCampaignDates(dateFrom, dateTo, records),
      branchSapId: isStoreUser
        ? assignedStoreCode || undefined
        : branch === "all"
          ? undefined
          : branch,
      productIds: filteredProductIds.length ? filteredProductIds : undefined,
      includeIgv,
      comparison: {
        enabled: comparisonEnabled,
        method,
        ...(comparisonEnabled && method === "custom"
          ? {
              dateFrom: historicalFrom || undefined,
              dateTo: historicalTo || undefined,
            }
          : {}),
      },
    };
  }, [
    records,
    dateFrom,
    dateTo,
    branch,
    isStoreUser,
    assignedStoreCode,
    filteredProductIds,
    includeIgv,
    comparisonEnabled,
    method,
    historicalFrom,
    historicalTo,
  ]);
  const emptyInput = useMemo<CampaignAnalysisInput>(
    () => ({
      campaignIds: [1],
      includeIgv: true,
      comparison: { enabled: false, method: "weekday_four_weeks" },
    }),
    []
  );
  const analyze = trpc.campaigns.analyze.useQuery(applied ?? emptyInput, {
    enabled: applied !== null && (!isStoreUser || !!assignedStoreCode),
    refetchOnWindowFocus: false,
    retry: false,
  });
  const absoluteInput = useMemo<CampaignAnalysisInput>(
    () => ({
      ...(applied ?? emptyInput),
      comparison: { enabled: false, method: "weekday_four_weeks" },
    }),
    [applied, emptyInput]
  );
  const absolute = trpc.campaigns.analyze.useQuery(absoluteInput, {
    enabled:
      !!applied?.comparison.enabled &&
      !!analyze.error &&
      (!isStoreUser || !!assignedStoreCode),
    refetchOnWindowFocus: false,
    retry: false,
  });
  useEffect(() => {
    if (analyze.data && applied)
      setSnapshot({ response: analyze.data, input: applied });
    else if (absolute.data && applied && analyze.error) {
      setSnapshot({
        response: {
          ...absolute.data,
          warnings: [
            ...absolute.data.warnings,
            "No pudimos calcular la comparación histórica. Se conservan las métricas absolutas de los mismos filtros; histórico y variaciones: No calculable.",
          ],
        },
        input: applied,
      });
    }
  }, [analyze.data, absolute.data, analyze.error, applied]);
  const dirty =
    applied === null || JSON.stringify(draft) !== JSON.stringify(applied);
  function apply(event: React.FormEvent) {
    event.preventDefault();
    const problem = analysisValidation(draft, records);
    if (problem) {
      setError(problem);
      return;
    }
    setError("");
    setIncludeIgv(draft.includeIgv);
    if (JSON.stringify(applied) === JSON.stringify(draft))
      void analyze.refetch();
    else setApplied(draft);
  }
  async function exportExcel() {
    if (!snapshot || exporting) return;
    setExporting(true);
    setExportError("");
    try {
      await downloadCampaignExcel(snapshot.response, snapshot.input);
      setExportOpen(false);
    } catch {
      setExportError("No pudimos descargar el archivo. Intenta nuevamente.");
    } finally {
      setExporting(false);
    }
  }
  return (
    <div className="space-y-6">
      <Card>
        <CardContent className="pt-5">
          <form onSubmit={apply} className="space-y-6">
            <CampaignSelection records={records} onToggle={onToggle} />
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <CampaignDatePicker
                id="analysis-from"
                label="Analizar desde (opcional)"
                value={dateFrom}
                onChange={setDateFrom}
              />
              <CampaignDatePicker
                id="analysis-to"
                label="Analizar hasta (opcional)"
                value={dateTo}
                onChange={setDateTo}
                min={dateFrom || undefined}
              />
              {isStoreUser ? (
                <div className="space-y-2">
                  <Label className="font-sans">Tienda</Label>
                  <p className="border p-3 text-sm font-sans">
                    Solo tu tienda asignada{" "}
                    {assignedStoreCode ? `(${assignedStoreCode})` : ""}
                  </p>
                </div>
              ) : (
                <CampaignSelect
                  label="Tienda"
                  value={branch}
                  onChange={setBranch}
                  options={[
                    { value: "all", label: "Todas las tiendas" },
                    ...(stores.data ?? []).map(store => ({
                      value: store.sapId,
                      label: store.name,
                    })),
                  ]}
                  disabled={stores.isLoading}
                />
              )}
            </div>
            {stores.error && !isStoreUser && (
              <CampaignMessage error>
                No pudimos cargar el selector de tiendas.{" "}
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => stores.refetch()}
                >
                  Reintentar
                </Button>
              </CampaignMessage>
            )}
            <p className="text-sm text-muted-foreground">
              Sin fechas, analizamos la ventana completa de cada campaña. Con
              fechas, analizamos solo la intersección con su período; los
              promedios usan días calendario efectivos. El período observado se
              corta al día actual de Lima; no incluye ventas futuras.
            </p>
            <p className="text-xs text-muted-foreground">
              El análisis admite hasta 500 productos únicos, 366 días observados
              únicos y 50 000 grupos diarios. Si superas el alcance, reduce
              fechas, productos o campañas; no truncamos cifras.
            </p>
            <section className="space-y-3">
              <div className="flex flex-wrap justify-between items-center gap-3">
                <h3 className="font-heading uppercase text-lg">
                  Filtrar productos de las campañas
                </h3>
                <Button
                  type="button"
                  variant="ghost"
                  disabled={!filteredProductIds.length}
                  onClick={() => setProductIds([])}
                >
                  Usar todos los seleccionados en campañas
                </Button>
              </div>
              <p className="text-sm text-muted-foreground">
                {filteredProductIds.length
                  ? `${filteredProductIds.length} productos filtrados`
                  : `Todos los ${products.length} productos de las campañas seleccionadas`}
                . Este selector no consulta el catálogo general.
              </p>
              <Label htmlFor="analysis-product-search" className="font-sans">
                Buscar producto por nombre, código o UPC
              </Label>
              <Input
                id="analysis-product-search"
                value={productSearch}
                onChange={event => setProductSearch(event.target.value)}
              />
              <div className="max-h-64 overflow-y-auto border divide-y">
                {productResults.length === 0 ? (
                  <p className="p-3 text-sm text-muted-foreground">
                    No hay productos disponibles para esta selección o búsqueda.
                  </p>
                ) : (
                  productResults.slice(0, 100).map(product => (
                    <label
                      key={product.id}
                      className="flex gap-3 items-start p-3 cursor-pointer font-sans"
                    >
                      <Checkbox
                        checked={filteredProductIds.includes(product.id)}
                        className="rounded-none mt-1"
                        disabled={
                          !filteredProductIds.includes(product.id) &&
                          filteredProductIds.length >= 500
                        }
                        onCheckedChange={checked =>
                          setProductIds(current =>
                            checked
                              ? Array.from(
                                  new Set([
                                    ...current.filter(id =>
                                      knownProducts.has(id)
                                    ),
                                    product.id,
                                  ])
                                )
                              : current.filter(id => id !== product.id)
                          )
                        }
                      />
                      <span>
                        <span className="block text-sm break-words">
                          {product.name}
                        </span>
                        <span className="text-xs text-muted-foreground">
                          {product.code} · UPC: {product.upc || "Sin UPC"}
                        </span>
                      </span>
                    </label>
                  ))
                )}
              </div>
              {productResults.length > 100 && (
                <p className="text-xs text-muted-foreground">
                  Mostramos 100 coincidencias de las campañas. Precisa tu
                  búsqueda para ver otros productos.
                </p>
              )}
            </section>
            <div className="flex flex-wrap gap-4 items-center">
              <IgvToggle
                includeIgv={includeIgv}
                onIncludeIgvChange={setIncludeIgv}
              />
              <div className="flex items-center gap-3">
                <Switch
                  id="campaign-comparison"
                  checked={comparisonEnabled}
                  onCheckedChange={setComparisonEnabled}
                />
                <Label htmlFor="campaign-comparison" className="font-sans">
                  Habilitar comparación histórica
                </Label>
              </div>
            </div>
            {comparisonEnabled && (
              <div className="border bg-muted/40 p-4 space-y-4">
                <CampaignSelect
                  label="Método histórico"
                  value={method}
                  onChange={value => setMethod(value as typeof method)}
                  options={Object.entries(comparisonLabels).map(
                    ([value, label]) => ({ value, label })
                  )}
                />
                {method === "custom" && (
                  <div className="grid gap-4 sm:grid-cols-2">
                    <CampaignDatePicker
                      id="history-from"
                      label="Histórico desde"
                      value={historicalFrom}
                      onChange={setHistoricalFrom}
                      optional={false}
                    />
                    <CampaignDatePicker
                      id="history-to"
                      label="Histórico hasta"
                      value={historicalTo}
                      onChange={setHistoricalTo}
                      min={historicalFrom || undefined}
                      optional={false}
                    />
                  </div>
                )}
                <p className="text-sm text-muted-foreground">
                  El método y las fechas efectivas se muestran en cada
                  resultado. Si el histórico no es suficiente o su base es cero,
                  la variación indica “No calculable”. El histórico
                  personalizado debe terminar antes del período observado; puede
                  tener una duración distinta.
                </p>
              </div>
            )}
            {error && <CampaignMessage error>{error}</CampaignMessage>}
            <div className="flex flex-wrap items-center gap-3">
              <Button
                type="submit"
                disabled={
                  analyze.isFetching ||
                  absolute.isFetching ||
                  records.length === 0 ||
                  (isStoreUser && !assignedStoreCode)
                }
              >
                {analyze.isFetching || absolute.isFetching
                  ? "Analizando…"
                  : "Analizar campañas"}
              </Button>
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  setDateFrom("");
                  setDateTo("");
                  setBranch("all");
                  setProductIds([]);
                  setProductSearch("");
                  setComparisonEnabled(false);
                  setMethod("weekday_four_weeks");
                  setHistoricalFrom("");
                  setHistoricalTo("");
                  setError("");
                }}
              >
                Restablecer filtros
              </Button>
              {dirty && snapshot && (
                <p className="text-sm text-muted-foreground">
                  Hay cambios sin aplicar. Los resultados y la exportación
                  mantienen los filtros anteriores.
                </p>
              )}
            </div>
          </form>
        </CardContent>
      </Card>
      {analyze.isFetching && (
        <CampaignLoading>
          Calculando resultados con los filtros aplicados…
        </CampaignLoading>
      )}
      {analyze.error && (
        <CampaignMessage error>
          {applied?.comparison.enabled
            ? "No pudimos completar la comparación histórica. Intentamos conservar las métricas absolutas de los mismos filtros."
            : "No pudimos completar el análisis. Revisa el alcance de fechas y productos e intenta nuevamente."}
          {snapshot &&
            " Conservamos el último análisis correcto, identificado debajo."}
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="ml-2"
            onClick={() => analyze.refetch()}
          >
            Reintentar
          </Button>
        </CampaignMessage>
      )}
      {absolute.isFetching && (
        <CampaignLoading>
          Recuperando métricas absolutas sin comparación histórica…
        </CampaignLoading>
      )}
      {absolute.error && applied?.comparison.enabled && (
        <CampaignMessage error>
          No pudimos recuperar las métricas absolutas. Intenta nuevamente; no
          mostramos cifras inventadas.
        </CampaignMessage>
      )}
      {snapshot && (
        <>
          <Card>
            <CardHeader>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="font-heading uppercase text-xl">
                  Resultados aplicados
                </h2>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => {
                    setExportError("");
                    setExportOpen(true);
                  }}
                  disabled={
                    exporting || analyze.isFetching || absolute.isFetching
                  }
                >
                  <Download />
                  Exportar Excel
                </Button>
              </div>
              <p className="text-sm text-muted-foreground">
                {snapshot.input.campaignIds.length} campañas ·{" "}
                {snapshot.response.includeIgv ? "Con IGV" : "Sin IGV"} ·{" "}
                {snapshot.input.dateFrom
                  ? `${dateLabel(snapshot.input.dateFrom)} — ${dateLabel(snapshot.input.dateTo)}`
                  : "Ventana completa de cada campaña"}{" "}
                ·{" "}
                {snapshot.input.comparison.enabled
                  ? comparisonLabels[snapshot.input.comparison.method]
                  : "Comparación desactivada"}
              </p>
              <p className="text-xs text-muted-foreground">
                Productos:{" "}
                {snapshot.input.productIds?.length
                  ? `${snapshot.input.productIds.length} filtrados`
                  : "todos los incluidos en las campañas"}{" "}
                · Tienda:{" "}
                {snapshot.response.restrictedToStore
                  ? "solo tu tienda"
                  : (snapshot.input.branchSapId ?? "todas")}{" "}
                · Generado:{" "}
                {new Date(snapshot.response.generatedAt).toLocaleString(
                  "es-PE"
                )}
              </p>
            </CardHeader>
            <CardContent>
              <p className="text-sm text-muted-foreground">
                El resultado combinado evita duplicar líneas compartidas entre
                campañas. No sumes las tarjetas individuales para obtenerlo.
              </p>
            </CardContent>
          </Card>
          <CampaignResults
            key={snapshot.response.generatedAt}
            response={snapshot.response}
            comparisonEnabled={snapshot.input.comparison.enabled}
          />
        </>
      )}
      {!snapshot && !analyze.isFetching && !analyze.error && (
        <CampaignMessage>
          Aplica tu selección para ver ventas brutas, devoluciones, ventas netas
          y promedios. La comparación histórica está desactivada al inicio.
        </CampaignMessage>
      )}
      <Dialog
        open={exportOpen}
        onOpenChange={open => {
          if (!exporting) setExportOpen(open);
        }}
      >
        <DialogContent showCloseButton={!exporting}>
          <DialogHeader>
            <DialogTitle className="font-heading uppercase">
              Exportar análisis aplicado
            </DialogTitle>
            <DialogDescription>
              Descarga el último resultado calculado, no el borrador de filtros.
              El archivo incluye resultados individuales y combinados separados,
              metodología, fechas, IGV, solapamientos, detalle y control de
              devoluciones.
            </DialogDescription>
          </DialogHeader>
          <p className="text-sm text-muted-foreground">
            {snapshot?.response.restrictedToStore
              ? "Solo se exportan las cifras devueltas para tu tienda y su posición. No se consultan datos de otras tiendas."
              : "La descarga utiliza exclusivamente los resultados ya calculados; no consulta la base de datos."}
          </p>
          {exportError && (
            <CampaignMessage error>{exportError}</CampaignMessage>
          )}
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={exporting}
              onClick={() => setExportOpen(false)}
            >
              Volver
            </Button>
            <Button
              type="button"
              disabled={exporting || !snapshot}
              onClick={exportExcel}
            >
              {exporting ? "Preparando…" : "Descargar Excel"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
