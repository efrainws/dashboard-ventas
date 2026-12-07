import { useState } from "react";
import { Plus } from "lucide-react";
import { useAuth } from "@/_core/hooks/useAuth";
import { trpc } from "@/lib/trpc";
import { NavigationMenu } from "@/components/NavigationMenu";
import { AccessDenied } from "@/components/AccessDenied";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  canCreateCampaigns,
  canViewCampaigns,
  type CampaignRecord,
} from "@shared/campaigns";
import { MAX_CAMPAIGN_SELECTION } from "@/lib/campaignUi";
import { CampaignList } from "@/components/campaigns/CampaignList";
import { CampaignAnalysis } from "@/components/campaigns/CampaignAnalysis";
import {
  CampaignCancelDialog,
  CampaignForm,
} from "@/components/campaigns/CampaignForm";
import {
  CampaignLoading,
  CampaignMessage,
} from "@/components/campaigns/CampaignControls";

function EditCampaign({
  id,
  user,
  onClose,
  onSaved,
}: {
  id: number;
  user: { id: number; role: string };
  onClose: () => void;
  onSaved: () => void;
}) {
  const detail = trpc.campaigns.getById.useQuery(
    { id },
    { refetchOnWindowFocus: false, staleTime: 0 }
  );
  if (detail.isLoading)
    return (
      <CampaignLoading>Cargando versión actual de la campaña…</CampaignLoading>
    );
  if (detail.error || !detail.data)
    return (
      <CampaignMessage error>
        No pudimos cargar la campaña.{" "}
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => detail.refetch()}
        >
          Reintentar
        </Button>
        <Button type="button" variant="ghost" size="sm" onClick={onClose}>
          Volver
        </Button>
      </CampaignMessage>
    );
  return (
    <CampaignForm
      record={detail.data}
      user={user}
      onClose={onClose}
      onSaved={onSaved}
    />
  );
}
function CampaignWorkspace({
  user,
}: {
  user: { id: number; role: string; assignedStoreCode?: string | null };
}) {
  const [tab, setTab] = useState("list");
  const [selected, setSelected] = useState<CampaignRecord[]>([]);
  const [createOpen, setCreateOpen] = useState(false);
  const [editId, setEditId] = useState<number | null>(null);
  const [cancelRecord, setCancelRecord] = useState<CampaignRecord | null>(null);
  const utils = trpc.useUtils();
  const toggle = (record: CampaignRecord) =>
    setSelected(current =>
      current.some(item => item.id === record.id)
        ? current.filter(item => item.id !== record.id)
        : current.length < MAX_CAMPAIGN_SELECTION
          ? [...current, record]
          : current
    );
  async function saved() {
    const changedId = editId ?? cancelRecord?.id;
    setCreateOpen(false);
    setEditId(null);
    setCancelRecord(null);
    await utils.campaigns.invalidate();
    if (changedId && selected.some(record => record.id === changedId)) {
      try {
        const fresh = await utils.campaigns.getById.fetch({ id: changedId });
        if (fresh)
          setSelected(current =>
            current.map(record => (record.id === changedId ? fresh : record))
          );
      } catch {
        /* Keep the selected ID; the next analysis always re-resolves server records. */
      }
    }
  }
  return (
    <div className="min-h-screen bg-background text-foreground font-sans">
      <NavigationMenu />
      <main className="container py-8 space-y-8">
        <header className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="space-y-2">
            <h1 className="text-3xl font-heading uppercase font-bold tracking-tight">
              Campañas
            </h1>
            <p className="max-w-2xl text-muted-foreground">
              Consulta campañas y mide sus ventas, devoluciones y resultados
              netos con un alcance claro.
            </p>
            <p className="text-sm text-muted-foreground">
              {user.role === "store_user"
                ? "Vista de solo lectura: tus cifras y tu posición entre las tiendas participantes."
                : user.role === "system_specialist"
                  ? "Puedes crear y gestionar todas las campañas."
                  : "Puedes consultar todas las campañas y gestionar únicamente las que creaste."}
            </p>
          </div>
          {canCreateCampaigns(user.role) && (
            <Button type="button" onClick={() => setCreateOpen(true)}>
              <Plus />
              Crear campaña
            </Button>
          )}
        </header>
        <Tabs value={tab} onValueChange={setTab} className="space-y-6">
          <TabsList className="rounded-none">
            <TabsTrigger
              value="list"
              className="rounded-none font-heading uppercase"
            >
              Listado
            </TabsTrigger>
            <TabsTrigger
              value="analysis"
              className="rounded-none font-heading uppercase"
            >
              Análisis
            </TabsTrigger>
          </TabsList>
          <TabsContent
            value="list"
            forceMount
            className="data-[state=inactive]:hidden"
          >
            <CampaignList
              user={user}
              selectedIds={selected.map(record => record.id)}
              onToggle={toggle}
              onEdit={record => setEditId(record.id)}
              onCancel={setCancelRecord}
              onAnalyze={() => setTab("analysis")}
            />
          </TabsContent>
          <TabsContent
            value="analysis"
            forceMount
            className="data-[state=inactive]:hidden"
          >
            <CampaignAnalysis
              records={selected}
              onToggle={toggle}
              isStoreUser={user.role === "store_user"}
              assignedStoreCode={user.assignedStoreCode}
            />
          </TabsContent>
        </Tabs>
        {createOpen && canCreateCampaigns(user.role) && (
          <CampaignForm
            user={user}
            onClose={() => setCreateOpen(false)}
            onSaved={() => {
              void saved();
            }}
          />
        )}
        {editId !== null && (
          <EditCampaign
            id={editId}
            user={user}
            onClose={() => setEditId(null)}
            onSaved={() => {
              void saved();
            }}
          />
        )}
        {cancelRecord && (
          <CampaignCancelDialog
            record={cancelRecord}
            onClose={() => setCancelRecord(null)}
            onSaved={() => {
              void saved();
            }}
          />
        )}
      </main>
    </div>
  );
}
export default function Campaigns() {
  const { user, loading } = useAuth();
  if (loading)
    return (
      <div className="min-h-screen bg-background text-foreground">
        <NavigationMenu />
        <main className="container py-8">
          <CampaignLoading>Cargando tus permisos…</CampaignLoading>
        </main>
      </div>
    );
  if (!user || !canViewCampaigns(user.role))
    return (
      <AccessDenied message="Tu perfil no tiene acceso al módulo de campañas." />
    );
  if (user.role === "store_user" && !user.assignedStoreCode)
    return (
      <AccessDenied message="Necesitas una tienda asignada para consultar campañas. Solicita la revisión de tus permisos." />
    );
  return (
    <CampaignWorkspace
      key={`${user.id}:${user.role}:${user.assignedStoreCode ?? ""}`}
      user={user}
    />
  );
}
