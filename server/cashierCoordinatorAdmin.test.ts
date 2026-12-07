import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MySqlDialect } from 'drizzle-orm/mysql-core';
import type { SQL } from 'drizzle-orm';
import type { TrpcContext } from './_core/context';
import { users } from '../drizzle/schema';
import { ROLE_LABELS, userRouter, type UserRole } from './userRouter';

// Todos los efectos externos están simulados: nunca conectar a BD ni enviar correos.
const mocks = vi.hoisted(() => ({
  getDb: vi.fn(),
  poolQuery: vi.fn(),
  sendActivationEmail: vi.fn(),
  sendPasswordResetEmail: vi.fn(),
  sendDomainChangeEmail: vi.fn(),
  createActivationToken: vi.fn(),
  resetPasswordForActivation: vi.fn(),
  hashPassword: vi.fn(),
  verifyPassword: vi.fn(),
}));

vi.mock('./db', () => ({ getDb: mocks.getDb }));
vi.mock('./postgres', () => ({ pool: { query: mocks.poolQuery } }));
vi.mock('./email', () => ({
  sendActivationEmail: mocks.sendActivationEmail,
  sendPasswordResetEmail: mocks.sendPasswordResetEmail,
  sendDomainChangeEmail: mocks.sendDomainChangeEmail,
}));
vi.mock('./activationRouter', () => ({
  createActivationToken: mocks.createActivationToken,
  resetPasswordForActivation: mocks.resetPasswordForActivation,
}));
vi.mock('./passwordHash', () => ({
  hashPassword: mocks.hashPassword,
  verifyPassword: mocks.verifyPassword,
}));

const originalRoles: UserRole[] = [
  'system_specialist', 'operations_specialist', 'cst_user', 'commercial_specialist',
  'management_user', 'store_user', 'supplier_user', 'own_brand_user',
];
const allRoles: UserRole[] = [...originalRoles, 'cashier_coordinator'];
const limitedManagers: UserRole[] = [
  'operations_specialist', 'cst_user', 'commercial_specialist', 'management_user',
];
const source = (file: string) => readFileSync(resolve(import.meta.dirname, '..', file), 'utf8');
const dialect = new MySqlDialect();

function caller(role: UserRole) {
  return userRouter.createCaller({
    user: { id: 1, role, assignedStoreCode: null, assignedSupplierId: null } as TrpcContext['user'],
    req: {
      protocol: 'https',
      get: (header: string) => header === 'x-forwarded-host'
        ? 'portalventas.florayfauna.pe'
        : header === 'x-forwarded-proto' ? 'https' : undefined,
    } as TrpcContext['req'],
    res: {} as TrpcContext['res'],
  });
}

function target(role: UserRole) {
  return {
    id: 42, username: null, name: 'Usuario de prueba', email: 'target@example.com',
    role, assignedStoreCode: role === 'store_user' ? 'FF01' : null,
    assignedSupplierId: role === 'supplier_user' ? 'supplier-1' : null,
  };
}

function mockDatabase(...selectionResults: unknown[][]) {
  const updateWhere = vi.fn().mockResolvedValue(undefined);
  const set = vi.fn(() => ({ where: updateWhere }));
  const update = vi.fn(() => ({ set }));
  const values = vi.fn().mockResolvedValue([{ insertId: 42 }]);
  const insert = vi.fn(() => ({ values }));
  const conditions: SQL[] = [];
  const select = vi.fn((fields?: Record<string, unknown>) => {
    const result = fields?.total
      ? [{ total: 0 }]
      : selectionResults.shift() ?? [];
    const selection = Promise.resolve(result);
    const chain = {
      where: vi.fn((condition: SQL) => {
        conditions.push(condition);
        return chain;
      }),
      orderBy: vi.fn(() => chain),
      limit: vi.fn(() => chain),
      offset: vi.fn(() => chain),
      then: selection.then.bind(selection),
    };
    return { from: vi.fn(() => chain) };
  });
  mocks.getDb.mockResolvedValue({ select, insert, update });
  return { select, insert, values, update, set, conditions };
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.createActivationToken.mockResolvedValue('one-use-activation-token');
  mocks.sendActivationEmail.mockResolvedValue(true);
  mocks.hashPassword.mockResolvedValue('argon2-hash');
  mocks.poolQuery.mockResolvedValue({ rows: [] });
  mockDatabase();
});

