import { describe, expect, it } from 'vitest';
import { count, sql } from 'drizzle-orm';
import { MySqlDialect } from 'drizzle-orm/mysql-core';
import { drizzle } from 'drizzle-orm/mysql2';
import { users } from '../drizzle/schema';
import { buildUserListQuery, escapeUserListLikeLiteral, userListInputSchema } from './userListQuery';

type UserRole = typeof users.$inferSelect.role;
const labels: Record<UserRole, string> = {
  system_specialist: 'Especialista de Sistemas',
  operations_specialist: 'Especialista de Operaciones',
  cst_user: 'Usuario CST',
  commercial_specialist: 'Especialista Comercial',
  management_user: 'Gerencia',
  store_user: 'Usuario Tienda',
  supplier_user: 'Usuario Proveedor',
  own_brand_user: 'Usuario Marca Propia',
  cashier_coordinator: 'Coordinador de Caja',
};
const dialect = new MySqlDialect();
// drizzle.mock() solo construye SQL: no hay cliente ni conexión de base de datos.
const db = drizzle.mock();
const managers: Array<[UserRole, string[]]> = [
  ['system_specialist', []],
  ['operations_specialist', ['store_user', 'operations_specialist']],
  ['cst_user', ['store_user']],
  ['commercial_specialist', ['supplier_user']],
  ['management_user', ['supplier_user']],
];

function query(role: UserRole, rawInput?: Parameters<typeof userListInputSchema.parse>[0]) {
  return buildUserListQuery(role, rawInput === undefined ? undefined : userListInputSchema.parse(rawInput), labels);
}

function conditionSql(role: UserRole, rawInput?: Parameters<typeof userListInputSchema.parse>[0]) {
  return dialect.sqlToQuery(query(role, rawInput).where ?? sql``);
}

describe('listUsers — alcance SQL independiente de filtros', () => {
  it.each(managers)('%s aplica siempre el alcance de sesión', (role, scope) => {
    const compiled = conditionSql(role);
    expect(compiled.params).toEqual(scope);
    if (role === 'operations_specialist') expect(compiled.sql).toContain('`users`.`role` in (?, ?)');
    if (role === 'system_specialist') expect(compiled.sql).toBe('');
  });

  for (const [managerRole, scope] of managers) {
    it.each(users.role.enumValues)(`${managerRole} intersecta el filtro %s sin sustituir el alcance`, requestedRole => {
      const compiled = conditionSql(managerRole, { role: requestedRole });
      expect(compiled.params).toEqual([...scope, requestedRole]);
      if (scope.length) expect(compiled.sql).toContain(' and ');
    });
  }

  it.each(managers)('%s exige store_user además del código de tienda', (role, scope) => {
    const compiled = conditionSql(role, { assignedStoreCode: '  FF01  ' });
    expect(compiled.params).toEqual([...scope, 'store_user', 'FF01']);
    expect(compiled.sql).toContain('`users`.`assigned_store_code` = ?');
  });

  it.each(managers)('%s no amplía su alcance con rol extranjero y tienda', (role, scope) => {
    const compiled = conditionSql(role, { role: 'supplier_user', assignedStoreCode: 'FF01' });
    expect(compiled.params).toEqual([...scope, 'supplier_user', 'store_user', 'FF01']);
  });

  it.each(['store_user', 'supplier_user', 'own_brand_user', 'cashier_coordinator'] as const)(
    'defensa adicional para %s deniega por defecto', role => {
      expect(conditionSql(role, { role: 'system_specialist' }).sql).toContain('1 = 0');
    },
  );
});

