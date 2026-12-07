import { useEffect, useId, useState } from "react";
import { Plus, X } from "lucide-react";
import { toast } from "sonner";
import { trpc } from "@/lib/trpc";
import {
  campaignDraftSchema,
  canManageCampaign,
  type CampaignDraft,
  type CampaignProduct,
  type CampaignRecord,
  CAMPAIGN_TYPE_LABELS,
} from "@shared/campaigns";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  CampaignDatePicker,
  CampaignLoading,
  CampaignMessage,
  CampaignSelect,
} from "./CampaignControls";

function ProductPicker({
  products,
  onChange,
  disabled,
}: {
  products: CampaignProduct[];
  onChange: (products: CampaignProduct[]) => void;
  disabled: boolean;
}) {
  const id = useId();
  const [search, setSearch] = useState("");
  const [debounced, setDebounced] = useState("");
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(search.trim()), 350);
    return () => clearTimeout(timer);
  }, [search]);
  const catalog = trpc.campaigns.catalog.useQuery(
    { search: debounced, limit: 50 },
    {
      enabled: debounced.length >= 2 && !disabled,
      staleTime: 60_000,
      refetchOnWindowFocus: false,
    }
  );
  const selected = new Set(products.map(product => product.id));
  return (
    <section className="space-y-4" aria-labelledby={`${id}-title`}>
      <h3 id={`${id}-title`} className="font-heading uppercase text-lg">
        Productos de la campaña
      </h3>
      <p className="text-sm text-muted-foreground">
        Selecciona al menos un producto. Una selección vacía no representa todo
        el catálogo.
      </p>
      <div className="space-y-2">
        <Label htmlFor={id} className="font-sans">
          Buscar por nombre, código o UPC
        </Label>
        <Input
          id={id}
          value={search}
          onChange={event => setSearch(event.target.value)}
          disabled={disabled}
          placeholder="Escribe al menos 2 caracteres"
          autoComplete="off"
        />
      </div>
      {debounced.length >= 2 && search.trim() === debounced && (
        <>
          {catalog.isFetching && (
            <CampaignLoading>Buscando productos…</CampaignLoading>
          )}
          {catalog.error && (
            <CampaignMessage error>
              No pudimos cargar el catálogo.{" "}
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => catalog.refetch()}
              >
                Reintentar
              </Button>
            </CampaignMessage>
          )}
          {catalog.data && (
            <div
              className="max-h-64 overflow-y-auto border divide-y"
              aria-label="Resultados del catálogo"
            >
              {catalog.data.items.length === 0 && (
                <p className="p-4 text-sm text-muted-foreground">
                  No encontramos productos para esta búsqueda.
                </p>
              )}
              {catalog.data.items.map(product => (
                <div
                  key={product.id}
                  className="flex items-center justify-between gap-3 p-3"
                >
                  <div className="min-w-0 font-sans">
                    <p className="text-sm break-words">{product.name}</p>
                    <p className="text-xs text-muted-foreground">
                      {product.code} · UPC: {product.upc || "Sin UPC"}
                      {product.active === false ? " · Inactivo" : ""}
                    </p>
                  </div>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={
                      disabled ||
                      selected.has(product.id) ||
                      products.length >= 500
                    }
                    onClick={() => onChange([...products, product])}
                    aria-label={`Agregar ${product.name}`}
                  >
                    <Plus className="h-4 w-4" />
                    {selected.has(product.id) ? "Agregado" : "Agregar"}
                  </Button>
                </div>
              ))}
            </div>
          )}
          {catalog.data?.hasMore && (
            <p className="text-sm text-muted-foreground">
              Mostramos hasta 50 coincidencias. Precisa tu búsqueda para
              encontrar otros productos.
            </p>
          )}
        </>
      )}
      <div className="space-y-2">
        <p className="font-sans font-bold text-sm">
          {products.length} de 500 productos seleccionados
        </p>
        <div className="max-h-64 overflow-y-auto border divide-y">
          {products.length === 0 ? (
            <p className="p-4 text-sm text-muted-foreground">
              Todavía no has seleccionado productos.
            </p>
          ) : (
            products.map(product => (
              <div
                key={product.id}
                className="flex items-center justify-between gap-3 p-3"
              >
                <div className="min-w-0 font-sans">
                  <p className="text-sm break-words">{product.name}</p>
                  <p className="text-xs text-muted-foreground">
                    {product.code} · UPC: {product.upc || "Sin UPC"}
                  </p>
                </div>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  disabled={disabled}
                  onClick={() =>
                    onChange(products.filter(item => item.id !== product.id))
                  }
                  aria-label={`Quitar ${product.name}`}
                >
                  <X />
                </Button>
              </div>
            ))
          )}
        </div>
      </div>
    </section>
  );
}

