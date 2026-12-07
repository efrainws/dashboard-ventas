export const MANAGEMENT_ROLE = "management_user" as const;

/**
 * Roles que comparten el alcance funcional comercial. Mantenerlos juntos evita
 * que el rol Gerencia se desvíe de Especialista Comercial en controles de acceso.
 */
export const COMMERCIAL_SCOPE_ROLES = [
  "commercial_specialist",
  MANAGEMENT_ROLE,
] as const;

export function hasCommercialScope(role: string | null | undefined): boolean {
  return COMMERCIAL_SCOPE_ROLES.includes(role as typeof COMMERCIAL_SCOPE_ROLES[number]);
}

export function hasCommercialOrSystemScope(role: string | null | undefined): boolean {
  return role === "system_specialist" || hasCommercialScope(role);
}

/** Roles con la autorización existente para modificar asociaciones producto-góndola. */
export const SHELF_REASSIGN_ROLES = [
  "cst_user",
  "commercial_specialist",
  MANAGEMENT_ROLE,
  "system_specialist",
] as const;

export function canReassignShelfProducts(role: string | null | undefined): boolean {
  return SHELF_REASSIGN_ROLES.includes(role as typeof SHELF_REASSIGN_ROLES[number]);
}

/** Coordinación de caja no hereda permisos comerciales ni administrativos. */
export const CASHIER_COORDINATOR_ROLE = "cashier_coordinator" as const;

export function isCashierCoordinator(role: string | null | undefined): boolean {
  return role === CASHIER_COORDINATOR_ROLE;
}

export const CASHIER_OPERATION_MODULES = [
  "identified-transactions",
  "credit-notes",
] as const;

const CASHIER_OPERATION_QUERIES = new Set([
  "sales.getIdentifiedTransactions",
  "sales.getIdentifiedTransactionsByCashier",
  "sales.getCreditNotes",
  "sales.getCreditNotesByCashier",
  "sales.getCreditNoteTransactionsByCashier",
  "sales.getTransactionDetail",
]);

export function isCashierOperationQuery(path: string): boolean {
  return CASHIER_OPERATION_QUERIES.has(path);
}

const CASHIER_CAMPAIGN_QUERIES = new Set(["campaigns.list", "campaigns.getById", "campaigns.catalog", "campaigns.stores", "campaigns.analyze"]);
const CASHIER_CAMPAIGN_MUTATIONS = new Set(["campaigns.create", "campaigns.update", "campaigns.cancel"]);

/** Deny-by-default: validar ruta RPC completa Y tipo antes de procesar input. */
export function canCashierCoordinatorCallProcedure(path: string, type: string): boolean {
  if (type === "query") {
    return isCashierOperationQuery(path) || path === "tickets.list" || path === "tickets.getById" || CASHIER_CAMPAIGN_QUERIES.has(path);
  }
  return type === "mutation" && (path === "tickets.create" || CASHIER_CAMPAIGN_MUTATIONS.has(path));
}

export function canCashierCoordinatorReportModule(module: string): boolean {
  return CASHIER_OPERATION_MODULES.includes(module as typeof CASHIER_OPERATION_MODULES[number]);
}

export function canCashierCoordinatorAccessPath(path: string): boolean {
  return path === "/identified-transactions" || path === "/credit-notes" || path === "/tickets" || path === "/campaigns";
}

export function getRoleHomePath(role: string | null | undefined): string {
  return isCashierCoordinator(role) ? "/identified-transactions" : "/";
}
