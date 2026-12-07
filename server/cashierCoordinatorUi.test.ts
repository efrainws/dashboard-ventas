import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  CASHIER_COORDINATOR_ROLE,
  canCashierCoordinatorAccessPath,
  getRoleHomePath,
  hasCommercialScope,
  isCashierCoordinator,
} from "../shared/roleAccess";

const root = path.resolve(import.meta.dirname, "..");
const source = (file: string) => readFileSync(path.join(root, file), "utf8");
const app = source("client/src/App.tsx");
const router = app.slice(app.indexOf("function Router()"), app.indexOf("function App()"));
const navigation = source("client/src/components/NavigationMenu.tsx");
const tickets = source("client/src/pages/DiscrepancyTickets.tsx");
const home = source("client/src/pages/Home.tsx");
const login = source("client/src/pages/Login.tsx");

describe("Coordinador de Caja: contrato frontend", () => {
  it("es un rol independiente y su inicio es Transacciones Identificadas", () => {
    expect(CASHIER_COORDINATOR_ROLE).toBe("cashier_coordinator");
    expect(isCashierCoordinator(CASHIER_COORDINATOR_ROLE)).toBe(true);
    expect(hasCommercialScope(CASHIER_COORDINATOR_ROLE)).toBe(false);
    expect(getRoleHomePath(CASHIER_COORDINATOR_ROLE)).toBe("/identified-transactions");
    for (const role of ["operations_specialist", "system_specialist", "store_user", "management_user", null, undefined]) {
      expect(isCashierCoordinator(role)).toBe(false);
      expect(getRoleHomePath(role)).toBe("/");
    }
  });

  it("autoriza los dos indicadores, tickets y campañas, sin subrutas", () => {
    for (const route of ["/identified-transactions", "/credit-notes", "/tickets", "/campaigns"]) {
      expect(canCashierCoordinatorAccessPath(route), route).toBe(true);
    }
    for (const route of [
      "/", "/sales", "/hourly", "/sales-vs-target", "/top-products", "/top-customers",
      "/sales-by-shelf", "/sales-by-category", "/admin/users", "/admin/db-connections",
      "/supplier", "/marca-propia", "/monitoreo-proveedores", "/afiliacion", "/terminos",
      "/acceso-vencido", "/style-guide", "/404", "/unknown", "/tickets/1",
      "/credit-notes/extra", "/identified-transactions/extra", "/identified-transactions-extra", "/campaigns/extra",
    ]) {
      expect(canCashierCoordinatorAccessPath(route), route).toBe(false);
    }
  });

  it("resuelve sesión y acceso en Router antes de montar Switch o cualquier página", () => {
    const loadingGuard = router.indexOf("if (loading)");
    const roleGuard = router.indexOf("if (isCoordinator && !isOnboardingPath && !canCashierCoordinatorAccessPath(location))");
    const routeSwitch = router.indexOf("<Switch>");
    expect(loadingGuard).toBeGreaterThan(-1);
    expect(roleGuard).toBeGreaterThan(loadingGuard);
    expect(routeSwitch).toBeGreaterThan(roleGuard);
    expect(router.slice(roleGuard, routeSwitch)).toContain("return <Redirect to={getRoleHomePath(user?.role)} />");
    expect(router).toContain("const [location] = useLocation()");
    // Style Guide y la ruta fallback también quedan detrás de la barrera global.
    expect(router.indexOf('path="/style-guide"')).toBeGreaterThan(roleGuard);
    expect(router.indexOf("<Route component={NotFound}")).toBeGreaterThan(roleGuard);
  });

  it("exceptúa solo login y la ruta de activación con un único token", () => {
    expect(router).toContain('location === "/login" || /^\\/activate\\/[^/]+$/.test(location)');
    expect(router).toContain('<Route path="/activate/:token" component={ActivateAccount} />');
    const onboardingRoute = /^\/activate\/[^/]+$/;
    expect(onboardingRoute.test("/activate/example-token")).toBe(true);
    for (const route of ["/activate", "/activate/", "/activate/token/extra", "/style-guide", "/login/extra"]) {
      expect(onboardingRoute.test(route), route).toBe(false);
    }
  });

  it("no monta popup de proveedores para el coordinador y Home tiene defensa propia", () => {
    expect(router).toContain("{!isCoordinator && <TrialPopup />}");
    expect(app.slice(app.indexOf("function App()"))).not.toContain("<TrialPopup");
    const homeGuard = home.indexOf("if (isCashierCoordinator(user?.role))");
    expect(homeGuard).toBeGreaterThan(-1);
    expect(homeGuard).toBeLessThan(home.indexOf("const salesModules"));
    expect(home.slice(homeGuard, homeGuard + 160)).toContain("<Redirect to={getRoleHomePath(user?.role)} />");
  });

  it("usa el destino por rol después de login sin cambiar la autenticación", () => {
    expect(login).toContain("onSuccess: (data) =>");
    expect(login).toContain("window.location.href = getRoleHomePath(data.user.role)");
    expect(login).toContain("loginMutation.mutate({ email, password })");
    expect(login).toContain("INICIAR SESIÓN");
  });

  it("enlaza logo e Inicio al home por rol en desktop y móvil", () => {
    expect(navigation).toContain("const homePath = getRoleHomePath(user?.role)");
    expect(navigation.match(/href=\{homePath\}/g)).toHaveLength(3);
    expect(navigation.match(/isActive\(homePath\)/g)).toHaveLength(2);
    expect(navigation.match(/Coordinador de Caja/g)).toHaveLength(2);
    expect(navigation).toContain('const ticketsLabel = isCoordinator ? "Mis tickets" : "Tickets"');
    expect(navigation.match(/<span>\{ticketsLabel\}<\/span>/g)).toHaveLength(2);
  });

  it("oculta Ventas, portales y administración sin agregarlo a permisos de operaciones", () => {
    expect(navigation).toMatch(/Dropdown Ventas[^]*?\{!isCoordinator && \(/);
    expect(navigation).toMatch(/Ventas — sección expandible[^]*?\{!isCoordinator && \(/);
    expect(navigation.match(/!isCoordinator && \(\["system_specialist", "admin", "own_brand_user"\]/g)).toHaveLength(2);
    expect(navigation.match(/!isCoordinator && \(\["system_specialist", "operations_specialist", "cst_user"\]/g)).toHaveLength(2);
    expect(navigation.match(/\{!isCoordinator && user\?\.role === "system_specialist" && \(/g)).toHaveLength(2);
    expect(navigation).toContain('salesHref("/identified-transactions")');
    expect(navigation).toContain('salesHref("/credit-notes")');
  });

  it("no envía countOpen para el nuevo rol ni lo consulta desde tickets", () => {
    expect(navigation).toContain('enabled: isAuthenticated && !isCoordinator && user?.role === "system_specialist"');
    expect(navigation.match(/!isCoordinator && openTicketCount !== undefined/g)).toHaveLength(2);
    expect(tickets).not.toContain("countOpen");
  });

  it("restringe opciones de módulo a los dos indicadores y explica el alcance propio", () => {
    const indicators = tickets.slice(tickets.indexOf("const INDICATOR_MODULE_LABELS"), tickets.indexOf("const MODULE_LABELS"));
    expect(indicators).toContain('"identified-transactions": "Transacciones Identificadas"');
    expect(indicators).toContain('"credit-notes": "Notas de Crédito"');
    expect(indicators).not.toContain("sales-by-category");
    expect(tickets).toContain("const moduleOptions = isCoordinator ? INDICATOR_MODULE_LABELS : MODULE_LABELS");
    expect(tickets).toContain("Object.entries(moduleOptions).map");
    expect(tickets).toContain('isCoordinator ? "Mis tickets" : "Tickets de Discrepancias"');
    expect(tickets).toContain("Solo se muestran los tickets que tú has creado.");
    expect(tickets).toContain("...INDICATOR_MODULE_LABELS");
  });

  it("pagina en servidor de 100 en 100 y reinicia al cambiar filtros", () => {
    expect(tickets).toContain("const TICKETS_PAGE_SIZE = 100");
    expect(tickets).toContain("const [offset, setOffset] = useState(0)");
    expect(tickets).toMatch(/trpc\.tickets\.list\.useQuery\(\{[^]*?limit: TICKETS_PAGE_SIZE,[\s]*offset,/);
    expect(tickets).toContain("(tickets?.length ?? 0) === TICKETS_PAGE_SIZE");
    expect(tickets).toContain("changePage(Math.max(0, offset - TICKETS_PAGE_SIZE))");
    expect(tickets).toContain("changePage(offset + TICKETS_PAGE_SIZE)");
    expect(tickets).toContain("setStatusFilter(value); changePage(0)");
    expect(tickets).toContain("setModuleFilter(value); changePage(0)");
    expect(tickets).toContain('setStatusFilter("all"); setModuleFilter("all"); changePage(0)');
    expect(tickets).toContain('aria-label="Paginación de tickets"');
    expect(tickets).toContain("Los indicadores de estado corresponden a los tickets de esta página.");
    expect(tickets).toContain('tickets?.length === 1 ? "ticket" : "tickets"');
    expect(tickets).toContain("No pudimos cargar los tickets. Intenta nuevamente.");
  });

  it("usa iconos Lucide de fecha y tienda, sin emojis", () => {
    expect(tickets).toContain("<CalendarDays className=");
    expect(tickets).toContain("<Store className=");
    expect(tickets).not.toContain("📅");
    expect(tickets).not.toContain("🏪");
  });

  it("mantiene cambio de estado exclusivo para Especialista de Sistemas", () => {
    expect(tickets.match(/\{user\?\.role === "system_specialist" && \(/g)).toHaveLength(2);
    expect(tickets).not.toMatch(/isCoordinator[^\n]*\|\|[^\n]*system_specialist/);
    expect(tickets).toContain("updateStatus.mutate({");
  });
});