describe('listUsers — SQL literal y parametrizado', () => {
  it('busca substrings case insensitive con %/_/! literales y conserva backslashes', () => {
    const name = "  ACME%_!\\ ' OR 1=1 --  ";
    const email = '  TEST_100%@EXAMPLE.COM  ';
    const compiled = conditionSql('operations_specialist', { name, email });
    expect(compiled.sql).toContain("lower(`users`.`name`) like lower(?) escape '!'");
    expect(compiled.sql).toContain("lower(`users`.`email`) like lower(?) escape '!'");
    expect(compiled.sql).not.toContain('ACME');
    expect(compiled.sql).not.toContain('OR 1=1');
    expect(compiled.params).toEqual([
      'store_user', 'operations_specialist',
      "%ACME!%!_!!\\ ' OR 1=1 --%", '%TEST!_100!%@EXAMPLE.COM%',
    ]);
    expect(escapeUserListLikeLiteral('%_!\\')).toBe('!%!_!!\\');
  });

  it('ignora texto vacío tras trim sin añadir LIKE', () => {
    expect(conditionSql('system_specialist', { name: '  ', email: '\t' })).toEqual({ sql: '', params: [] });
  });

  it('count comparte el WHERE completo y no usa paginado ni orden', () => {
    const options = query('operations_specialist', {
      name: 'Nombre', email: 'mail', role: 'store_user', assignedStoreCode: 'FF01', page: 3, pageSize: 10,
    });
    const page = db.select({ id: users.id }).from(users).where(options.where)
      .orderBy(...options.orderBy).limit(options.pageSize).offset(options.offset).toSQL();
    const counted = db.select({ total: count() }).from(users).where(options.where).toSQL();
    const whereClause = dialect.sqlToQuery(options.where!);
    expect(page.sql).toContain(`where ${whereClause.sql} order by`);
    expect(counted.sql).toBe(`select count(*) from \`users\` where ${whereClause.sql}`);
    expect(counted.params).toEqual(whereClause.params);
    expect(page.params).toEqual([...whereClause.params, 10, 20]);
    expect(page.sql).toContain('order by `users`.`name` asc, `users`.`id` asc limit ? offset ?');
  });
});

describe('listUsers — allowlist de orden y paginado', () => {
  it('admite llamada sin input y usa name asc, página 1 y tamaño 50', () => {
    expect(query('system_specialist')).toMatchObject({ page: 1, pageSize: 50, offset: 0 });
    const compiled = dialect.sqlToQuery(sql.join(query('system_specialist').orderBy, sql`, `));
    expect(compiled.sql).toBe('`users`.`name` asc, `users`.`id` asc');
    expect(userListInputSchema.parse({})).toMatchObject({ sortBy: 'name', sortDirection: 'asc', page: 1, pageSize: 50 });
  });

  for (const sortBy of ['email', 'name', 'lastSignedIn'] as const) {
    it.each(['asc', 'desc'] as const)(`${sortBy} %s se ordena en SQL con desempate ID estable`, sortDirection => {
      const options = query('system_specialist', { sortBy, sortDirection });
      expect(dialect.sqlToQuery(sql.join(options.orderBy, sql`, `)).sql)
        .toBe(`\`users\`.\`${sortBy}\` ${sortDirection}, \`users\`.\`id\` asc`);
    });
  }

  it.each(['asc', 'desc'] as const)('rol %s utiliza etiquetas españolas en CASE (no ordinal ENUM)', sortDirection => {
    const options = query('system_specialist', { sortBy: 'role', sortDirection });
    const compiled = dialect.sqlToQuery(sql.join(options.orderBy, sql`, `));
    expect(compiled.sql.startsWith('case `users`.`role` when ? then ?')).toBe(true);
    expect(compiled.sql.endsWith(`end ${sortDirection}, \`users\`.\`id\` asc`)).toBe(true);
    expect(compiled.params).toEqual(users.role.enumValues.flatMap(role => [role, labels[role]]));
  });

  it('permite tamaño 100 y páginas fuera del total (el router devuelve lista vacía)', () => {
    expect(query('system_specialist', { page: 9, pageSize: 100 })).toMatchObject({ page: 9, pageSize: 100, offset: 800 });
  });

  it.each([
    { sortBy: 'password' }, { sortBy: 'name; DROP TABLE users' }, { sortDirection: 'ASC' },
    { sortDirection: 'invalid' }, { role: 'admin' }, { page: 0 }, { page: -1 }, { page: 1.5 },
    { page: '2' }, { page: Infinity }, { page: Number.MAX_SAFE_INTEGER + 1 },
    { page: Number.MAX_SAFE_INTEGER, pageSize: 100 },
    { pageSize: 0 }, { pageSize: -1 }, { pageSize: 101 }, { pageSize: 1.5 }, { pageSize: '10' },
    { assignedStoreCode: '  ' }, { assignedStoreCode: 'x'.repeat(65) },
    { name: 'x'.repeat(257) }, { email: 'x'.repeat(321) },
  ])('rechaza entrada inválida %j', input => {
    expect(userListInputSchema.safeParse(input).success).toBe(false);
  });

  it('recorta y admite límites razonables de filtros', () => {
    expect(userListInputSchema.parse({ name: ' Nombre ', email: ' MAIL ', assignedStoreCode: ' FF01 ' }))
      .toMatchObject({ name: 'Nombre', email: 'MAIL', assignedStoreCode: 'FF01' });
    expect(userListInputSchema.safeParse({ name: 'x'.repeat(256), email: 'x'.repeat(320) }).success).toBe(true);
  });
});
