import { useMemo, useState } from "react";
import type { CampaignRecord, CampaignStatus } from "@shared/campaigns";
import {
  CAMPAIGN_STATUS_LABELS,
  CAMPAIGN_TYPE_LABELS,
  canManageCampaign,
} from "@shared/campaigns";
import { trpc } from "@/lib/trpc";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { dateLabel, MAX_CAMPAIGN_SELECTION } from "@/lib/campaignUi";
import {
  CampaignDatePicker,
  CampaignLoading,
  CampaignMessage,
  CampaignPagination,
  CampaignSelect,
} from "./CampaignControls";

type ListFilters = {
  search: string;
  status: string;
  type: string;
  dateFrom: string;
  dateTo: string;
};
const defaultFilters: ListFilters = {
  search: "",
  status: "all",
  type: "all",
  dateFrom: "",
  dateTo: "",
};
export function CampaignList({
  user,
  selectedIds,
  onToggle,
  onEdit,
  onCancel,
  onAnalyze,
}: {
  user: { id: number; role: string };
  selectedIds: number[];
  onToggle: (record: CampaignRecord) => void;
  onEdit: (record: CampaignRecord) => void;
  onCancel: (record: CampaignRecord) => void;
  onAnalyze: () => void;
}) {
  const [draft, setDraft] = useState(defaultFilters);
  const [filters, setFilters] = useState(defaultFilters);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [error, setError] = useState("");
  const params = useMemo(
    () => ({
      search: filters.search.trim() || undefined,
      status:
        filters.status === "all"
          ? undefined
          : (filters.status as CampaignStatus),
      type:
        filters.type === "all"
          ? undefined
          : (filters.type as CampaignRecord["type"]),
      dateFrom: filters.dateFrom || undefined,
      dateTo: filters.dateTo || undefined,
      page,
      pageSize,
    }),
    [filters, page, pageSize]
  );
  const list = trpc.campaigns.list.useQuery(params, {
    refetchOnWindowFocus: false,
  });
  const update = (key: keyof ListFilters, value: string) =>
    setDraft(current => ({ ...current, [key]: value }));
  function apply(event: React.FormEvent) {
    event.preventDefault();
    if (draft.dateFrom && draft.dateTo && draft.dateFrom > draft.dateTo) {
      setError("La fecha final no puede ser anterior al inicio.");
      return;
    }
    setError("");
    setFilters(draft);
    setPage(1);
    if (JSON.stringify(draft) === JSON.stringify(filters) && page === 1)
      void list.refetch();
  }
  return (
    <div className="space-y-6">
      <Card>
        <CardContent className="pt-5">
          <form onSubmit={apply} className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <div className="space-y-2">
                <Label htmlFor="campaign-list-search" className="font-sans">
                  Nombre de campaña
                </Label>
                <Input
                  id="campaign-list-search"
                  value={draft.search}
                  maxLength={255}
                  onChange={event => update("search", event.target.value)}
                  placeholder="Buscar campañas"
                />
              </div>
              <CampaignSelect
                label="Estado"
                value={draft.status}
                onChange={value => update("status", value)}
                options={[
                  { value: "all", label: "Todos los estados" },
                  ...Object.entries(CAMPAIGN_STATUS_LABELS).map(
                    ([value, label]) => ({ value, label })
                  ),
                ]}
              />
              <CampaignSelect
                label="Tipo"
                value={draft.type}
                onChange={value => update("type", value)}
                options={[
                  { value: "all", label: "Todos los tipos" },
                  ...Object.entries(CAMPAIGN_TYPE_LABELS).map(
                    ([value, label]) => ({ value, label })
                  ),
                ]}
              />
              <CampaignDatePicker
                id="campaign-list-from"
                label="Desde"
                value={draft.dateFrom}
                onChange={value => update("dateFrom", value)}
              />
              <CampaignDatePicker
                id="campaign-list-to"
                label="Hasta"
                value={draft.dateTo}
                onChange={value => update("dateTo", value)}
                min={draft.dateFrom || undefined}
              />
            </div>
            <p className="text-xs text-muted-foreground">
              Filtra por campañas cuyo período coincide con las fechas. Puedes
              consultar campañas pasadas y futuras.
            </p>
            {error && <CampaignMessage error>{error}</CampaignMessage>}
            <div className="flex flex-wrap gap-2">
              <Button type="submit" disabled={list.isFetching}>
                Aplicar filtros
              </Button>
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  setDraft(defaultFilters);
                  setFilters(defaultFilters);
                  setPage(1);
                  setError("");
                }}
              >
                Limpiar filtros
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-sm text-muted-foreground">
          Selecciona entre 1 y {MAX_CAMPAIGN_SELECTION} campañas para analizar.
          La selección se conserva al cambiar de página.
        </p>
        <Button
          type="button"
          variant="outline"
          disabled={!selectedIds.length}
          onClick={onAnalyze}
        >
          Ir al análisis ({selectedIds.length})
        </Button>
      </div>
      <Card>
        <CardContent className="pt-5 space-y-4">
          {list.isLoading && (
            <CampaignLoading>Cargando campañas…</CampaignLoading>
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
              {list.data.items.length === 0 ? (
                <CampaignMessage>
                  Todavía no hay campañas para estos filtros. Cambia los filtros
                  para consultar otros períodos.
                </CampaignMessage>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead className="uppercase">Seleccionar</TableHead>
                      <TableHead className="uppercase">Campaña</TableHead>
                      <TableHead className="uppercase">Tipo</TableHead>
                      <TableHead className="uppercase">Período</TableHead>
                      <TableHead className="uppercase">Estado</TableHead>
                      <TableHead className="uppercase">Productos</TableHead>
                      <TableHead className="uppercase">Creada por</TableHead>
                      <TableHead className="uppercase">Acciones</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {list.data.items.map(record => {
                      const selected = selectedIds.includes(record.id);
                      const canManage =
                        record.status !== "cancelled" &&
                        canManageCampaign(user, record.createdById);
                      return (
                        <TableRow key={record.id}>
                          <TableCell>
                            <Checkbox
                              className="rounded-none"
                              checked={selected}
                              disabled={
                                !selected &&
                                selectedIds.length >= MAX_CAMPAIGN_SELECTION
                              }
                              onCheckedChange={() => onToggle(record)}
                              aria-label={`Seleccionar campaña ${record.name}`}
                            />
                          </TableCell>
                          <TableCell className="whitespace-normal min-w-48">
                            <p className="font-sans font-bold">{record.name}</p>
                            {record.description && (
                              <p className="mt-1 max-w-64 line-clamp-2 text-muted-foreground">
                                {record.description}
                              </p>
                            )}
                            {record.status === "cancelled" &&
                              record.cancellationReason && (
                                <p className="mt-1 text-muted-foreground">
                                  Motivo: {record.cancellationReason}
                                </p>
                              )}
                          </TableCell>
                          <TableCell>
                            {CAMPAIGN_TYPE_LABELS[record.type]}
                          </TableCell>
                          <TableCell>
                            {dateLabel(record.startDate)}
                            <br />
                            {dateLabel(record.endDate)}
                          </TableCell>
                          <TableCell>
                            <Badge
                              variant={
                                record.status === "cancelled"
                                  ? "destructive"
                                  : "secondary"
                              }
                              className="rounded-none font-heading uppercase"
                            >
                              {CAMPAIGN_STATUS_LABELS[record.status]}
                            </Badge>
                          </TableCell>
                          <TableCell>{record.productCount}</TableCell>
                          <TableCell className="whitespace-normal font-sans">
                            {record.createdByName}
                          </TableCell>
                          <TableCell>
                            {canManage ? (
                              <div className="flex flex-wrap gap-2">
                                <Button
                                  type="button"
                                  variant="outline"
                                  size="sm"
                                  onClick={() => onEdit(record)}
                                >
                                  Editar
                                </Button>
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="sm"
                                  className="text-destructive"
                                  onClick={() => onCancel(record)}
                                >
                                  Anular
                                </Button>
                              </div>
                            ) : (
                              <span className="text-muted-foreground">
                                Solo lectura
                              </span>
                            )}
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              )}
              <CampaignPagination
                page={list.data.page}
                pageSize={list.data.pageSize}
                total={list.data.total}
                onPage={setPage}
                onPageSize={value => {
                  setPageSize(value);
                  setPage(1);
                }}
                disabled={list.isFetching}
              />
            </>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
