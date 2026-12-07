import React from 'react';
import { ArrowDown, ArrowUp, ArrowUpDown, Briefcase, Key, Loader2, Package, Pencil, Send, Shield, Store, Trash2, UserRound, WalletCards } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { canManageTarget, getSupplierPresentation, USER_ROLE_LABELS, type ManagedUser, type UserRole, type UserSortBy, type UserSortDirection } from '@/lib/userManagement';

export function SupplierAssignment({ user }: { user: Pick<ManagedUser, 'supplierRuc' | 'supplierBusinessName'> }) {
  const { ruc, businessName } = getSupplierPresentation(user);
  if (!businessName) return <span>{ruc}</span>;
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span tabIndex={0} className="inline-block cursor-help border-b border-dotted border-border outline-none focus-visible:shadow-[var(--shadow-focus)]">
          {ruc}
        </span>
      </TooltipTrigger>
      <TooltipContent side="top" sideOffset={6} className="max-w-xs bg-popover text-popover-foreground font-sans normal-case">
        {businessName}
      </TooltipContent>
    </Tooltip>
  );
}

export function SortableUserHeader({ column, label, sortBy, sortDirection, onSort }: {
  column: UserSortBy;
  label: string;
  sortBy: UserSortBy;
  sortDirection: UserSortDirection;
  onSort: (column: UserSortBy) => void;
}) {
  const active = column === sortBy;
  const nextDirection = active && sortDirection === 'asc' ? 'descendente' : 'ascendente';
  const Icon = active ? (sortDirection === 'asc' ? ArrowUp : ArrowDown) : ArrowUpDown;
  return (
    <TableHead scope="col" aria-sort={active ? (sortDirection === 'asc' ? 'ascending' : 'descending') : 'none'} className="text-foreground font-heading uppercase font-bold">
      <Button type="button" variant="ghost" size="sm" className="-ml-2 px-2" onClick={() => onSort(column)} aria-label={`Ordenar por ${label.toLocaleLowerCase('es-PE')}, ${nextDirection}`}>
        {label}
        <Icon aria-hidden="true" className="h-4 w-4" />
      </Button>
    </TableHead>
  );
}

function RoleIcon({ role }: { role: UserRole }) {
  const Icon = role === 'system_specialist' ? Shield
    : role === 'operations_specialist' ? Briefcase
    : role === 'cst_user' ? UserRound
    : role === 'commercial_specialist' || role === 'management_user' ? Briefcase
    : role === 'supplier_user' ? Package
    : role === 'cashier_coordinator' ? WalletCards
    : Store;
  return <Icon aria-hidden="true" className="h-4 w-4 shrink-0 text-muted-foreground" />;
}

function formatDate(date: ManagedUser['lastSignedIn']) {
  if (!date) return 'Sin acceso registrado';
  const parsed = new Date(date);
  if (Number.isNaN(parsed.getTime())) return 'Sin acceso registrado';
  return parsed.toLocaleDateString('es-PE', { year: 'numeric', month: 'short', day: 'numeric' });
}

