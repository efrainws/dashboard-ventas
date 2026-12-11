import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import path from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Router } from 'wouter';

// Vitest compila JSX en modo clásico; la aplicación usa el runtime de Vite.
vi.stubGlobal('React', React);

const auth = vi.hoisted(() => ({ useAuth: vi.fn() }));
vi.mock('../client/src/_core/hooks/useAuth', () => ({ useAuth: auth.useAuth }));

// Se ejercitan App, Wouter y su guarda reales. Sólo se aíslan páginas y
// proveedores ajenos a la decisión de acceso, evitando RPC, BD y correos.
const passthrough = ({ children }: { children?: React.ReactNode }) => children;
const noContent = () => null;
const root = path.resolve(import.meta.dirname, '../client/src');
for (const page of [
  'NotFound', 'Home', 'SalesByCategory', 'HourlyAnalysis', 'Login', 'ActivateAccount',
  'SalesVsTarget', 'DiscrepancyTickets', 'IdentifiedTransactions', 'SupplierHome',
  'TopProducts', 'SupplierPortal', 'TermsPage', 'AccessExpiredPage', 'SupplierMonitor',
  'AffiliationReport', 'OwnBrandPortal', 'StyleGuide', 'CreditNotes', 'TopCustomers',
  'SalesByShelf', 'SalesByCategoryAnalysis', 'Campaigns',
]) {
  vi.doMock(path.join(root, 'pages', `${page}.tsx`), () => ({ default: noContent }));
}
vi.doMock(path.join(root, 'pages/UserManagement.tsx'), () => ({
  default: () => React.createElement('main', { 'data-page': 'users' }, 'Gestión de Usuarios'),
}));
vi.doMock(path.join(root, 'pages/DatabaseConnections.tsx'), () => ({
  default: () => React.createElement('main', { 'data-page': 'db-connections' }, 'Conexiones'),
}));
vi.doMock(path.join(root, 'components/AccessDenied.tsx'), () => ({
  AccessDenied: () => React.createElement('div', { role: 'alert' }, 'Acceso Denegado'),
}));
vi.doMock(path.join(root, 'components/ErrorBoundary.tsx'), () => ({ default: passthrough }));
vi.doMock(path.join(root, 'components/ui/sonner.tsx'), () => ({ Toaster: noContent }));
vi.doMock(path.join(root, 'components/ui/tooltip.tsx'), () => ({ TooltipProvider: passthrough }));
vi.doMock(path.join(root, 'components/TrialPopup.tsx'), () => ({ TrialPopup: noContent }));
for (const provider of ['Theme', 'Filters', 'Igv']) {
  vi.doMock(path.join(root, `contexts/${provider}Context.tsx`), () => ({ [`${provider}Provider`]: passthrough }));
}
const { default: App } = await import('../client/src/App');

function renderRoute(role: string | null, route = '/admin/users', loading = false) {
  auth.useAuth.mockReturnValue({ user: role ? { id: 1, name: 'Fixture aislado', role } : null, loading });
  const ssrContext: { redirectTo?: string } = {};
  const markup = renderToStaticMarkup(React.createElement(Router, { ssrPath: route, ssrContext, children: React.createElement(App) }));
  return { markup, redirectTo: ssrContext.redirectTo };
}

beforeEach(() => auth.useAuth.mockReset());

describe('ruta real de Gestión de Usuarios: paridad con la política UI y backend', () => {
  it.each(['system_specialist', 'operations_specialist', 'cst_user'])('permite llegar al módulo para %s', role => {
    const { markup } = renderRoute(role);
    expect(markup).toContain('data-page="users"');
    expect(markup).not.toContain('Acceso Denegado');
  });

  it.each(['store_user', 'commercial_specialist', 'management_user', 'admin', 'unexpected_role'])('rechaza %s sin montar el módulo', role => {
    const { markup } = renderRoute(role);
    expect(markup).toContain('Acceso Denegado');
    expect(markup).not.toContain('data-page="users"');
  });

  it.each(['supplier_user', 'own_brand_user', 'cashier_coordinator'])('no monta administración para %s', role => {
    expect(renderRoute(role).markup).not.toContain('data-page="users"');
  });

  it('espera autenticación antes de montar el módulo', () => {
    const { markup } = renderRoute('cst_user', '/admin/users', true);
    expect(markup).toContain('Verificando autenticación');
    expect(markup).not.toContain('data-page="users"');
  });

  it('redirige a login sin sesión', () => {
    const result = renderRoute(null);
    expect(result.markup).not.toContain('data-page="users"');
    expect(result.redirectTo).toBe('/login');
  });

  it.each(['operations_specialist', 'cst_user'])('no amplía acceso a Conexiones para %s', role => {
    const { markup } = renderRoute(role, '/admin/db-connections');
    expect(markup).toContain('Acceso Denegado');
    expect(markup).not.toContain('data-page="db-connections"');
  });

  it('mantiene Conexiones accesible exclusivamente para Sistemas', () => {
    expect(renderRoute('system_specialist', '/admin/db-connections').markup).toContain('data-page="db-connections"');
  });
});
