export type UserRole =
  | 'system_specialist'
  | 'operations_specialist'
  | 'cst_user'
  | 'commercial_specialist'
  | 'management_user'
  | 'store_user'
  | 'supplier_user'
  | 'own_brand_user'
  | 'cashier_coordinator';

export const USER_ROLE_LABELS: Record<UserRole, string> = {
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

export type ManagedUser = {
  id: number;
  username: string | null;
  name: string | null;
  email: string | null;
  role: UserRole;
  assignedStoreCode: string | null;
  assignedSupplierId: string | null;
  supplierRuc: string | null;
  supplierBusinessName: string | null;
  supplierName: string | null;
  loginMethod: string | null;
  createdAt: Date | string;
  updatedAt: Date | string;
  lastSignedIn: Date | string | null;
};

export type UserSortBy = 'email' | 'name' | 'role' | 'lastSignedIn';
export type UserSortDirection = 'asc' | 'desc';
export type UserPageSize = 25 | 50 | 100;

export type UserListState = {
  name: string;
  email: string;
  role: UserRole | 'all';
  assignedStoreCode: string;
  sortBy: UserSortBy;
  sortDirection: UserSortDirection;
  page: number;
  pageSize: UserPageSize;
};

export const INITIAL_USER_LIST_STATE: UserListState = {
  name: '',
  email: '',
  role: 'all',
  assignedStoreCode: 'all',
  sortBy: 'name',
  sortDirection: 'asc',
  page: 1,
  pageSize: 50,
};

export type UserListInput = {
  name?: string;
  email?: string;
  role?: UserRole;
  assignedStoreCode?: string;
  sortBy: UserSortBy;
  sortDirection: UserSortDirection;
  page: number;
  pageSize: UserPageSize;
};

export function buildUserListInput(state: UserListState): UserListInput {
  const name = state.name.trim();
  const email = state.email.trim();
  return {
    ...(name ? { name } : {}),
    ...(email ? { email } : {}),
    ...(state.role !== 'all' ? { role: state.role } : {}),
    ...(state.assignedStoreCode !== 'all' ? { assignedStoreCode: state.assignedStoreCode } : {}),
    sortBy: state.sortBy,
    sortDirection: state.sortDirection,
    page: state.page,
    pageSize: state.pageSize,
  };
}

// Sólo política de presentación. El backend sigue siendo la autoridad de permisos.
export function canAccessUserManagement(role: string | null | undefined): boolean {
  return role === 'system_specialist' || role === 'operations_specialist' || role === 'cst_user';
}

export function canQueryUserManagement(role: string | null | undefined, authLoading: boolean): boolean {
  return !authLoading && canAccessUserManagement(role);
}

export function canManageTarget(currentRole: string | null | undefined, targetRole: UserRole): boolean {
  if (currentRole === 'system_specialist') return true;
  return (currentRole === 'operations_specialist' || currentRole === 'cst_user') && targetRole === 'store_user';
}

export function getSelectableUserRoles(currentRole: UserRole): UserRole[] {
  if (currentRole === 'system_specialist') return Object.keys(USER_ROLE_LABELS) as UserRole[];
  if (currentRole === 'operations_specialist') return ['store_user', 'operations_specialist'];
  if (currentRole === 'cst_user') return ['store_user'];
  return [];
}

export type UserListAction =
  | { type: 'search'; name: string; email: string }
  | { type: 'role'; role: UserRole | 'all' }
  | { type: 'store'; assignedStoreCode: string }
  | { type: 'sort'; sortBy: UserSortBy }
  | { type: 'page'; page: number }
  | { type: 'pageSize'; pageSize: UserPageSize }
  | { type: 'clearFilters' };

export function userListReducer(state: UserListState, action: UserListAction): UserListState {
  switch (action.type) {
    case 'search': {
      const name = action.name.trim();
      const email = action.email.trim();
      if (name === state.name && email === state.email) return state;
      return { ...state, name, email, page: 1 };
    }
    case 'role':
      return { ...state, role: action.role, page: 1 };
    case 'store':
      return { ...state, assignedStoreCode: action.assignedStoreCode, page: 1 };
    case 'sort':
      return {
        ...state,
        sortBy: action.sortBy,
        sortDirection: state.sortBy === action.sortBy && state.sortDirection === 'asc' ? 'desc' : 'asc',
        page: 1,
      };
    case 'page':
      return { ...state, page: Math.max(1, Math.trunc(action.page)) };
    case 'pageSize':
      return { ...state, pageSize: action.pageSize, page: 1 };
    case 'clearFilters':
      return { ...state, name: '', email: '', role: 'all', assignedStoreCode: 'all', page: 1 };
  }
}

export function getSupplierPresentation(user: Pick<ManagedUser, 'supplierRuc' | 'supplierBusinessName'>) {
  const ruc = user.supplierRuc?.trim() || null;
  return {
    ruc: ruc || 'RUC no disponible',
    // No inferir RUC/razón social a partir del nombre legado, UUID o consultas locales.
    businessName: ruc ? user.supplierBusinessName?.trim() || null : null,
  };
}

export function getUserPageRange(total: number, page: number, pageSize: number, visibleCount: number) {
  if (total === 0 || visibleCount === 0) return { from: 0, to: 0 };
  const from = (page - 1) * pageSize + 1;
  return { from, to: Math.min(total, from + visibleCount - 1) };
}
