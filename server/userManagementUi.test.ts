import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { SupplierAssignment, UserManagementTable } from '../client/src/components/users/UserManagementTable';
import { canAccessUserManagement, canManageTarget, canQueryUserManagement, getSelectableUserRoles, getSupplierPresentation, getUserPageRange, USER_ROLE_LABELS, type ManagedUser, type UserRole } from '../client/src/lib/userManagement';

const source = (file: string) => readFileSync(path.resolve(import.meta.dirname, '..', file), 'utf8');
const baseUser: ManagedUser = {
  id: 2, username: null, name: 'Ana Tienda', email: 'ana@empresa.pe', role: 'store_user',
  assignedStoreCode: 'T01', assignedSupplierId: null, supplierRuc: null,
  supplierBusinessName: null, supplierName: null, loginMethod: 'local',
  createdAt: new Date('2026-01-01T12:00:00Z'), updatedAt: new Date('2026-01-01T12:00:00Z'),
  lastSignedIn: new Date('2026-12-01T12:00:00Z'),
};
const callbacks = () => ({ onSort: vi.fn(), onRetry: vi.fn(), onEdit: vi.fn(), onPassword: vi.fn(), onDelete: vi.fn(), onResend: vi.fn() });
const table = (props: Partial<React.ComponentProps<typeof UserManagementTable>> = {}) => React.createElement(UserManagementTable, {
  users: [baseUser], currentRole: 'operations_specialist', currentUserId: 1,
  sortBy: 'name', sortDirection: 'asc', loading: false, resendingUserId: null,
  getStoreName: code => `Tienda ${code}`, ...callbacks(), ...props,
});
const html = (props: Partial<React.ComponentProps<typeof UserManagementTable>> = {}) => renderToStaticMarkup(table(props));
const rowFor = (markup: string, name: string) => markup.match(/<tr\b[^]*?<\/tr>/g)?.find(row => row.includes(name)) ?? '';

describe('Administración de Usuarios: política local de presentación', () => {
  it('Operaciones puede filtrar tienda y operaciones; CST sólo tienda y Sistemas todos', () => {
    expect(getSelectableUserRoles('operations_specialist')).toEqual(['store_user', 'operations_specialist']);
    expect(getSelectableUserRoles('cst_user')).toEqual(['store_user']);
    expect(getSelectableUserRoles('system_specialist')).toEqual(Object.keys(USER_ROLE_LABELS));
    expect(getSelectableUserRoles('cashier_coordinator')).toEqual([]);
  });

  it.each(['system_specialist', 'operations_specialist', 'cst_user'] as const)('permite entrar a %s sólo después de resolver auth', role => {
    expect(canAccessUserManagement(role)).toBe(true);
    expect(canQueryUserManagement(role, false)).toBe(true);
    expect(canQueryUserManagement(role, true)).toBe(false);
  });

  it.each(['cashier_coordinator', 'store_user', 'supplier_user', 'commercial_specialist', 'management_user', 'own_brand_user', null, undefined])('no consulta usuarios/tiendas para %s', role => {
    expect(canAccessUserManagement(role)).toBe(false);
    expect(canQueryUserManagement(role, false)).toBe(false);
    expect(canQueryUserManagement(role, true)).toBe(false);
  });

  it('Operaciones y CST sólo gestionan tienda, incluso si otro rol fuera recibido', () => {
    for (const role of Object.keys(USER_ROLE_LABELS) as UserRole[]) {
      expect(canManageTarget('operations_specialist', role)).toBe(role === 'store_user');
      expect(canManageTarget('cst_user', role)).toBe(role === 'store_user');
      expect(canManageTarget('system_specialist', role)).toBe(true);
      expect(canManageTarget('cashier_coordinator', role)).toBe(false);
      expect(canManageTarget(undefined, role)).toBe(false);
    }
  });

  it('guard del padre impide montar queries durante carga y remonta por identidad/rol', () => {
    const page = source('client/src/pages/UserManagement.tsx');
    const parent = page.slice(page.indexOf('export default function UserManagement()'), page.indexOf('function UserManagementContent'));
    expect(parent.indexOf('if (authLoading)')).toBeLessThan(parent.indexOf('<UserManagementContent'));
    expect(parent.indexOf('if (!currentUser || !hasAccess) return null')).toBeLessThan(parent.indexOf('<UserManagementContent'));
    expect(parent).toContain('canAccessUserManagement(currentUser?.role)');
    expect(parent).toContain('key={`${currentUser.id}:${currentUser.role}`}');
    expect(parent).not.toContain('trpc.users.');
    expect(page).toContain('canQueryUserManagement(currentRole, false)');
    expect(page).toContain('trpc.users.getBranches.useQuery(undefined, { enabled: queriesEnabled');
    expect(page).toContain("enabled: queriesEnabled && currentRole === 'system_specialist' && dialogMode === 'edit' && formData.role === 'supplier_user'");
    expect(page).toContain("refetchOnMount: 'always'");
  });

  it('defiende apertura y confirmación de los cuatro tipos de acción con la misma política', () => {
    const page = source('client/src/pages/UserManagement.tsx');
    for (const name of ['openEditDialog', 'openPasswordDialog', 'openDeleteDialog', 'openActivationDialog']) {
      const handler = page.slice(page.indexOf(`const ${name} =`), page.indexOf('};', page.indexOf(`const ${name} =`)));
      expect(handler, name).toContain('canManageTarget(currentRole, user.role)');
      expect(handler.indexOf('canManageTarget')).toBeLessThan(handler.indexOf('set'));
    }
    expect(page).toContain("(dialogMode === 'edit' || dialogMode === 'password') && (!selectedUser || !canManageTarget(currentRole, selectedUser.role))");
    expect(page).toContain("dialogMode === 'edit' && !canManageTarget(currentRole, formData.role)");
    expect(page).toContain("dialogMode === 'create' && !availableRoles.includes(formData.role)");
    expect(page).toContain('!deleteTarget || !canManageTarget(currentRole, deleteTarget.role)');
    expect(page).toContain('!activationResendTarget.email || !canManageTarget(currentRole, activationResendTarget.role)');
    expect(page).toContain("operations_specialist: ['store_user']");
    expect(page).toContain('Solo puedes crear y gestionar Usuarios Tienda');
  });
});