export function CampaignForm({
  record,
  user,
  onClose,
  onSaved,
}: {
  record?: CampaignRecord;
  user: { id: number; role: string };
  onClose: () => void;
  onSaved: () => void;
}) {
  const [draft, setDraft] = useState<CampaignDraft>(() => ({
    name: record?.name ?? "",
    type: record?.type ?? "product_offer",
    startDate: record?.startDate ?? "",
    endDate: record?.endDate ?? "",
    description: record?.description ?? "",
    productIds: record?.products.map(product => product.id) ?? [],
  }));
  const [products, setProducts] = useState<CampaignProduct[]>(
    record?.products ?? []
  );
  const [errors, setErrors] = useState<Record<string, string>>({});
  const create = trpc.campaigns.create.useMutation();
  const update = trpc.campaigns.update.useMutation();
  const pending = create.isPending || update.isPending;
  const editable =
    !record ||
    (record.status !== "cancelled" &&
      canManageCampaign(user, record.createdById));
  const setField = <K extends keyof CampaignDraft>(
    key: K,
    value: CampaignDraft[K]
  ) => setDraft(current => ({ ...current, [key]: value }));
  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (pending || !editable) return;
    const parsed = campaignDraftSchema.safeParse({
      ...draft,
      productIds: products.map(product => product.id),
    });
    if (!parsed.success) {
      setErrors(
        Object.fromEntries(
          parsed.error.issues.map(issue => [
            String(issue.path[0] ?? "form"),
            issue.message,
          ])
        )
      );
      return;
    }
    setErrors({});
    try {
      if (record)
        await update.mutateAsync({
          ...parsed.data,
          id: record.id,
          revision: record.revision,
        });
      else await create.mutateAsync(parsed.data);
      toast.success(record ? "Campaña actualizada." : "Campaña creada.");
      onSaved();
    } catch {
      setErrors({
        form: "No pudimos guardar la campaña. Si otra persona la modificó, cierra y vuelve a abrir para cargar la versión actual. Tus cambios siguen en el formulario.",
      });
    }
  }
  return (
    <Dialog
      open
      onOpenChange={open => {
        if (!open && !pending) onClose();
      }}
    >
      <DialogContent
        className="sm:max-w-3xl max-h-[calc(100dvh-2rem)] flex flex-col p-0 gap-0"
        showCloseButton={!pending}
        onInteractOutside={event => {
          if (pending) event.preventDefault();
        }}
      >
        <DialogHeader className="shrink-0 border-b p-6 pr-12">
          <DialogTitle className="font-heading uppercase">
            {record ? "Editar campaña" : "Crear campaña"}
          </DialogTitle>
          <DialogDescription>
            Define el período y los productos. Puedes programar fechas futuras.
          </DialogDescription>
        </DialogHeader>
        <form
          onSubmit={submit}
          className="flex flex-col min-h-0 overflow-hidden"
        >
          <div className="overflow-y-auto p-6 space-y-6">
            {errors.form && (
              <CampaignMessage error>{errors.form}</CampaignMessage>
            )}
            {!editable && (
              <CampaignMessage error>
                Esta campaña no puede editarse con tus permisos o su estado
                actual.
              </CampaignMessage>
            )}
            <div className="space-y-2">
              <Label htmlFor="campaign-name" className="font-sans">
                Nombre de campaña
              </Label>
              <Input
                id="campaign-name"
                value={draft.name}
                maxLength={255}
                onChange={event => setField("name", event.target.value)}
                disabled={pending || !editable}
                aria-invalid={!!errors.name}
                aria-describedby={
                  errors.name ? "campaign-name-error" : undefined
                }
              />
              {errors.name && (
                <p
                  id="campaign-name-error"
                  className="text-sm text-destructive"
                >
                  {errors.name}
                </p>
              )}
            </div>
            <CampaignSelect
              label="Tipo de campaña"
              value={draft.type}
              onChange={value =>
                setField("type", value as CampaignDraft["type"])
              }
              options={Object.entries(CAMPAIGN_TYPE_LABELS).map(
                ([value, label]) => ({ value, label })
              )}
              disabled={pending || !editable}
            />
            <div className="grid gap-4 sm:grid-cols-2">
              <CampaignDatePicker
                id="campaign-start"
                label="Fecha de inicio"
                value={draft.startDate}
                onChange={value => setField("startDate", value)}
                optional={false}
                error={errors.startDate}
                disabled={pending || !editable}
              />
              <CampaignDatePicker
                id="campaign-end"
                label="Fecha de fin"
                value={draft.endDate}
                onChange={value => setField("endDate", value)}
                min={draft.startDate || undefined}
                optional={false}
                error={errors.endDate}
                disabled={pending || !editable}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="campaign-description" className="font-sans">
                Descripción (opcional)
              </Label>
              <Textarea
                id="campaign-description"
                value={draft.description}
                maxLength={5000}
                onChange={event => setField("description", event.target.value)}
                disabled={pending || !editable}
              />
              {errors.description && (
                <p className="text-sm text-destructive">{errors.description}</p>
              )}
            </div>
            {errors.productIds && (
              <p role="alert" className="text-sm text-destructive">
                {errors.productIds}
              </p>
            )}
            <ProductPicker
              products={products}
              onChange={setProducts}
              disabled={pending || !editable}
            />
          </div>
          <DialogFooter className="sticky bottom-0 shrink-0 border-t bg-card p-4 sm:p-6">
            <Button
              type="button"
              variant="outline"
              disabled={pending}
              onClick={onClose}
            >
              Volver
            </Button>
            <Button type="submit" disabled={pending || !editable}>
              {pending
                ? "Guardando…"
                : record
                  ? "Guardar cambios"
                  : "Crear campaña"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function CampaignCancelDialog({
  record,
  onClose,
  onSaved,
}: {
  record: CampaignRecord;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  const cancel = trpc.campaigns.cancel.useMutation();
  async function confirm() {
    if (cancel.isPending) return;
    if (!reason.trim()) {
      setError("Escribe el motivo de la anulación.");
      return;
    }
    try {
      await cancel.mutateAsync({
        id: record.id,
        revision: record.revision,
        reason: reason.trim(),
      });
      toast.success("Campaña anulada. Su historial se conserva.");
      onSaved();
    } catch {
      setError(
        "No pudimos anular la campaña. Si su versión cambió, vuelve a abrirla antes de intentarlo nuevamente."
      );
    }
  }
  return (
    <Dialog
      open
      onOpenChange={open => {
        if (!open && !cancel.isPending) onClose();
      }}
    >
      <DialogContent
        className="max-h-[calc(100dvh-2rem)] overflow-y-auto"
        showCloseButton={!cancel.isPending}
        onInteractOutside={event => {
          if (cancel.isPending) event.preventDefault();
        }}
      >
        <DialogHeader>
          <DialogTitle className="font-heading uppercase">
            Anular campaña
          </DialogTitle>
          <DialogDescription>
            La campaña dejará de estar vigente. Sus registros y resultados
            históricos se conservan.
          </DialogDescription>
        </DialogHeader>
        <p className="font-sans font-bold break-words">{record.name}</p>
        <div className="space-y-2">
          <Label htmlFor="campaign-cancel-reason" className="font-sans">
            Motivo de anulación
          </Label>
          <Textarea
            id="campaign-cancel-reason"
            value={reason}
            onChange={event => setReason(event.target.value)}
            maxLength={1000}
            disabled={cancel.isPending}
            aria-invalid={!!error}
            aria-describedby={error ? "campaign-cancel-error" : undefined}
          />
        </div>
        {error && (
          <p
            id="campaign-cancel-error"
            role="alert"
            className="text-sm text-destructive"
          >
            {error}
          </p>
        )}
        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            disabled={cancel.isPending}
            onClick={onClose}
          >
            Volver
          </Button>
          <Button
            type="button"
            variant="destructive"
            disabled={cancel.isPending || !reason.trim()}
            onClick={confirm}
          >
            {cancel.isPending ? "Anulando…" : "Confirmar anulación"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