describe('Coordinador de Caja — registro administrativo', () => {
  it('añade el enum al final y mantiene el default y orden exactos existentes', () => {
    expect(users.role.enumValues).toEqual(allRoles);
    expect(users.role.default).toBe('cst_user');
    expect(ROLE_LABELS.cashier_coordinator).toBe('Coordinador de Caja');
  });

  it('mantiene el nuevo rol fuera de MANAGER_ROLES y de los creadores de usuarios', () => {
    const routerSource = source('server/userRouter.ts');
    const page = source('client/src/pages/UserManagement.tsx');
    const presentation = source('client/src/lib/userManagement.ts');
    const table = source('client/src/components/users/UserManagementTable.tsx');
    expect(routerSource.match(/const MANAGER_ROLES:[^\n]+/)?.[0]).not.toContain('cashier_coordinator');
    expect(page).toContain("cashier_coordinator: []");
    expect(presentation).toContain("cashier_coordinator: 'Coordinador de Caja'");
    expect(page.match(/system_specialist: \[[^\n]+/)?.[0]).toContain("'cashier_coordinator'");
    expect(table).toContain("role === 'cashier_coordinator'");
    expect(table).toContain('WalletCards');
    expect(presentation).toContain('Object.keys(USER_ROLE_LABELS)');
    expect(page).toContain('availableRoles.map');
    const access = presentation.match(/function canAccessUserManagement[\s\S]+?;/)?.[0];
    expect(access).toContain("'system_specialist'");
    expect(access).toContain("'operations_specialist'");
    expect(access).toContain("'cst_user'");
    expect(access).not.toContain('cashier_coordinator');
  });

  it('Sistemas puede filtrar el nuevo rol en listUsers', async () => {
    const db = mockDatabase([target('cashier_coordinator')]);
    const result = await caller('system_specialist').listUsers({ role: 'cashier_coordinator' });
    expect(result.users).toHaveLength(1);
    expect(result.users[0].role).toBe('cashier_coordinator');
    expect(dialect.sqlToQuery(db.conditions[0]).params).toEqual(['cashier_coordinator']);
  });

  it.each(limitedManagers)('%s no amplía su listado mediante el filtro nuevo', async (role) => {
    const scope = role === 'operations_specialist'
      ? ['store_user', 'operations_specialist']
      : role === 'cst_user' ? ['store_user'] : ['supplier_user'];
    const db = mockDatabase([]);
    const result = await caller(role).listUsers({ role: 'cashier_coordinator' });
    expect(result).toMatchObject({ users: [], total: 0, page: 1, pageSize: 50, totalPages: 0 });
    expect(dialect.sqlToQuery(db.conditions[0]).params).toEqual([...scope, 'cashier_coordinator']);
    expect(db.conditions[1]).toBe(db.conditions[0]);
  });

  it('Sistemas puede crear el rol sin tienda/proveedor y conserva onboarding sin contraseña en correo', async () => {
    const db = mockDatabase([]);
    const password = 'TemporaryPassword123';
    const result = await caller('system_specialist').createUser({
      name: 'Coordinador de prueba', email: 'coordinator@example.com', password,
      role: 'cashier_coordinator',
    });
    expect(result).toMatchObject({ success: true, userId: 42, emailSent: true });
    expect(mocks.hashPassword).toHaveBeenCalledWith(password);
    expect(db.values).toHaveBeenCalledWith(expect.objectContaining({
      role: 'cashier_coordinator', password: 'argon2-hash',
      assignedStoreCode: null, assignedSupplierId: null,
    }));
    expect(mocks.createActivationToken).toHaveBeenCalledTimes(1);
    expect(mocks.createActivationToken).toHaveBeenCalledWith(42, 'coordinator@example.com');
    expect(mocks.sendActivationEmail).toHaveBeenCalledWith(expect.objectContaining({
      role: 'cashier_coordinator',
      activationUrl: 'https://portalventas.florayfauna.pe/activate/one-use-activation-token',
    }));
    const emailPayload = mocks.sendActivationEmail.mock.calls[0][0];
    expect(emailPayload).not.toHaveProperty('password');
    expect(JSON.stringify(emailPayload)).not.toContain(password);
  });

  it.each(allRoles.filter(role => role !== 'system_specialist'))('%s no puede crear Coordinador de Caja', async (role) => {
    const db = mockDatabase([]);
    await expect(caller(role).createUser({
      name: 'No autorizado', email: 'blocked@example.com', password: 'TemporaryPassword123',
      role: 'cashier_coordinator',
    })).rejects.toMatchObject({ code: 'FORBIDDEN' });
    expect(db.insert).not.toHaveBeenCalled();
    expect(mocks.sendActivationEmail).not.toHaveBeenCalled();
  });

  it('Sistemas puede asignar el rol nuevo a otro perfil', async () => {
    const db = mockDatabase([target('store_user')]);
    const result = await caller('system_specialist').updateUser({
      id: 42, role: 'cashier_coordinator', assignedStoreCode: null, assignedSupplierId: null,
    });
    expect(result.success).toBe(true);
    expect(db.set).toHaveBeenCalledWith({
      role: 'cashier_coordinator', assignedStoreCode: null, assignedSupplierId: null,
    });
  });

  it('Sistemas puede editar un Coordinador existente sin reenviar el rol', async () => {
    const db = mockDatabase([target('cashier_coordinator')]);
    await expect(caller('system_specialist').updateUser({ id: 42, name: 'Nombre actualizado' }))
      .resolves.toMatchObject({ success: true });
    expect(db.set).toHaveBeenCalledWith({ name: 'Nombre actualizado' });
  });

  it.each(limitedManagers)('%s no puede editar un Coordinador existente', async (role) => {
    const db = mockDatabase([target('cashier_coordinator')]);
    await expect(caller(role).updateUser({ id: 42, name: 'No autorizado' }))
      .rejects.toMatchObject({ code: 'FORBIDDEN' });
    expect(db.update).not.toHaveBeenCalled();
  });

  it.each(['listUsers', 'getBranches'] as const)('Coordinador no puede acceder a %s', async (procedure) => {
    await expect(caller('cashier_coordinator')[procedure]()).rejects.toMatchObject({ code: 'FORBIDDEN' });
    expect(mocks.getDb).not.toHaveBeenCalled();
    expect(mocks.poolQuery).not.toHaveBeenCalled();
  });

  it.each(['updateUser', 'deleteUser', 'resendActivationEmail'] as const)('Coordinador no puede ejecutar %s', async (procedure) => {
    await expect(caller('cashier_coordinator')[procedure]({ id: 42 })).rejects.toMatchObject({ code: 'FORBIDDEN' });
    expect(mocks.getDb).not.toHaveBeenCalled();
  });
});

for (const managerRole of limitedManagers) {
  const allowedRole: UserRole = managerRole === 'operations_specialist' || managerRole === 'cst_user'
    ? 'store_user' : 'supplier_user';

  describe(`updateUser — alcance y destino de ${managerRole}`, () => {
    it.each(allRoles.filter(role => role !== allowedRole))('rechaza el destino %s sin escribir', async (destination) => {
      const db = mockDatabase([target(allowedRole)]);
      await expect(caller(managerRole).updateUser({ id: 42, role: destination }))
        .rejects.toMatchObject({ code: 'FORBIDDEN' });
      expect(db.update).not.toHaveBeenCalled();
    });

    it.each([true, false])('preserva edición permitida (rol explícito: %s)', async (explicitRole) => {
      const db = mockDatabase([target(allowedRole)]);
      const input = { id: 42, name: 'Actualizado', ...(explicitRole ? { role: allowedRole } : {}) };
      await expect(caller(managerRole).updateUser(input)).resolves.toMatchObject({ success: true });
      expect(db.set).toHaveBeenCalledWith({ name: 'Actualizado', ...(explicitRole ? { role: allowedRole } : {}) });
    });

    it('no permite convertir un rol fuera del alcance hacia el destino permitido', async () => {
      const db = mockDatabase([target('system_specialist')]);
      await expect(caller(managerRole).updateUser({
        id: 42, role: allowedRole, assignedStoreCode: 'FF01', assignedSupplierId: 'supplier-1',
      })).rejects.toMatchObject({ code: 'FORBIDDEN' });
      expect(db.update).not.toHaveBeenCalled();
    });
  });
}