describe('tabla de usuarios: render estático', () => {
  it('la fila de Operaciones no tiene edit/password/delete/resend, pero tienda sí', () => {
    const operations = { ...baseUser, id: 3, name: 'Luis Operaciones', role: 'operations_specialist' as const };
    const markup = html({ users: [baseUser, operations] });
    const readonlyRow = rowFor(markup, 'Luis Operaciones');
    expect(readonlyRow).toContain('Solo lectura');
    expect(readonlyRow).not.toContain('<button');
    expect(readonlyRow).not.toContain('aria-label="Editar');
    const storeRow = rowFor(markup, 'Ana Tienda');
    for (const label of ['Editar Ana Tienda', 'Cambiar contraseña de Ana Tienda', 'Reenviar activación a Ana Tienda', 'Eliminar Ana Tienda']) expect(storeRow).toContain(`aria-label="${label}"`);
  });

  it('Sistemas puede gestionar la fila de Operaciones y eliminarse a sí mismo sigue disabled', () => {
    const markup = html({ currentRole: 'system_specialist', currentUserId: 2, users: [{ ...baseUser, role: 'operations_specialist' }] });
    expect(markup).toContain('aria-label="Editar Ana Tienda"');
    expect(markup).not.toContain('Solo lectura');
    expect(markup).toMatch(/<button[^>]*aria-label="Eliminar Ana Tienda"[^>]*disabled=""/);
  });

  it('omite reenvío si falta email y muestra ausencia de último acceso', () => {
    const markup = html({ users: [{ ...baseUser, email: null, lastSignedIn: null }] });
    expect(markup).not.toContain('Reenviar activación');
    expect(markup).toContain('Sin acceso registrado');
  });

  it('tiene cuatro botones de ordenamiento y aria-sort en th; Asignación no es ordenable', () => {
    const markup = html();
    const headers = markup.match(/<th\b[^]*?<\/th>/g) ?? [];
    expect(headers).toHaveLength(6);
    expect(headers.filter(header => header.includes('aria-sort='))).toHaveLength(4);
    expect(headers.find(header => header.includes('>Nombre<'))).toContain('aria-sort="ascending"');
    expect(headers.find(header => header.includes('>Nombre<'))).toContain('aria-label="Ordenar por nombre, descendente"');
    expect(headers.find(header => header.includes('>Asignación<'))).not.toContain('<button');
    expect(headers.find(header => header.includes('>Asignación<'))).not.toContain('aria-sort');
    expect(markup).toContain('lucide-arrow-up');
    expect(markup).toContain('lucide-arrow-up-down');
    expect(markup).toContain('scope="col"');
    expect(markup).toContain('overflow-x-auto');
  });

  it('comunica orden descendente y siguiente click ascendente con icono', () => {
    const markup = html({ sortBy: 'email', sortDirection: 'desc' });
    expect(markup).toContain('aria-sort="descending"');
    expect(markup).toContain('aria-label="Ordenar por correo electrónico, ascendente"');
    expect(markup).toContain('lucide-arrow-down');
  });

  it('loading/refetch oculta filas anteriores y anuncia actualización', () => {
    const markup = html({ loading: true });
    expect(markup).toContain('aria-busy="true"');
    expect(markup).toContain('role="status"');
    expect(markup).toContain('Actualizando usuarios');
    expect(markup).not.toContain('ana@empresa.pe');
    expect(markup).not.toContain('Editar Ana Tienda');
  });

  it('un error oculta datos anteriores y ofrece reintentar; vacío tiene mensaje', () => {
    const markup = html({ errorMessage: 'No pudimos cargar los usuarios. Intenta nuevamente.' });
    expect(markup).toContain('role="alert"');
    expect(markup).toContain('Reintentar');
    expect(markup).not.toContain('ana@empresa.pe');
    expect(html({ users: [] })).toContain('No encontramos usuarios con los filtros seleccionados.');
  });
});

