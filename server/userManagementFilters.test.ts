import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildUserListInput, INITIAL_USER_LIST_STATE, userListReducer, type UserListAction, type UserSortBy } from '../client/src/lib/userManagement';
import { userListInputSchema } from './userListQuery';

const source = (file: string) => readFileSync(path.resolve(import.meta.dirname, '..', file), 'utf8');

describe('filtros y contrato de Administración de Usuarios', () => {
  it('envía nombre ascendente, página 1 y 50 filas aceptados por el schema real', () => {
    const input = buildUserListInput(INITIAL_USER_LIST_STATE);
    expect(input).toEqual({ sortBy: 'name', sortDirection: 'asc', page: 1, pageSize: 50 });
    expect(userListInputSchema.parse(input)).toEqual(input);
    expect(userListInputSchema.parse({})).toEqual(input);
  });

  it('recorta búsquedas y envía los cuatro filtros combinados al contrato real', () => {
    const input = buildUserListInput({
      ...INITIAL_USER_LIST_STATE,
      name: '  María  ',
      email: '  maria@empresa.pe  ',
      role: 'store_user',
      assignedStoreCode: 'T02',
      sortBy: 'email',
      sortDirection: 'desc',
      page: 3,
      pageSize: 25,
    });
    expect(input).toEqual({ name: 'María', email: 'maria@empresa.pe', role: 'store_user', assignedStoreCode: 'T02', sortBy: 'email', sortDirection: 'desc', page: 3, pageSize: 25 });
    expect(userListInputSchema.parse(input)).toEqual(input);
  });

  it('omite filtros vacíos y no incluye un orden por asignación/UUID', () => {
    const input = buildUserListInput({ ...INITIAL_USER_LIST_STATE, name: '  ', email: '\t ' });
    expect(input).not.toHaveProperty('name');
    expect(input).not.toHaveProperty('email');
    expect(input).not.toHaveProperty('role');
    expect(input).not.toHaveProperty('assignedStoreCode');
    expect(userListInputSchema.safeParse({ ...input, sortBy: 'assignedSupplierId' }).success).toBe(false);
  });

  it.each([25, 50, 100] as const)('admite %i filas y conserva la paginación servidor', pageSize => {
    const state = userListReducer({ ...INITIAL_USER_LIST_STATE, page: 5 }, { type: 'pageSize', pageSize });
    expect(state.page).toBe(1);
    expect(state.pageSize).toBe(pageSize);
    expect(userListInputSchema.parse(buildUserListInput(state)).pageSize).toBe(pageSize);
    expect(userListInputSchema.safeParse({ pageSize: 101 }).success).toBe(false);
  });

  it.each([
    { type: 'search', name: 'Ana', email: 'ana' },
    { type: 'role', role: 'operations_specialist' },
    { type: 'store', assignedStoreCode: 'T01' },
    { type: 'sort', sortBy: 'lastSignedIn' },
    { type: 'clearFilters' },
  ] satisfies UserListAction[])('reinicia la página al cambiar $type', action => {
    expect(userListReducer({ ...INITIAL_USER_LIST_STATE, page: 8 }, action).page).toBe(1);
  });

  it('combina filtros sin alterar silenciosamente el rol al elegir una tienda', () => {
    const state = userListReducer({ ...INITIAL_USER_LIST_STATE, role: 'operations_specialist' }, { type: 'store', assignedStoreCode: 'T01' });
    expect(buildUserListInput(state)).toMatchObject({ role: 'operations_specialist', assignedStoreCode: 'T01', page: 1 });
  });

  it.each(['email', 'name', 'role', 'lastSignedIn'] satisfies UserSortBy[])('alterna %s asc/desc y cambia otra columna a asc', sortBy => {
    const initial = { ...INITIAL_USER_LIST_STATE, sortBy: 'role' as const, sortDirection: 'desc' as const, page: 6 };
    const ascending = userListReducer(initial, { type: 'sort', sortBy });
    expect(ascending).toMatchObject({ sortBy, sortDirection: 'asc', page: 1 });
    const descending = userListReducer(ascending, { type: 'sort', sortBy });
    expect(descending).toMatchObject({ sortBy, sortDirection: 'desc', page: 1 });
    expect(userListInputSchema.parse(buildUserListInput(descending)).sortDirection).toBe('desc');
  });

  it('limpia sólo filtros: conserva orden y tamaño de página', () => {
    const state = userListReducer({ ...INITIAL_USER_LIST_STATE, name: 'Ana', email: 'ana', role: 'store_user', assignedStoreCode: 'T01', page: 4, pageSize: 100, sortBy: 'email', sortDirection: 'desc' }, { type: 'clearFilters' });
    expect(state).toEqual({ ...INITIAL_USER_LIST_STATE, pageSize: 100, sortBy: 'email', sortDirection: 'desc' });
  });

  it('conecta el input real a listUsers y debounce de 300 ms sin conservar datos anteriores', () => {
    const page = source('client/src/pages/UserManagement.tsx');
    expect(page).toContain('buildUserListInput(listState)');
    expect(page).toContain('trpc.users.listUsers.useQuery(userListInput, {');
    expect(page).toContain('enabled: queriesEnabled && !searchPending');
    expect(page).toContain('placeholderData: undefined');
    expect(page).toContain("setTimeout(() => dispatchList({ type: 'search', name: nameInput, email: emailInput }), 300)");
    for (const setter of ['setNameInput', 'setEmailInput']) {
      expect(page).toMatch(new RegExp(`${setter}\\(event\\.target\\.value\\);\\s*dispatchList\\(\\{ type: 'page', page: 1 \\}\\)`));
    }
    expect(page).toContain('searchPending || usersQuery.isLoading || usersQuery.isFetching');
    expect(page).toContain('!usersLoading && !usersQuery.error && usersQuery.data?.success');
  });

  it('incluye labels de los cuatro filtros, grid responsive, conteo y paginación', () => {
    const page = source('client/src/pages/UserManagement.tsx');
    for (const id of ['user-name-filter', 'user-email-filter', 'user-role-filter', 'user-store-filter', 'user-page-size']) {
      expect(page).toContain(`htmlFor="${id}"`);
      expect(page).toContain(`id="${id}"`);
    }
    expect(page).toContain('grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4');
    expect(page).toContain('Limpiar filtros');
    expect(page).toContain('usersData.total');
    expect(page).toContain('usersData.totalPages');
    expect(page).toContain('aria-label="Paginación de usuarios"');
    expect(page).toContain('[25, 50, 100]');
  });

  it('el router usa el nuevo schema y consulta SQL paginada antes de enriquecer con RUC nullable', () => {
    const router = source('server/userRouter.ts');
    const list = router.slice(router.indexOf('listUsers:'), router.indexOf('previewDomainChangeNotice:'));
    const query = source('server/userListQuery.ts');
    expect(list).toContain('.input(userListInputSchema.optional())');
    expect(list).toContain('buildUserListQuery(currentRole, input, ROLE_LABELS)');
    expect(list).toContain('.where(where).orderBy(...orderBy).limit(pageSize).offset(offset)');
    expect(list).toContain('db.select({ total: count() }).from(users).where(where)');
    expect(list).toContain('totalPages: Math.ceil(total / pageSize)');
    expect(list).toContain('supplierRuc: supplier?.ruc ?? null');
    expect(list).toContain('supplierBusinessName: supplier?.name ?? null');
    expect(list.indexOf('.limit(pageSize)')).toBeLessThan(list.indexOf('pool.query('));
    expect(query).toContain("inArray(users.role, ['store_user', 'operations_specialist'])");
    expect(query).toContain('eq(users.assignedStoreCode, filters.assignedStoreCode)');
    expect(query).toContain('where: and(...conditions)');
  });
});
