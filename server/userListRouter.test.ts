import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MySqlDialect } from 'drizzle-orm/mysql-core';
import { drizzle } from 'drizzle-orm/mysql2';
import type { SQL } from 'drizzle-orm';
import { users } from '../drizzle/schema';
import type { TrpcContext } from './_core/context';
import { userRouter, type UserRole } from './userRouter';

// Todos los módulos con efectos externos están reemplazados antes de importar el router.
const mocks = vi.hoisted(() => ({
  getDb: vi.fn(), poolQuery: vi.fn(),
  sendActivationEmail: vi.fn(), sendPasswordResetEmail: vi.fn(), sendDomainChangeEmail: vi.fn(),
  createActivationToken: vi.fn(), resetPasswordForActivation: vi.fn(),
  hashPassword: vi.fn(), verifyPassword: vi.fn(),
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
vi.mock('./passwordHash', () => ({ hashPassword: mocks.hashPassword, verifyPassword: mocks.verifyPassword }));

const dialect = new MySqlDialect();
const sqlOnlyDb = drizzle.mock();
function caller(role: UserRole = 'system_specialist') {
  return userRouter.createCaller({
    user: { id: 1, role, assignedStoreCode: null, assignedSupplierId: null } as TrpcContext['user'],
    req: {
      protocol: 'https',
      get: (header: string) => header === 'x-forwarded-host' ? 'portalventas.florayfauna.pe'
        : header === 'x-forwarded-proto' ? 'https' : undefined,
    } as TrpcContext['req'],
    res: {} as TrpcContext['res'],
  });
}
function target(role: UserRole, id = 42, supplierId: string | null = null) {
  return {
    id, username: null, name: `Usuario ${id}`, email: `user${id}@example.com`, role,
    assignedStoreCode: role === 'store_user' ? 'FF01' : null,
    assignedSupplierId: supplierId,
    loginMethod: 'local', createdAt: new Date('2026-01-01'), updatedAt: new Date('2026-01-01'),
    lastSignedIn: new Date('2026-01-01'),
  };
}

type SelectRecord = {
  fields?: Record<string, unknown>;
  conditions: Array<SQL | undefined>;
  orders: SQL[][];
  limits: number[];
  offsets: number[];
  toSQL: () => { sql: string; params: unknown[] };
};
function mockDatabase(rows: unknown[] = [], total: number | string = rows.length) {
  const records: SelectRecord[] = [];
  const events: string[] = [];
  const updateWhere = vi.fn().mockResolvedValue(undefined);
  const set = vi.fn(() => ({ where: updateWhere }));
  const update = vi.fn(() => ({ set }));
  const deleteWhere = vi.fn().mockResolvedValue(undefined);
  const remove = vi.fn(() => ({ where: deleteWhere }));
  const values = vi.fn().mockResolvedValue([{ insertId: 42 }]);
  const insert = vi.fn(() => ({ values }));
  const select = vi.fn((fields?: Record<string, unknown>) => {
    const isCount = !!fields?.total;
    const result = isCount ? [{ total }] : rows;
    const response = Promise.resolve(result);
    // Solo construye SQL (NO ejecuta drizzle.mock()). El then es siempre local.
    let builder: any;
    const record: SelectRecord = {
      fields, conditions: [], orders: [], limits: [], offsets: [], toSQL: () => builder.toSQL(),
    };
    records.push(record);
    const chain = {
      where: vi.fn((condition: SQL | undefined) => {
        record.conditions.push(condition);
        builder = builder.where(condition);
        return chain;
      }),
      orderBy: vi.fn((...orders: SQL[]) => {
        record.orders.push(orders);
        builder = builder.orderBy(...orders);
        return chain;
      }),
      limit: vi.fn((limit: number) => {
        record.limits.push(limit);
        builder = builder.limit(limit);
        return chain;
      }),
      offset: vi.fn((offset: number) => {
        record.offsets.push(offset);
        builder = builder.offset(offset);
        return chain;
      }),
      then: (resolve: (value: unknown[]) => unknown, reject?: (error: unknown) => unknown) => {
        events.push(isCount ? 'count' : 'page');
        return response.then(resolve, reject);
      },
    };
    return { from: vi.fn(() => {
      builder = (fields ? sqlOnlyDb.select(fields as any) : sqlOnlyDb.select()).from(users).$dynamic();
      return chain;
    }) };
  });
  mocks.getDb.mockResolvedValue({ select, insert, update, delete: remove });
  return { records, events, select, insert, values, update, set, updateWhere, remove, deleteWhere };
}
function expectNoWrites(db: ReturnType<typeof mockDatabase>) {
  expect(db.insert).not.toHaveBeenCalled();
  expect(db.update).not.toHaveBeenCalled();
  expect(db.remove).not.toHaveBeenCalled();
  expect(mocks.sendActivationEmail).not.toHaveBeenCalled();
  expect(mocks.sendPasswordResetEmail).not.toHaveBeenCalled();
  expect(mocks.sendDomainChangeEmail).not.toHaveBeenCalled();
  expect(mocks.createActivationToken).not.toHaveBeenCalled();
  expect(mocks.resetPasswordForActivation).not.toHaveBeenCalled();
  expect(mocks.hashPassword).not.toHaveBeenCalled();
  expect(mocks.verifyPassword).not.toHaveBeenCalled();
  expect(mocks.poolQuery).not.toHaveBeenCalled();
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.createActivationToken.mockResolvedValue('mock-activation-token');
  mocks.sendActivationEmail.mockResolvedValue(true);
  mocks.hashPassword.mockResolvedValue('mock-hash');
  mocks.verifyPassword.mockResolvedValue(false);
  mocks.poolQuery.mockResolvedValue({ rows: [] });
  mockDatabase();
});

describe('listUsers — paginado y contratos de seguridad', () => {
  it('mantiene success/users y añade metadatos con defaults sin input', async () => {
    const row = target('store_user');
    const db = mockDatabase([row], 123);
    const result = await caller().listUsers();
    expect(result).toEqual({
      success: true, users: [{ ...row, supplierName: null, supplierRuc: null, supplierBusinessName: null }],
      total: 123, page: 1, pageSize: 50, totalPages: 3,
    });
    expect(db.records).toHaveLength(2);
    expect(db.records[0].limits).toEqual([50]);
    expect(db.records[0].offsets).toEqual([0]);
    expect(db.records[0].toSQL().sql).toContain('order by `users`.`name` asc, `users`.`id` asc limit ?');
    expect(db.records[1].toSQL().sql).toBe('select count(*) from `users`');
    expectNoWrites(db);
  });

  it('count no depende de los usuarios de la página y usa idéntico WHERE', async () => {
    const db = mockDatabase([target('store_user', 21), target('store_user', 22)], '26');
    const result = await caller('operations_specialist').listUsers({
      name: ' Nombre%_ ', email: ' USER_ ', assignedStoreCode: ' FF01 ', role: 'store_user',
      sortBy: 'email', sortDirection: 'desc', page: 3, pageSize: 10,
    });
    expect(result).toMatchObject({ total: 26, page: 3, pageSize: 10, totalPages: 3 });
    expect(result.users).toHaveLength(2);
    const [page, count] = db.records;
    expect(page.conditions[0]).toBe(count.conditions[0]);
    expect(dialect.sqlToQuery(page.conditions[0]! ).params).toEqual([
      'store_user', 'operations_specialist', 'store_user', 'store_user', 'FF01', '%Nombre!%!_%', '%USER!_%',
    ]);
    expect(page.toSQL().sql).toContain('order by `users`.`email` desc, `users`.`id` asc limit ? offset ?');
    expect(page.toSQL().params.slice(-2)).toEqual([10, 20]);
    expect(count.orders).toEqual([]);
    expect(count.limits).toEqual([]);
    expect(count.offsets).toEqual([]);
    expectNoWrites(db);
  });

  it.each([[0, 1, 0], [25, 8, 3]])('total %i y página %i vacía mantiene metadatos sin enriquecer', async (total, page, totalPages) => {
    const db = mockDatabase([], total);
    expect(await caller().listUsers({ page, pageSize: 10 })).toEqual({
      success: true, users: [], total, page, pageSize: 10, totalPages,
    });
    expectNoWrites(db);
  });

  it('Operaciones lista tiendas y especialistas Operaciones, incluso la propia cuenta, sin dar escritura', async () => {
    const db = mockDatabase([target('store_user'), target('operations_specialist', 7), target('operations_specialist', 1)]);
    const result = await caller('operations_specialist').listUsers();
    expect(result.users.map(user => user.role)).toEqual(['store_user', 'operations_specialist', 'operations_specialist']);
    expect(dialect.sqlToQuery(db.records[0].conditions[0]!).params).toEqual(['store_user', 'operations_specialist']);
    expectNoWrites(db);
  });

  it.each(['operations_specialist', 'cst_user', 'commercial_specialist', 'management_user'] as const)(
    '%s no reemplaza scope por filtro extranjero', async role => {
      const db = mockDatabase([], 0);
      expect(await caller(role).listUsers({ role: 'system_specialist', assignedStoreCode: 'FF09' }))
        .toMatchObject({ users: [], total: 0 });
      const scope = role === 'operations_specialist' ? ['store_user', 'operations_specialist']
        : role === 'cst_user' ? ['store_user'] : ['supplier_user'];
      expect(dialect.sqlToQuery(db.records[0].conditions[0]!).params)
        .toEqual([...scope, 'system_specialist', 'store_user', 'FF09']);
      expectNoWrites(db);
    },
  );

  it('selecciona únicamente campos públicos y no consulta passwords/tokens', async () => {
    const db = mockDatabase([target('store_user')]);
    const result = await caller().listUsers();
    expect(Object.keys(db.records[0].fields!)).toEqual([
      'id', 'username', 'name', 'email', 'role', 'assignedStoreCode', 'assignedSupplierId',
      'loginMethod', 'createdAt', 'updatedAt', 'lastSignedIn',
    ]);
    expect(db.records[0].toSQL().sql).not.toMatch(/password|token|openId/);
    expect(Object.keys(result.users[0]).some(key => /password|token/i.test(key))).toBe(false);
    expectNoWrites(db);
  });

  it.each([
    { sortBy: 'password' }, { sortDirection: 'up' }, { role: 'admin' }, { page: 0 },
    { page: 1.2 }, { pageSize: 101 }, { pageSize: 0 }, { name: 'n'.repeat(257) },
    { email: 'e'.repeat(321) }, { assignedStoreCode: '  ' },
  ])('tRPC valida entrada %j antes de consultar BD', async input => {
    await expect(caller().listUsers(input as any)).rejects.toMatchObject({ code: 'BAD_REQUEST' });
    expect(mocks.getDb).not.toHaveBeenCalled();
    expect(mocks.poolQuery).not.toHaveBeenCalled();
  });

  it.each(['store_user', 'supplier_user', 'own_brand_user', 'cashier_coordinator'] as const)(
    '%s no puede listar ni consultar BD', async role => {
      await expect(caller(role).listUsers()).rejects.toMatchObject({ code: 'FORBIDDEN' });
      expect(mocks.getDb).not.toHaveBeenCalled();
      expect(mocks.poolQuery).not.toHaveBeenCalled();
    },
  );
});

describe('listUsers — una lectura PG de proveedores de la página', () => {
  it('enriquece RUC/razón social y preserva supplierName legado; deduplica IDs solo de página', async () => {
    const id = "supplier-1' OR 1=1";
    const rows = [
      target('supplier_user', 1, id), target('supplier_user', 2, id),
      target('supplier_user', 3, 'supplier-2'), target('supplier_user', 4, 'missing'),
      target('supplier_user', 5, null), target('store_user', 6, 'not-a-supplier'),
    ];
    const db = mockDatabase(rows, 900);
    mocks.poolQuery.mockImplementation(async () => {
      db.events.push('pg');
      return { rows: [{ id, ruc: '20123456789', name: 'Proveedor SAC' }, { id: 'supplier-2', ruc: '20987654321', name: 'Otra SAC' }] };
    });
    const result = await caller().listUsers({ page: 2, pageSize: 6 });
    expect(mocks.poolQuery).toHaveBeenCalledTimes(1);
    expect(mocks.poolQuery).toHaveBeenCalledWith(
      'SELECT id::text, ruc, name FROM public.suppliers WHERE id::text IN ($1, $2, $3)',
      [id, 'supplier-2', 'missing'],
    );
    expect(mocks.poolQuery.mock.calls[0][0]).not.toContain(id);
    expect(db.events).toEqual(['page', 'count', 'pg']);
    expect(db.records[0].limits).toEqual([6]);
    expect(db.records[0].offsets).toEqual([6]);
    expect(result).toMatchObject({ total: 900, page: 2, pageSize: 6, totalPages: 150 });
    expect(result.users[0]).toMatchObject({ supplierName: '20123456789 — Proveedor SAC', supplierRuc: '20123456789', supplierBusinessName: 'Proveedor SAC' });
    expect(result.users[1]).toMatchObject({ supplierRuc: '20123456789', supplierBusinessName: 'Proveedor SAC' });
    expect(result.users[2]).toMatchObject({ supplierName: '20987654321 — Otra SAC', supplierRuc: '20987654321', supplierBusinessName: 'Otra SAC' });
    for (const user of result.users.slice(3)) {
      expect(user).toMatchObject({ supplierName: null, supplierRuc: null, supplierBusinessName: null });
    }
    expect(db.insert).not.toHaveBeenCalled();
    expect(db.update).not.toHaveBeenCalled();
    expect(db.remove).not.toHaveBeenCalled();
  });

  it('normaliza valores PG nulos o numéricos a string|null', async () => {
    mockDatabase([target('supplier_user', 42, '123'), target('supplier_user', 43, '456')]);
    mocks.poolQuery.mockResolvedValue({ rows: [{ id: 123, ruc: 20123456789, name: null }, { id: '456', ruc: null, name: 'Proveedor' }] });
    const result = await caller().listUsers();
    expect(result.users[0]).toMatchObject({ supplierRuc: '20123456789', supplierBusinessName: null });
    expect(result.users[1]).toMatchObject({ supplierRuc: null, supplierBusinessName: 'Proveedor' });
  });

  it('falla el enriquecimiento sin bloquear listado/conteo ni exponer detalles sensibles', async () => {
    mockDatabase([target('supplier_user', 42, 'supplier-1')], 3);
    mocks.poolQuery.mockRejectedValueOnce(new Error('PG mocked failure'));
    const warning = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    try {
      const result = await caller('commercial_specialist').listUsers();
      expect(result).toMatchObject({ success: true, total: 3, totalPages: 1 });
      expect(result.users[0]).toMatchObject({ supplierName: null, supplierRuc: null, supplierBusinessName: null });
      expect(mocks.poolQuery).toHaveBeenCalledTimes(1);
    } finally {
      warning.mockRestore();
    }
  });
});

describe('Operaciones — visibilidad adicional nunca concede escritura', () => {
  it.each(users.role.enumValues.filter(role => role !== 'store_user'))('no puede crear %s', async role => {
    const db = mockDatabase();
    await expect(caller('operations_specialist').createUser({
      name: 'Bloqueado', email: 'blocked@example.com', password: 'TempPassword123', role,
      assignedSupplierId: 'supplier-1', sendWelcomeEmail: true,
    })).rejects.toMatchObject({ code: 'FORBIDDEN' });
    expect(mocks.getDb).not.toHaveBeenCalled();
    expectNoWrites(db);
  });

  for (const id of [42, 1]) {
    describe(`target operations_specialist id=${id}${id === 1 ? ' (self)' : ''}`, () => {
      it.each([{}, { role: 'store_user' as const, assignedStoreCode: 'FF01' }])('no puede editar ni degradar %j', async data => {
        const db = mockDatabase([target('operations_specialist', id)]);
        await expect(caller('operations_specialist').updateUser({ id, name: 'Bloqueado', ...data }))
          .rejects.toMatchObject({ code: 'FORBIDDEN' });
        expectNoWrites(db);
      });
      it('no puede eliminar', async () => {
        const db = mockDatabase([target('operations_specialist', id)]);
        await expect(caller('operations_specialist').deleteUser({ id })).rejects.toMatchObject({ code: 'FORBIDDEN' });
        expectNoWrites(db);
      });
      it('no puede cambiar contraseña ni notificar', async () => {
        const db = mockDatabase([target('operations_specialist', id)]);
        await expect(caller('operations_specialist').updatePassword({
          id, newPassword: 'NewPassword123', confirmPassword: 'NewPassword123', notifyUser: true,
        })).rejects.toMatchObject({ code: 'FORBIDDEN' });
        expectNoWrites(db);
      });
      it('no puede reenviar activación ni resetear credenciales', async () => {
        const db = mockDatabase([target('operations_specialist', id)]);
        await expect(caller('operations_specialist').resendActivationEmail({ id, resetPassword: true }))
          .rejects.toMatchObject({ code: 'FORBIDDEN' });
        expectNoWrites(db);
      });
    });
  }

  it('no puede promover una tienda a operations_specialist', async () => {
    const db = mockDatabase([target('store_user')]);
    await expect(caller('operations_specialist').updateUser({ id: 42, role: 'operations_specialist' }))
      .rejects.toMatchObject({ code: 'FORBIDDEN' });
    expectNoWrites(db);
  });

  it.each([true, false])('preserva crear tienda (welcome=%s) sin ningún correo real', async sendWelcomeEmail => {
    const db = mockDatabase([]);
    const result = await caller('operations_specialist').createUser({
      name: 'Tienda', email: 'store@example.com', password: 'TempPassword123', role: 'store_user',
      assignedStoreCode: 'FF01', sendWelcomeEmail,
    });
    expect(result).toMatchObject({ success: true, userId: 42, emailSent: sendWelcomeEmail });
    expect(db.values).toHaveBeenCalledWith(expect.objectContaining({
      role: 'store_user', password: 'mock-hash', assignedStoreCode: 'FF01', assignedSupplierId: null,
    }));
    expect(mocks.hashPassword).toHaveBeenCalledWith('TempPassword123');
    expect(mocks.sendActivationEmail).toHaveBeenCalledTimes(sendWelcomeEmail ? 1 : 0);
    expect(mocks.createActivationToken).toHaveBeenCalledTimes(sendWelcomeEmail ? 1 : 0);
    if (sendWelcomeEmail) {
      expect(mocks.sendActivationEmail).toHaveBeenCalledWith(expect.objectContaining({
        email: 'store@example.com', role: 'store_user',
        activationUrl: 'https://portalventas.florayfauna.pe/activate/mock-activation-token',
      }));
      expect(mocks.sendActivationEmail.mock.calls[0][0]).not.toHaveProperty('password');
    }
    expect(mocks.poolQuery).not.toHaveBeenCalled();
    expect(mocks.sendPasswordResetEmail).not.toHaveBeenCalled();
  });

  it('preserva edición de tienda permitida sin cambiar el rol', async () => {
    const db = mockDatabase([target('store_user')]);
    expect(await caller('operations_specialist').updateUser({ id: 42, name: 'Nombre nuevo' })).toMatchObject({ success: true });
    expect(db.set).toHaveBeenCalledWith({ name: 'Nombre nuevo' });
    expect(mocks.poolQuery).not.toHaveBeenCalled();
    expect(mocks.sendActivationEmail).not.toHaveBeenCalled();
  });
});