describe('RUC y razón social de proveedor', () => {
  it('muestra sólo RUC recibido y mantiene razón social en tooltip Radix con foco', () => {
    const user = { ...baseUser, role: 'supplier_user' as const, assignedSupplierId: 'uuid-secreto', supplierRuc: '20123456789', supplierBusinessName: 'Proveedor Legal SAC', supplierName: '20123456789 — Nombre legado' };
    const markup = html({ currentRole: 'system_specialist', users: [user] });
    const row = rowFor(markup, 'Ana Tienda');
    expect(row).toContain('20123456789');
    expect(row).toContain('tabindex="0"');
    expect(row).not.toContain('Proveedor Legal SAC');
    expect(row).not.toContain('Nombre legado');
    expect(row).not.toContain('uuid-secreto');
    const tooltip = source('client/src/components/users/UserManagementTable.tsx');
    expect(tooltip).toContain('<TooltipTrigger asChild>');
    expect(tooltip).toContain('tabIndex={0}');
    expect(tooltip).toContain('<TooltipContent');
    expect(tooltip).toContain('bg-popover text-popover-foreground');
    expect(tooltip).toContain('{businessName}');
  });

  it('el fallback no inventa RUC a partir del UUID, razón social o supplierName legado', () => {
    const user = { ...baseUser, role: 'supplier_user' as const, assignedSupplierId: 'uuid-secreto', supplierRuc: null, supplierBusinessName: 'Razón sin RUC', supplierName: '20999999999 — Nombre legado' };
    const markup = html({ currentRole: 'system_specialist', users: [user] });
    expect(markup).toContain('RUC no disponible');
    for (const text of ['uuid-secreto', 'Razón sin RUC', 'Nombre legado', '20999999999']) expect(markup).not.toContain(text);
    expect(getSupplierPresentation(user)).toEqual({ ruc: 'RUC no disponible', businessName: null });
  });

  it('sin razón social, el RUC sigue visible sin tooltip vacío ni tabstop innecesario', () => {
    const markup = renderToStaticMarkup(React.createElement(SupplierAssignment, { user: { supplierRuc: ' 20123456789 ', supplierBusinessName: null } }));
    expect(markup).toBe('<span>20123456789</span>');
    expect(getSupplierPresentation({ supplierRuc: '  ', supplierBusinessName: ' ' })).toEqual({ ruc: 'RUC no disponible', businessName: null });
  });
});

describe('paginación y flujos seguros', () => {
  it('calcula rango de la página y último segmento sin asumir dataset completo', () => {
    expect(getUserPageRange(123, 2, 50, 50)).toEqual({ from: 51, to: 100 });
    expect(getUserPageRange(123, 3, 50, 23)).toEqual({ from: 101, to: 123 });
    expect(getUserPageRange(0, 1, 50, 0)).toEqual({ from: 0, to: 0 });
    expect(getUserPageRange(123, 4, 50, 0)).toEqual({ from: 0, to: 0 });
  });

  it('mantiene reset opcional, enlace de activación y emails sin contraseñas; dominio sin alterar', () => {
    const page = source('client/src/pages/UserManagement.tsx');
    expect(page).toContain('resetPassword: resetPasswordOnActivation');
    expect(page).toContain('no se envía una contraseña temporal por correo');
    expect(page).toContain('la contraseña no se incluirá');
    expect(page).toContain('Esta contraseña no se enviará por correo');
    expect(page).toContain('sandbox=""');
    expect(page).toContain('testDomainNoticeMutation.mutate()');
    expect(page).toContain('sendDomainNoticeMutation.mutate({ campaignId: domainNoticeCampaignId })');
    const resend = page.slice(page.indexOf('const handleResendActivation'), page.indexOf('const getStoreName'));
    expect(resend).not.toContain('password:');
    expect(resend).not.toContain('newPassword:');
  });
});