export function UserManagementTable({ users, currentRole, currentUserId, sortBy, sortDirection, loading, errorMessage, resendingUserId, getStoreName, onSort, onRetry, onEdit, onPassword, onDelete, onResend }: {
  users: readonly ManagedUser[];
  currentRole: UserRole;
  currentUserId: number;
  sortBy: UserSortBy;
  sortDirection: UserSortDirection;
  loading: boolean;
  errorMessage?: string;
  resendingUserId: number | null;
  getStoreName: (code: string | null) => string;
  onSort: (column: UserSortBy) => void;
  onRetry: () => void;
  onEdit: (user: ManagedUser) => void;
  onPassword: (user: ManagedUser) => void;
  onDelete: (user: ManagedUser) => void;
  onResend: (user: ManagedUser) => void;
}) {
  return (
    <div className="border border-border bg-card" aria-busy={loading}>
      <Table className="min-w-[850px]" aria-label="Usuarios del sistema">
        <TableCaption className="sr-only">Usuarios según los filtros seleccionados. Ordena las columnas con sus encabezados.</TableCaption>
        <TableHeader>
          <TableRow>
            <SortableUserHeader column="email" label="Correo electrónico" sortBy={sortBy} sortDirection={sortDirection} onSort={onSort} />
            <SortableUserHeader column="name" label="Nombre" sortBy={sortBy} sortDirection={sortDirection} onSort={onSort} />
            <SortableUserHeader column="role" label="Rol" sortBy={sortBy} sortDirection={sortDirection} onSort={onSort} />
            <TableHead scope="col" className="text-foreground font-heading uppercase font-bold">Asignación</TableHead>
            <SortableUserHeader column="lastSignedIn" label="Último acceso" sortBy={sortBy} sortDirection={sortDirection} onSort={onSort} />
            <TableHead scope="col" className="text-right text-foreground font-heading uppercase font-bold">Acciones</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {loading ? (
            <TableRow>
              <TableCell colSpan={6} className="py-12 text-center">
                <div role="status" className="flex items-center justify-center gap-3 text-muted-foreground">
                  <Loader2 aria-hidden="true" className="h-5 w-5 animate-spin motion-reduce:animate-none" />
                  Actualizando usuarios…
                </div>
              </TableCell>
            </TableRow>
          ) : errorMessage ? (
            <TableRow>
              <TableCell colSpan={6} className="py-12 text-center">
                <div role="alert" className="space-y-3 whitespace-normal">
                  <p className="text-destructive">{errorMessage}</p>
                  <Button type="button" variant="outline" onClick={onRetry}>Reintentar</Button>
                </div>
              </TableCell>
            </TableRow>
          ) : users.length === 0 ? (
            <TableRow>
              <TableCell colSpan={6} className="py-12 text-center text-sm text-muted-foreground">
                No encontramos usuarios con los filtros seleccionados.
              </TableCell>
            </TableRow>
          ) : users.map(user => {
            const manageable = canManageTarget(currentRole, user.role);
            const identity = user.name || user.email || 'usuario';
            return (
              <TableRow key={user.id}>
                <TableCell className="font-medium">{user.email || '—'}</TableCell>
                <TableCell>{user.name || '—'}</TableCell>
                <TableCell>
                  <div className="flex items-center gap-2">
                    <RoleIcon role={user.role} />
                    <span>{USER_ROLE_LABELS[user.role] ?? user.role}</span>
                  </div>
                </TableCell>
                <TableCell className="text-sm text-muted-foreground">
                  {user.role === 'store_user' ? getStoreName(user.assignedStoreCode)
                    : user.role === 'supplier_user' ? <SupplierAssignment user={user} /> : '—'}
                </TableCell>
                <TableCell>{formatDate(user.lastSignedIn)}</TableCell>
                <TableCell className="text-right">
                  {manageable ? (
                    <div className="flex justify-end gap-1">
                      <Button type="button" variant="ghost" size="icon" aria-label={`Editar ${identity}`} onClick={() => onEdit(user)}>
                        <Pencil aria-hidden="true" className="h-4 w-4" />
                      </Button>
                      <Button type="button" variant="ghost" size="icon" aria-label={`Cambiar contraseña de ${identity}`} onClick={() => onPassword(user)}>
                        <Key aria-hidden="true" className="h-4 w-4" />
                      </Button>
                      {user.email && (
                        <Button type="button" variant="ghost" size="icon" aria-label={`Reenviar activación a ${identity}`} onClick={() => onResend(user)} disabled={resendingUserId !== null}>
                          {resendingUserId === user.id ? <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin motion-reduce:animate-none" /> : <Send aria-hidden="true" className="h-4 w-4" />}
                        </Button>
                      )}
                      <Button type="button" variant="ghost" size="icon" aria-label={`Eliminar ${identity}`} onClick={() => onDelete(user)} disabled={user.id === currentUserId} className="text-destructive hover:bg-destructive/10 hover:text-destructive">
                        <Trash2 aria-hidden="true" className="h-4 w-4" />
                      </Button>
                    </div>
                  ) : <span className="text-xs text-muted-foreground">Solo lectura</span>}
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </div>
  );
}
