import { useState, useEffect, useMemo, useReducer } from 'react';
import { trpc } from '@/lib/trpc';
import { Button } from '@/components/ui/button';
import { UserManagementTable } from '@/components/users/UserManagementTable';
import { buildUserListInput, canAccessUserManagement, canManageTarget, canQueryUserManagement, getSelectableUserRoles, getUserPageRange, INITIAL_USER_LIST_STATE, USER_ROLE_LABELS as ROLE_LABELS, userListReducer, type ManagedUser as User, type UserPageSize, type UserRole } from '@/lib/userManagement';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useAuth } from '@/_core/hooks/useAuth';
import { useLocation } from 'wouter';
import {
  Loader2,
  UserPlus,
  Mail,
  Search,
  Send,
  X,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react';
import { Checkbox } from '@/components/ui/checkbox';
import { toast as showToast } from 'sonner';
import { NavigationMenu } from '@/components/NavigationMenu';
import { AlertBanner } from '@/components/AlertBanner';

/**
 * Roles que cada tipo de usuario puede crear:
 * - system_specialist → todos excepto supplier_user (se crea desde Administración de Proveedores)
 * - cst_user → solo store_user
 * - commercial_specialist / management_user → ninguno (usan Administración de Proveedores)
 */
const CREATABLE_ROLES: Record<UserRole, UserRole[]> = {
  system_specialist: ['system_specialist', 'operations_specialist', 'cst_user', 'commercial_specialist', 'management_user', 'store_user', 'own_brand_user', 'cashier_coordinator'],
  operations_specialist: ['store_user'],
  cst_user: ['store_user'],
  commercial_specialist: [],
  management_user: [],
  store_user: [],
  supplier_user: [],
  own_brand_user: [],
  cashier_coordinator: [],
};

type DialogMode = 'create' | 'edit' | 'password' | null;

export default function UserManagement() {
  const { user: currentUser, loading: authLoading } = useAuth();
  const [, setLocation] = useLocation();
  const hasAccess = canAccessUserManagement(currentUser?.role);

  useEffect(() => {
    if (!authLoading && (!currentUser || !hasAccess)) setLocation('/');
  }, [authLoading, currentUser, hasAccess, setLocation]);

  if (authLoading) {
    return <div role="status" aria-label="Cargando sesión" className="min-h-screen flex items-center justify-center bg-background"><Loader2 aria-hidden="true" className="h-8 w-8 animate-spin motion-reduce:animate-none text-foreground" /></div>;
  }
  if (!currentUser || !hasAccess) return null;

  // Remontar al cambiar identidad/rol fuerza la consulta fresca y cierra diálogos anteriores.
  return <UserManagementContent key={`${currentUser.id}:${currentUser.role}`} currentUser={currentUser} />;
}

function UserManagementContent({ currentUser }: { currentUser: NonNullable<ReturnType<typeof useAuth>['user']> }) {
  const utils = trpc.useUtils();

  const [dialogMode, setDialogMode] = useState<DialogMode>(null);
  const [selectedUser, setSelectedUser] = useState<User | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<User | null>(null);
  const [supplierSearch, setSupplierSearch] = useState('');
  const [supplierSearchInput, setSupplierSearchInput] = useState('');
  const [showDomainNoticePreview, setShowDomainNoticePreview] = useState(false);
  const [confirmDomainNotice, setConfirmDomainNotice] = useState(false);
  const [domainNoticeTested, setDomainNoticeTested] = useState(false);
  const [domainNoticeCampaignId, setDomainNoticeCampaignId] = useState<number | null>(null);
  const [domainNoticeViewport, setDomainNoticeViewport] = useState<'desktop' | 'mobile'>('desktop');
  const [activationResendTarget, setActivationResendTarget] = useState<User | null>(null);
  const [resetPasswordOnActivation, setResetPasswordOnActivation] = useState(false);

  const currentRole = currentUser.role as UserRole;
  const queriesEnabled = canQueryUserManagement(currentRole, false);
  const [listState, dispatchList] = useReducer(userListReducer, INITIAL_USER_LIST_STATE);
  const [nameInput, setNameInput] = useState('');
  const [emailInput, setEmailInput] = useState('');
  const searchPending = nameInput.trim() !== listState.name || emailInput.trim() !== listState.email;

  const [formData, setFormData] = useState({
    username: '',
    password: '',
    confirmPassword: '',
    name: '',
    email: '',
    role: 'store_user' as UserRole,
    assignedStoreCode: '',
    assignedSupplierId: '',
    sendWelcomeEmail: true,
    notifyUser: true,
  });

  const userListInput = useMemo(() => buildUserListInput(listState), [listState]);

  // Queries
  const usersQuery = trpc.users.listUsers.useQuery(userListInput, {
    enabled: queriesEnabled && !searchPending,
    placeholderData: undefined,
    staleTime: 0,
    refetchOnMount: 'always',
    retry: false,
  });
  const { data: branchesData, error: branchesError } = trpc.users.getBranches.useQuery(undefined, { enabled: queriesEnabled, retry: false });
  const { data: suppliersData, isLoading: suppliersLoading } = trpc.users.getSuppliers.useQuery(
    { search: supplierSearch },
    { enabled: queriesEnabled && currentRole === 'system_specialist' && dialogMode === 'edit' && formData.role === 'supplier_user' }
  );
  const domainNoticePreview = trpc.users.previewDomainChangeNotice.useQuery(undefined, {
    enabled: queriesEnabled && showDomainNoticePreview && currentRole === 'system_specialist',
    retry: false,
  });

  useEffect(() => {
    const timer = setTimeout(() => dispatchList({ type: 'search', name: nameInput, email: emailInput }), 300);
    return () => clearTimeout(timer);
  }, [nameInput, emailInput]);

  const usersLoading = searchPending || usersQuery.isLoading || usersQuery.isFetching;
  const usersData = !usersLoading && !usersQuery.error && usersQuery.data?.success ? usersQuery.data : undefined;

  // Después de eliminar una fila, recuperar una página válida si el total disminuyó.
  useEffect(() => {
    if (usersData && listState.page > Math.max(1, usersData.totalPages)) {
      dispatchList({ type: 'page', page: Math.max(1, usersData.totalPages) });
    }
  }, [usersData, listState.page]);

  // Debounce supplier search
  useEffect(() => {
    const timer = setTimeout(() => {
      setSupplierSearch(supplierSearchInput);
    }, 400);
    return () => clearTimeout(timer);
  }, [supplierSearchInput]);

  // Mutations
  const createMutation = trpc.users.createUser.useMutation({
    onSuccess: (data) => {
      if (data.emailSent) {
        showToast.success('Usuario creado y correo de activación enviado', {
          description: 'El usuario recibirá el enlace de activación por email.',
          icon: <Mail aria-hidden="true" className="h-4 w-4" />,
        });
      } else {
        showToast.success('Usuario creado exitosamente');
      }
      utils.users.listUsers.invalidate();
      closeDialog();
    },
    onError: (error) => {
      showToast.error(error.message);
    },
  });

  const updateMutation = trpc.users.updateUser.useMutation({
    onSuccess: () => {
      showToast.success('Usuario actualizado exitosamente');
      utils.users.listUsers.invalidate();
      closeDialog();
    },
    onError: (error) => {
      showToast.error(error.message);
    },
  });

  const updatePasswordMutation = trpc.users.updatePassword.useMutation({
    onSuccess: (data) => {
      if (data.emailSent) {
        showToast.success('Contraseña actualizada y notificación enviada', {
          description: 'El usuario recibió un aviso de seguridad sin credenciales.',
          icon: <Mail aria-hidden="true" className="h-4 w-4" />,
        });
      } else {
        showToast.success('Contraseña actualizada exitosamente');
      }
      closeDialog();
    },
    onError: (error) => {
      showToast.error(error.message);
    },
  });

  const deleteMutation = trpc.users.deleteUser.useMutation({
    onSuccess: () => {
      showToast.success('Usuario eliminado exitosamente');
      utils.users.listUsers.invalidate();
      setDeleteTarget(null);
    },
    onError: (error) => {
      showToast.error(error.message);
    },
  });

  const [resendingUserId, setResendingUserId] = useState<number | null>(null);

  const resendActivationMutation = trpc.users.resendActivationEmail.useMutation({
    onSuccess: () => {
      showToast.success('Correo de activación reenviado', {
        description: 'El usuario recibirá el nuevo enlace de activación en su correo.',
        icon: <Mail aria-hidden="true" className="h-4 w-4" />,
      });
      setResendingUserId(null);
      setActivationResendTarget(null);
      setResetPasswordOnActivation(false);
    },
    onError: (error) => {
      showToast.error(error.message);
      setResendingUserId(null);
    },
  });

  const sendDomainNoticeMutation = trpc.users.sendDomainChangeNotice.useMutation({
    onSuccess: (data) => {
      if (data.failedCount === 0) {
        showToast.success('Aviso de cambio de dominio enviado', {
          description: `Se enviaron ${data.sentCount} correos a usuarios con email válido.`,
        });
      } else {
        showToast.warning('El aviso se completó con incidencias', {
          description: `${data.sentCount} enviados y ${data.failedCount} sin entregar.`,
        });
      }
      setConfirmDomainNotice(false);
      setShowDomainNoticePreview(false);
      setDomainNoticeCampaignId(null);
    },
    onError: (error) => {
      showToast.error(error.message);
      setConfirmDomainNotice(false);
    },
  });

  const testDomainNoticeMutation = trpc.users.testDomainChangeNotice.useMutation({
    onSuccess: (data) => {
      setDomainNoticeTested(true);
      setDomainNoticeCampaignId(data.campaignId);
      showToast.success('Correo de prueba enviado', {
        description: `La prueba se envió a ${data.testRecipientEmail}. Revisa el contenido antes de continuar.`,
      });
    },
    onError: (error) => showToast.error(error.message),
  });

  const availableRoles: UserRole[] = CREATABLE_ROLES[currentRole];

  const getDefaultRole = (): UserRole => {
    if (currentRole === 'cst_user') return 'store_user';
    return 'store_user';
  };

  // Los roles de alcance comercial no pueden crear usuarios desde esta página.
  const canCreateUsers = availableRoles.length > 0;

  const openCreateDialog = () => {
    if (!canCreateUsers) return;
    const defaultRole = getDefaultRole();
    setFormData({
      username: '',
      password: '',
      confirmPassword: '',
      name: '',
      email: '',
      role: defaultRole,
      assignedStoreCode: '',
      assignedSupplierId: '',
      sendWelcomeEmail: true,
      notifyUser: true,
    });
    setSupplierSearchInput('');
    setSupplierSearch('');
    setDialogMode('create');
  };

  const openEditDialog = (user: User) => {
    if (!canManageTarget(currentRole, user.role)) return;
    setSelectedUser(user);
    setFormData({
      username: user.username || '',
      password: '',
      confirmPassword: '',
      name: user.name || '',
      email: user.email || '',
      role: user.role,
      assignedStoreCode: user.assignedStoreCode || '',
      assignedSupplierId: user.assignedSupplierId || '',
      sendWelcomeEmail: false,
      notifyUser: false,
    });
    setSupplierSearchInput('');
    setSupplierSearch('');
    setDialogMode('edit');
  };

  const openPasswordDialog = (user: User) => {
    if (!canManageTarget(currentRole, user.role)) return;
    setSelectedUser(user);
    setFormData({
      ...formData,
      password: '',
      confirmPassword: '',
      notifyUser: false,
    });
    setDialogMode('password');
  };

  const closeDialog = () => {
    setDialogMode(null);
    setSelectedUser(null);
    setSupplierSearchInput('');
    setSupplierSearch('');
    setFormData({
      username: '',
      password: '',
      confirmPassword: '',
      name: '',
      email: '',
      role: getDefaultRole(),
      assignedStoreCode: '',
      assignedSupplierId: '',
      sendWelcomeEmail: true,
      notifyUser: true,
    });
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();

    if (dialogMode === 'create' && !availableRoles.includes(formData.role)) return;
    if ((dialogMode === 'edit' || dialogMode === 'password') && (!selectedUser || !canManageTarget(currentRole, selectedUser.role))) return;
    if (dialogMode === 'edit' && !canManageTarget(currentRole, formData.role)) return;

    // Validación frontend: proveedor obligatorio para supplier_user
    if (formData.role === 'supplier_user' && !formData.assignedSupplierId) {
      showToast.error('Debes seleccionar un proveedor para este tipo de usuario');
      return;
    }

    if (dialogMode === 'create') {
      createMutation.mutate({
        username: formData.username,
        password: formData.password,
        name: formData.name,
        email: formData.email,
        role: formData.role,
        assignedStoreCode: formData.role === 'store_user' ? formData.assignedStoreCode : undefined,
        assignedSupplierId: formData.role === 'supplier_user' ? formData.assignedSupplierId : undefined,
        sendWelcomeEmail: formData.sendWelcomeEmail,
      });
    } else if (dialogMode === 'edit' && selectedUser) {
      updateMutation.mutate({
        id: selectedUser.id,
        username: formData.username || undefined,
        name: formData.name || undefined,
        email: formData.email || undefined,
        role: formData.role,
        assignedStoreCode: formData.role === 'store_user' ? (formData.assignedStoreCode || null) : null,
        assignedSupplierId: formData.role === 'supplier_user' ? (formData.assignedSupplierId || null) : null,
      });
    } else if (dialogMode === 'password' && selectedUser) {
      if (formData.password !== formData.confirmPassword) {
        showToast.error('Las contraseñas no coinciden');
        return;
      }
      updatePasswordMutation.mutate({
        id: selectedUser.id,
        newPassword: formData.password,
        confirmPassword: formData.confirmPassword,
        notifyUser: formData.notifyUser,
      });
    }
  };

  const openDeleteDialog = (user: User) => {
    if (!canManageTarget(currentRole, user.role) || user.id === currentUser.id) return;
    setDeleteTarget(user);
  };

  const handleDelete = () => {
    if (!deleteTarget || !canManageTarget(currentRole, deleteTarget.role) || deleteTarget.id === currentUser.id) return;
    deleteMutation.mutate({ id: deleteTarget.id });
  };

  const openActivationDialog = (user: User) => {
    if (!canManageTarget(currentRole, user.role) || !user.email) return;
    setActivationResendTarget(user);
    setResetPasswordOnActivation(false);
  };

  const handleResendActivation = () => {
    if (!activationResendTarget || !activationResendTarget.email || !canManageTarget(currentRole, activationResendTarget.role)) return;
    setResendingUserId(activationResendTarget.id);
    resendActivationMutation.mutate({ id: activationResendTarget.id, resetPassword: resetPasswordOnActivation });
  };

  const getStoreName = (sapId: string | null) => {
    if (!sapId) return '-';
    const branch = branchesData?.branches.find(b => b.sap_id === sapId);
    return branch ? `${branch.name} (${sapId})` : sapId;
  };

  const isSubmitDisabled =
    createMutation.isPending ||
    updateMutation.isPending ||
    (formData.role === 'store_user' && !formData.assignedStoreCode) ||
    (formData.role === 'supplier_user' && !formData.assignedSupplierId);

  // Etiqueta de restricción según rol
  const managerHint =
    currentRole === 'cst_user'
      ? 'Solo puedes gestionar Usuarios Tienda'
      : currentRole === 'operations_specialist'
        ? 'Puedes ver Usuarios Tienda y Especialistas de Operaciones. Solo puedes crear y gestionar Usuarios Tienda; los Especialistas de Operaciones son de solo lectura.'
      : null;

  const selectableRoles = getSelectableUserRoles(currentRole);
  const filtersActive = !!nameInput || !!emailInput || listState.role !== 'all' || listState.assignedStoreCode !== 'all';
  const pageRange = getUserPageRange(usersData?.total ?? 0, usersData?.page ?? listState.page, usersData?.pageSize ?? listState.pageSize, usersData?.users.length ?? 0);
  const listError = usersQuery.error || (usersQuery.data && !usersQuery.data.success)
    ? 'No pudimos cargar los usuarios. Intenta nuevamente.'
    : undefined;

  const clearUserFilters = () => {
    setNameInput('');
    setEmailInput('');
    dispatchList({ type: 'clearFilters' });
  };

  return (
    <div className="min-h-screen bg-background">
      <NavigationMenu />
      <div className="container py-8 space-y-8">
        {/* Header */}
        <div className="flex flex-col gap-4 lg:flex-row lg:justify-between lg:items-start">
          <div className="flex flex-col space-y-2">
            <h1 className="text-3xl font-heading uppercase font-bold tracking-tight text-foreground">
              ADMINISTRACIÓN DE USUARIOS
            </h1>
            <p className="text-muted-foreground">
              Gestiona los usuarios del sistema y sus permisos
            </p>
            {managerHint && <p className="max-w-2xl border-l-2 border-border pl-3 text-sm text-muted-foreground">{managerHint}</p>}
          </div>
          <div className="flex flex-wrap items-center justify-end gap-2">
            {currentRole === 'system_specialist' && (
              <Button variant="outline" onClick={() => {
                setDomainNoticeTested(false);
                setDomainNoticeCampaignId(null);
                setDomainNoticeViewport('desktop');
                setShowDomainNoticePreview(true);
              }}>
                <Mail className="mr-2 h-4 w-4" />
                Avisar cambio de dominio
              </Button>
            )}
            {canCreateUsers && (
              <Button
                onClick={openCreateDialog}
                className="bg-primary hover:bg-primary/90 text-primary-foreground"
              >
                <UserPlus className="mr-2 h-4 w-4" />
                Nuevo Usuario
              </Button>
            )}
          </div>
        </div>

        <Dialog
          open={showDomainNoticePreview}
          onOpenChange={(open) => {
            if (!sendDomainNoticeMutation.isPending) {
              setShowDomainNoticePreview(open);
              if (!open) {
                setConfirmDomainNotice(false);
                setDomainNoticeTested(false);
                setDomainNoticeCampaignId(null);
              }
            }
          }}
        >
          <DialogContent className="ff-dialog-viewport !w-[calc(100vw-1rem)] !max-w-6xl sm:!max-w-6xl">
            <DialogHeader className="ff-dialog-fixed-header">
              <DialogTitle className="font-heading uppercase">Previsualizar aviso de cambio de dominio</DialogTitle>
              <DialogDescription>
                Revisa el dominio, contenido y cantidad de destinatarios antes de confirmar el envío.
              </DialogDescription>
            </DialogHeader>

            <div className="ff-dialog-scroll-body">
              {domainNoticePreview.isLoading && (
                <div className="flex items-center justify-center py-12">
                  <Loader2 className="h-6 w-6 animate-spin" />
                </div>
              )}

              {domainNoticePreview.error && (
                <AlertBanner variant="error" title="No pudimos generar la previsualización">
                  {domainNoticePreview.error.message}
                </AlertBanner>
              )}

              {domainNoticePreview.data && (
                <div className="space-y-4">
                <AlertBanner variant="info" title="Envío manual y protegido">
                  Los destinatarios y la URL se resuelven desde el backend. Primero envía una prueba a tu correo autorizado; después podrás confirmar esta campaña. Puedes crear otra campaña para el mismo dominio, siempre con una nueva prueba y confirmación.
                </AlertBanner>

                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="border border-border bg-muted/30 p-3">
                    <p className="text-xs text-muted-foreground">Dominio público</p>
                    <p className="mt-1 break-all text-sm font-medium">{domainNoticePreview.data.publicUrl}</p>
                  </div>
                  <div className="border border-border bg-muted/30 p-3">
                    <p className="text-xs text-muted-foreground">Destinatarios válidos</p>
                    <p className="mt-1 text-sm font-medium">{domainNoticePreview.data.recipientCount} usuarios</p>
                    {domainNoticePreview.data.excludedCount > 0 && (
                      <p className="mt-1 text-xs text-muted-foreground">{domainNoticePreview.data.excludedCount} registro(s) sin correo válido no recibirán el aviso.</p>
                    )}
                  </div>
                  <div className="border border-border bg-muted/30 p-3">
                    <p className="text-xs text-muted-foreground">Remitente</p>
                    <p className="mt-1 text-sm font-medium">{domainNoticePreview.data.sender.name}</p>
                    <p className="text-xs text-muted-foreground">{domainNoticePreview.data.sender.email}</p>
                  </div>
                  <div className="border border-border bg-muted/30 p-3">
                    <p className="text-xs text-muted-foreground">Asunto</p>
                    <p className="mt-1 text-sm font-medium">{domainNoticePreview.data.subject}</p>
                  </div>
                </div>

                <div className="border border-border bg-background p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-xs font-medium text-muted-foreground">Vista aislada del correo</p>
                    <div className="flex gap-1" role="group" aria-label="Tamaño de previsualización">
                      <Button size="sm" variant={domainNoticeViewport === 'desktop' ? 'default' : 'outline'} onClick={() => setDomainNoticeViewport('desktop')}>Escritorio</Button>
                      <Button size="sm" variant={domainNoticeViewport === 'mobile' ? 'default' : 'outline'} onClick={() => setDomainNoticeViewport('mobile')}>Móvil</Button>
                    </div>
                  </div>
                  <div className="mt-3 overflow-auto border border-border bg-muted/20 p-3">
                    <iframe
                      title="Previsualización del aviso de cambio de dominio"
                      sandbox=""
                      srcDoc={domainNoticePreview.data.htmlContent}
                      className={`mx-auto block min-h-[470px] border border-border bg-white ${domainNoticeViewport === 'mobile' ? 'w-[360px]' : 'w-[600px] max-w-full'}`}
                    />
                  </div>
                  <details className="mt-3">
                    <summary className="cursor-pointer text-xs font-medium text-muted-foreground">Ver versión de texto</summary>
                    <pre className="mt-3 whitespace-pre-wrap font-sans text-sm leading-6 text-foreground">{domainNoticePreview.data.textContent}</pre>
                  </details>
                </div>
                </div>
              )}
            </div>

            <DialogFooter className="ff-dialog-fixed-footer">
              <Button variant="outline" onClick={() => setShowDomainNoticePreview(false)} disabled={sendDomainNoticeMutation.isPending}>
                Cancelar
              </Button>
              <Button
                type="button"
                variant="outline"
                onClick={() => testDomainNoticeMutation.mutate()}
                disabled={!domainNoticePreview.data?.canSend || domainNoticeTested || testDomainNoticeMutation.isPending || sendDomainNoticeMutation.isPending}
              >
                {testDomainNoticeMutation.isPending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Mail className="mr-2 h-4 w-4" />}
                {domainNoticeTested ? 'Prueba enviada' : 'Enviar prueba'}
              </Button>
              <Button
                type="button"
                onClick={() => setConfirmDomainNotice(true)}
                disabled={!domainNoticePreview.data?.canSend || !domainNoticeTested || !domainNoticeCampaignId || testDomainNoticeMutation.isPending || sendDomainNoticeMutation.isPending}
              >
                <Send className="mr-2 h-4 w-4" />
                Continuar a confirmación
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        <AlertDialog open={confirmDomainNotice} onOpenChange={setConfirmDomainNotice}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle className="font-heading uppercase">¿Enviar aviso a todos los usuarios con correo válido?</AlertDialogTitle>
              <AlertDialogDescription>
                Ya se envió una prueba a tu correo autorizado. Al confirmar, el aviso se enviará a {domainNoticePreview.data?.recipientCount ?? 0} usuario(s) desde {domainNoticePreview.data?.sender.email ?? 'notificaciones@florayfauna.pe'} con la URL {domainNoticePreview.data?.publicUrl ?? 'publicada'}. Esta campaña queda registrada; podrás iniciar otra campaña para el mismo dominio con una nueva prueba y confirmación.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel disabled={sendDomainNoticeMutation.isPending}>Volver</AlertDialogCancel>
              <AlertDialogAction
                onClick={(event) => {
                  event.preventDefault();
                  if (domainNoticeCampaignId) {
                    sendDomainNoticeMutation.mutate({ campaignId: domainNoticeCampaignId });
                  }
                }}
                disabled={sendDomainNoticeMutation.isPending || !domainNoticeCampaignId}
              >
                {sendDomainNoticeMutation.isPending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Send className="mr-2 h-4 w-4" />}
                Confirmar envío
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>

        <section aria-label="Filtros de usuarios" className="space-y-4 border border-border bg-card p-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <div className="min-w-0 space-y-1.5">
              <Label htmlFor="user-name-filter" className="font-heading uppercase text-xs text-muted-foreground">Nombre</Label>
              <Input id="user-name-filter" type="search" placeholder="Buscar por nombre" value={nameInput} maxLength={200} onChange={(event) => {
                setNameInput(event.target.value);
                dispatchList({ type: 'page', page: 1 });
              }} />
            </div>
            <div className="min-w-0 space-y-1.5">
              <Label htmlFor="user-email-filter" className="font-heading uppercase text-xs text-muted-foreground">Correo electrónico</Label>
              <Input id="user-email-filter" type="search" placeholder="Buscar por correo" value={emailInput} maxLength={320} onChange={(event) => {
                setEmailInput(event.target.value);
                dispatchList({ type: 'page', page: 1 });
              }} />
            </div>
            <div className="min-w-0 space-y-1.5">
              <Label htmlFor="user-role-filter" className="font-heading uppercase text-xs text-muted-foreground">Tipo de usuario</Label>
              <Select value={listState.role} onValueChange={(value) => dispatchList({ type: 'role', role: value as UserRole | 'all' })}>
                <SelectTrigger id="user-role-filter" className="w-full min-w-0 [&>span]:truncate">
                  <SelectValue placeholder="Todos los tipos" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">Todos los tipos</SelectItem>
                  {selectableRoles.map(role => <SelectItem key={role} value={role}>{ROLE_LABELS[role]}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="min-w-0 space-y-1.5">
              <Label htmlFor="user-store-filter" className="font-heading uppercase text-xs text-muted-foreground">Tienda asignada</Label>
              <Select value={listState.assignedStoreCode} onValueChange={(value) => dispatchList({ type: 'store', assignedStoreCode: value })}>
                <SelectTrigger id="user-store-filter" className="w-full min-w-0 [&>span]:truncate">
                  <SelectValue placeholder="Todas las tiendas" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">Todas las tiendas</SelectItem>
                  {branchesData?.branches.map(branch => <SelectItem key={branch.sap_id} value={branch.sap_id}>{branch.name} ({branch.sap_id})</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
          </div>
          {branchesError && <p role="alert" className="text-sm text-destructive">No pudimos cargar las tiendas. Los demás filtros siguen disponibles.</p>}
          {filtersActive && <Button type="button" variant="outline" size="sm" onClick={clearUserFilters}><X aria-hidden="true" className="mr-1.5 h-4 w-4" />Limpiar filtros</Button>}
        </section>

        <section aria-label="Listado de usuarios" className="space-y-4 min-w-0">
          <div aria-live="polite" role="status" className="text-sm text-muted-foreground">
            {usersLoading ? 'Actualizando resultados…' : usersData ? `Mostrando ${pageRange.from}–${pageRange.to} de ${usersData.total} ${usersData.total === 1 ? 'usuario' : 'usuarios'}` : 'Resultados no disponibles'}
          </div>
          <UserManagementTable
            users={usersData?.users ?? []}
            currentRole={currentRole}
            currentUserId={currentUser.id}
            sortBy={listState.sortBy}
            sortDirection={listState.sortDirection}
            loading={usersLoading}
            errorMessage={listError}
            resendingUserId={resendingUserId}
            getStoreName={getStoreName}
            onSort={(sortBy) => dispatchList({ type: 'sort', sortBy })}
            onRetry={() => { void usersQuery.refetch(); }}
            onEdit={openEditDialog}
            onPassword={openPasswordDialog}
            onDelete={openDeleteDialog}
            onResend={openActivationDialog}
          />
          <nav aria-label="Paginación de usuarios" className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-3">
              <Label htmlFor="user-page-size" className="font-heading uppercase text-xs text-muted-foreground">Filas por página</Label>
              <Select value={String(listState.pageSize)} onValueChange={(value) => dispatchList({ type: 'pageSize', pageSize: Number(value) as UserPageSize })}>
                <SelectTrigger id="user-page-size" className="w-20"><SelectValue /></SelectTrigger>
                <SelectContent>{[25, 50, 100].map(size => <SelectItem key={size} value={String(size)}>{size}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <span className="text-sm text-muted-foreground">{usersData ? (usersData.totalPages === 0 ? 'Sin páginas' : `Página ${usersData.page} de ${usersData.totalPages}`) : `Página ${listState.page}`}</span>
              <Button type="button" variant="outline" size="sm" aria-label="Página anterior" disabled={usersLoading || !usersData || listState.page <= 1} onClick={() => dispatchList({ type: 'page', page: listState.page - 1 })}><ChevronLeft aria-hidden="true" className="h-4 w-4" />Anterior</Button>
              <Button type="button" variant="outline" size="sm" aria-label="Página siguiente" disabled={usersLoading || !usersData || listState.page >= usersData.totalPages} onClick={() => dispatchList({ type: 'page', page: listState.page + 1 })}>Siguiente<ChevronRight aria-hidden="true" className="h-4 w-4" /></Button>
            </div>
          </nav>
        </section>
      </div>

      <AlertDialog
        open={!!activationResendTarget}
        onOpenChange={(open) => {
          if (!open && !resendActivationMutation.isPending) {
            setActivationResendTarget(null);
            setResetPasswordOnActivation(false);
          }
        }}
      >
        <AlertDialogContent className="sm:max-w-[520px]">
          <AlertDialogHeader>
            <AlertDialogTitle className="font-heading uppercase">Reenviar activación</AlertDialogTitle>
            <AlertDialogDescription>
              Se enviará un nuevo enlace de activación a {activationResendTarget?.email}. Los enlaces anteriores quedarán invalidados.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <div className="space-y-3 py-2">
            <label htmlFor="reset-password-on-activation" className="flex cursor-pointer items-start gap-3 rounded-none border border-border bg-muted/30 p-3">
              <Checkbox
                id="reset-password-on-activation"
                checked={resetPasswordOnActivation}
                onCheckedChange={(checked) => setResetPasswordOnActivation(checked === true)}
                disabled={resendActivationMutation.isPending}
              />
              <span className="space-y-1 text-sm leading-relaxed">
                <span className="block font-semibold text-foreground">Reiniciar contraseña</span>
                <span className="block text-muted-foreground">Invalida la contraseña actual y permite crear una nueva mediante el enlace de activación.</span>
              </span>
            </label>
            {resetPasswordOnActivation && (
              <AlertBanner variant="warning">
                Por seguridad, no se envía una contraseña temporal por correo. El enlace de un solo uso permitirá establecer una contraseña nueva.
              </AlertBanner>
            )}
          </div>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={resendActivationMutation.isPending}>Cancelar</AlertDialogCancel>
            <Button
              type="button"
              disabled={!activationResendTarget || resendActivationMutation.isPending}
              onClick={handleResendActivation}
            >
              {resendActivationMutation.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Enviar enlace
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Dialog para Crear/Editar Usuario */}
      <Dialog open={dialogMode === 'create' || dialogMode === 'edit'} onOpenChange={closeDialog}>
        <DialogContent className="sm:max-w-[480px]">
          <form onSubmit={handleSubmit}>
            <DialogHeader>
              <DialogTitle className="text-foreground font-heading uppercase">
                {dialogMode === 'create' ? 'Crear Nuevo Usuario' : 'Editar Usuario'}
              </DialogTitle>
              <DialogDescription>
                {dialogMode === 'create'
                  ? 'Completa la información para crear un nuevo usuario'
                  : 'Actualiza la información del usuario'}
              </DialogDescription>
            </DialogHeader>
            <div className="grid gap-4 py-4">


              {dialogMode === 'create' && (
                <div className="grid gap-2">
                  <Label htmlFor="password" className="font-heading uppercase">Contraseña temporal</Label>
                  <Input
                    id="password"
                    type="password"
                    value={formData.password}
                    onChange={(e) => setFormData({ ...formData, password: e.target.value })}
                    required
                  />
                  <AlertBanner variant="warning">
                    <strong>Esta contraseña no se enviará por correo.</strong>{' '}Debes compartirla con el nuevo usuario por otro medio (mensaje directo, llamada, etc.). El usuario deberá cambiarla al activar su cuenta.
                  </AlertBanner>
                </div>
              )}

              <div className="grid gap-2">
                <Label htmlFor="name" className="font-heading uppercase">Nombre Completo</Label>
                <Input
                  id="name"
                  value={formData.name}
                  onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                  required
                />
              </div>

              <div className="grid gap-2">
                <Label htmlFor="email" className="font-heading uppercase">Correo electrónico <span className="text-destructive">*</span></Label>
                <Input
                  id="email"
                  type="email"
                  value={formData.email}
                  onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                  required
                  placeholder="correo@empresa.com"
                />
              </div>

              {/* Selector de Rol */}
              <div className="grid gap-2">
                <Label htmlFor="role" className="font-heading uppercase">Tipo de Usuario</Label>
                <Select
                  value={formData.role}
                  onValueChange={(value: UserRole) => {
                    setFormData({
                      ...formData,
                      role: value,
                      assignedStoreCode: value !== 'store_user' ? '' : formData.assignedStoreCode,
                      assignedSupplierId: value !== 'supplier_user' ? '' : formData.assignedSupplierId,
                    });
                    setSupplierSearchInput('');
                    setSupplierSearch('');
                  }}
                  disabled={currentRole !== 'system_specialist'}
                >
                  <SelectTrigger id="role">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {availableRoles.map((role) => (
                      <SelectItem key={role} value={role}><span>
                        {ROLE_LABELS[role]}
                      </span></SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              {/* Selector de Tienda — solo para store_user */}
              {formData.role === 'store_user' && (
                <div className="grid gap-2">
                  <Label htmlFor="assignedStore" className="font-heading uppercase">
                    Tienda Asignada <span className="text-destructive">*</span>
                  </Label>
                  <Select
                    value={formData.assignedStoreCode}
                    onValueChange={(value) => setFormData({ ...formData, assignedStoreCode: value })}
                    required
                  >
                    <SelectTrigger id="assignedStore">
                      <SelectValue placeholder="Seleccionar tienda..." />
                    </SelectTrigger>
                    <SelectContent>
                      {branchesData?.branches.map((branch) => (
                        <SelectItem key={branch.sap_id} value={branch.sap_id}><span>
                          {branch.name} — {branch.sap_id}
                        </span></SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <p className="text-xs text-muted-foreground">
                    El usuario solo podrá ver información de esta tienda.
                  </p>
                </div>
              )}

              {/* Selector de Proveedor — solo para supplier_user */}
              {formData.role === 'supplier_user' && (
                <div className="grid gap-2">
                  <Label htmlFor="supplierSearch" className="font-heading uppercase">
                    Proveedor Asignado <span className="text-destructive">*</span>
                  </Label>
                  {/* Búsqueda por RUC */}
                  <div className="relative">
                    <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground pointer-events-none" />
                    <Input
                      id="supplierSearch"
                      placeholder="Buscar por RUC..."
                      value={supplierSearchInput}
                      onChange={(e) => setSupplierSearchInput(e.target.value)}
                      className="pl-9"
                    />
                  </div>
                  {/* Lista de resultados */}
                  <Select
                    value={formData.assignedSupplierId}
                    onValueChange={(value) => setFormData({ ...formData, assignedSupplierId: value })}
                  >
                    <SelectTrigger id="assignedSupplier">
                      <SelectValue placeholder={suppliersLoading ? 'Cargando...' : 'Seleccionar proveedor...'} />
                    </SelectTrigger>
                    <SelectContent>
                      {suppliersLoading ? (
                        <div className="flex items-center justify-center py-4">
                          <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
                        </div>
                      ) : suppliersData?.suppliers.length === 0 ? (
                        <div className="py-4 text-center text-sm text-muted-foreground">
                          No se encontraron proveedores
                        </div>
                      ) : (
                        suppliersData?.suppliers.map((supplier) => (
                          <SelectItem key={supplier.id} value={supplier.id}><span>
                            {supplier.ruc} — {supplier.name}
                          </span></SelectItem>
                        ))
                      )}
                    </SelectContent>
                  </Select>
                  <p className="text-xs text-muted-foreground">
                    El usuario solo tendrá acceso al portal de proveedores con este proveedor asignado.
                  </p>
                </div>
              )}

              {/* Opción de enviar email de activación */}
              {dialogMode === 'create' && (
                <div className="flex items-start gap-3 rounded-lg border border-border bg-muted/50 p-3">
                  <Checkbox
                    id="sendWelcomeEmail"
                    checked={formData.sendWelcomeEmail}
                    onCheckedChange={(checked) =>
                      setFormData({ ...formData, sendWelcomeEmail: !!checked })
                    }
                    disabled={!formData.email}
                    className="mt-0.5"
                  />
                  <div className="grid gap-0.5">
                    <label
                      htmlFor="sendWelcomeEmail"
                      className="flex items-center gap-1.5 text-sm font-medium text-foreground cursor-pointer"
                    >
                      <Mail className="h-3.5 w-3.5" />
                      Enviar correo de activación
                    </label>
                    <p className="text-xs text-muted-foreground">
                      {formData.email
                        ? 'Se enviará el enlace de activación al email indicado.'
                        : 'Ingresa un email para habilitar esta opción.'}
                    </p>
                  </div>
                </div>
              )}
            </div>

            <DialogFooter>
              <Button type="button" variant="outline" onClick={closeDialog}>
                Cancelar
              </Button>
              <Button
                type="submit"
                className="bg-primary hover:bg-primary/90 text-primary-foreground"
                disabled={isSubmitDisabled}
              >
                {(createMutation.isPending || updateMutation.isPending) && (
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                )}
                {dialogMode === 'create' ? 'Crear Usuario' : 'Guardar Cambios'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Dialog para Cambiar Contraseña */}
      <Dialog open={dialogMode === 'password'} onOpenChange={closeDialog}>
        <DialogContent className="sm:max-w-[425px]">
          <form onSubmit={handleSubmit}>
            <DialogHeader>
              <DialogTitle className="text-foreground font-heading uppercase">Cambiar Contraseña</DialogTitle>
              <DialogDescription>
                Ingresa la nueva contraseña para {selectedUser?.name}
              </DialogDescription>
            </DialogHeader>
            <div className="grid gap-4 py-4">
              <div className="grid gap-2">
                <Label htmlFor="newPassword" className="font-heading uppercase">Nueva Contraseña</Label>
                <Input
                  id="newPassword"
                  type="password"
                  value={formData.password}
                  onChange={(e) => setFormData({ ...formData, password: e.target.value })}
                  required
                  minLength={12}
                />
                <p className="text-xs text-muted-foreground">
                  Mínimo 12 caracteres, con mayúscula, minúscula y número.
                </p>
              </div>
              <div className="grid gap-2">
                <Label htmlFor="confirmPassword" className="font-heading uppercase">Confirmar nueva contraseña</Label>
                <Input
                  id="confirmPassword"
                  type="password"
                  value={formData.confirmPassword}
                  onChange={(e) => setFormData({ ...formData, confirmPassword: e.target.value })}
                  required
                  minLength={12}
                />
              </div>
              <div className="flex items-start gap-3 rounded-lg border border-border bg-muted/50 p-3">
                <Checkbox
                  id="notifyUser"
                  checked={formData.notifyUser}
                  onCheckedChange={(checked) =>
                    setFormData({ ...formData, notifyUser: !!checked })
                  }
                  disabled={!selectedUser?.email}
                  className="mt-0.5"
                />
                <div className="grid gap-0.5">
                  <label
                    htmlFor="notifyUser"
                    className="flex items-center gap-1.5 text-sm font-medium text-foreground cursor-pointer"
                  >
                    <Mail className="h-3.5 w-3.5" />
                    Notificar al usuario por email
                  </label>
                  <p className="text-xs text-muted-foreground">
                    {selectedUser?.email
                      ? `Se enviará un aviso de seguridad a ${selectedUser.email}; la contraseña no se incluirá.`
                      : 'El usuario no tiene email registrado.'}
                  </p>
                </div>
              </div>
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={closeDialog}>
                Cancelar
              </Button>
              <Button
                type="submit"
                className="bg-primary hover:bg-primary/90 text-primary-foreground"
                disabled={updatePasswordMutation.isPending}
              >
                {updatePasswordMutation.isPending && (
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                )}
                Actualizar Contraseña
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Dialog de Confirmación para Eliminar */}
      <AlertDialog open={deleteTarget !== null} onOpenChange={() => setDeleteTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="text-foreground font-heading uppercase">¿Estás seguro?</AlertDialogTitle>
            <AlertDialogDescription>
              Esta acción no se puede deshacer. El usuario será eliminado permanentemente del sistema.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleDelete}
              className="bg-destructive hover:bg-destructive/90 text-destructive-foreground"
              disabled={deleteMutation.isPending}
            >
              {deleteMutation.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Eliminar Usuario
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
