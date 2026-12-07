import { z } from 'zod';
import { and, asc, desc, eq, inArray, sql, type SQL } from 'drizzle-orm';
import { users } from '../drizzle/schema';

type UserRole = typeof users.$inferSelect.role;

export const userListInputSchema = z.object({
  name: z.string().trim().max(256).optional(),
  email: z.string().trim().max(320).optional(),
  role: z.enum(users.role.enumValues).optional(),
  assignedStoreCode: z.string().trim().min(1).max(64).optional(),
  sortBy: z.enum(['email', 'name', 'role', 'lastSignedIn']).default('name'),
  sortDirection: z.enum(['asc', 'desc']).default('asc'),
  page: z.number().int().positive().default(1),
  pageSize: z.number().int().min(1).max(100).default(50),
}).refine(({ page, pageSize }) => Number.isSafeInteger((page - 1) * pageSize), {
  message: 'La página solicitada está fuera del rango permitido',
  path: ['page'],
});

export type UserListInput = z.output<typeof userListInputSchema>;

/** ESCAPE explícito evita depender del modo de backslashes de MySQL. */
export function escapeUserListLikeLiteral(value: string): string {
  return value.replace(/[!%_]/g, character => `!${character}`);
}

/** El alcance de sesión y los filtros son condiciones independientes (intersección). */
export function buildUserListQuery(
  currentRole: UserRole,
  input: UserListInput | undefined,
  roleLabels: Record<UserRole, string>,
) {
  const filters = input ?? userListInputSchema.parse({});
  const conditions: SQL[] = [];

  switch (currentRole) {
    case 'system_specialist':
      break;
    case 'operations_specialist':
      conditions.push(inArray(users.role, ['store_user', 'operations_specialist']));
      break;
    case 'cst_user':
      conditions.push(eq(users.role, 'store_user'));
      break;
    case 'commercial_specialist':
    case 'management_user':
      conditions.push(eq(users.role, 'supplier_user'));
      break;
    default:
      // Defensa adicional: un nuevo rol nunca hereda visibilidad implícitamente.
      conditions.push(sql`1 = 0`);
  }

  if (filters.role) conditions.push(eq(users.role, filters.role));
  if (filters.assignedStoreCode) {
    conditions.push(eq(users.role, 'store_user'));
    conditions.push(eq(users.assignedStoreCode, filters.assignedStoreCode));
  }
  if (filters.name) {
    conditions.push(sql`lower(${users.name}) like lower(${`%${escapeUserListLikeLiteral(filters.name)}%`}) escape '!'`);
  }
  if (filters.email) {
    conditions.push(sql`lower(${users.email}) like lower(${`%${escapeUserListLikeLiteral(filters.email)}%`}) escape '!'`);
  }

  // MySQL ordenaría un ENUM por su ordinal; CASE ordena por las etiquetas de la UI.
  const roleLabel = sql`case ${users.role} ${sql.join(
    users.role.enumValues.map(role => sql`when ${role} then ${roleLabels[role]}`),
    sql` `,
  )} else '' end`;
  const sortColumns = {
    email: users.email,
    name: users.name,
    role: roleLabel,
    lastSignedIn: users.lastSignedIn,
  } as const;
  const direction = filters.sortDirection === 'desc' ? desc : asc;

  return {
    where: and(...conditions),
    orderBy: [direction(sortColumns[filters.sortBy]), asc(users.id)],
    page: filters.page,
    pageSize: filters.pageSize,
    offset: (filters.page - 1) * filters.pageSize,
  };
}
