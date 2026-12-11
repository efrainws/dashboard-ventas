import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import NotFound from "@/pages/NotFound";
import { Route, Switch, Redirect, useLocation } from "wouter";
import ErrorBoundary from "./components/ErrorBoundary";
import { ThemeProvider } from "./contexts/ThemeContext";
import { FiltersProvider } from "./contexts/FiltersContext";
import { IgvProvider } from "./contexts/IgvContext";
import { useAuth } from "./_core/hooks/useAuth";
import Home from "./pages/Home";
import SalesByCategory from "./pages/SalesByCategory";
import HourlyAnalysis from "./pages/HourlyAnalysis";
import UserManagement from "./pages/UserManagement";
import Login from "./pages/Login";
import ActivateAccount from "./pages/ActivateAccount";
import SalesVsTarget from "./pages/SalesVsTarget";
import DiscrepancyTickets from "./pages/DiscrepancyTickets";
import IdentifiedTransactions from "./pages/IdentifiedTransactions";
import SupplierHome from "./pages/SupplierHome";
import TopProducts from "./pages/TopProducts";
import SupplierPortal from "./pages/SupplierPortal";
import { AccessDenied } from "./components/AccessDenied";
import { Loader2 } from "lucide-react";
import TermsPage from "./pages/TermsPage";
import AccessExpiredPage from "./pages/AccessExpiredPage";
import SupplierMonitor from "./pages/SupplierMonitor";
import AffiliationReport from "./pages/AffiliationReport";
import OwnBrandPortal from "./pages/OwnBrandPortal";
import { TrialPopup } from "./components/TrialPopup";
import StyleGuide from "./pages/StyleGuide";
import DatabaseConnections from "./pages/DatabaseConnections";
import CreditNotes from "./pages/CreditNotes";
import TopCustomers from "./pages/TopCustomers";
import SalesByShelf from "./pages/SalesByShelf";
import SalesByCategoryAnalysis from "./pages/SalesByCategoryAnalysis";
import Campaigns from "./pages/Campaigns";
import { canViewCampaigns } from "@shared/campaigns";
import { canAccessUserManagement } from "./lib/userManagement";
import {
  canCashierCoordinatorAccessPath,
  getRoleHomePath,
  hasCommercialScope,
  isCashierCoordinator,
} from "@shared/roleAccess";

type RouteGuard = "no_supplier" | "no_own_brand" | "managers_only" | "user_management" | "system_specialist_strict" | "own_brand_only" | "campaigns";

/**
 * Ruta protegida con autenticación y control de acceso por perfil.
 *
 * guard="no_supplier" → bloquea a supplier_user (páginas generales del sistema)
 * guard="managers_only" → system_specialist, cst_user y roles de alcance comercial
 */
function ProtectedRoute({
  component: Component,
  path,
  guard,
}: {
  component: React.ComponentType;
  path: string;
  guard?: RouteGuard;
}) {
  const { user, loading } = useAuth();

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
        <span className="ml-2 text-lg font-medium">Verificando autenticación...</span>
      </div>
    );
  }

  if (!user) {
    return <Redirect to="/login" />;
  }

  // supplier_user → redirigir siempre a su portal exclusivo (excepto si ya está en /supplier)
  if (user.role === "supplier_user" && path !== "/supplier") {
    return <Redirect to="/supplier" />;
  }

  // Guard: bloquear supplier_user en páginas generales
  if (guard === "no_supplier" && user.role === "supplier_user") {
    return <AccessDenied />;
  }

  // Guard: bloquear own_brand_user en indicadores de operación
  if (guard === "no_own_brand" && user.role === "own_brand_user") {
    return <AccessDenied />;
  }

  if (guard === "campaigns" && !canViewCampaigns(user.role)) {
    return <AccessDenied />;
  }

  // Guard: solo roles gestores pueden acceder
  if (
    guard === "managers_only" &&
    user.role !== "system_specialist" &&
    user.role !== "cst_user" &&
    !hasCommercialScope(user.role)
  ) {
    return <AccessDenied />;
  }

  // Misma política de entrada que la pantalla; la API limita las acciones por rol.
  if (guard === "user_management" && !canAccessUserManagement(user.role)) {
    return <AccessDenied />;
  }

  // Guard: SOLO system_specialist (sin operations_specialist)
  if (guard === "system_specialist_strict" && user.role !== "system_specialist") {
    return <AccessDenied />;
  }

  // Guard: own_brand_user, system_specialist, admin y roles de alcance comercial
  const OWN_BRAND_ROLES = ["own_brand_user", "system_specialist", "admin", "commercial_specialist", "management_user"];
  if (guard === "own_brand_only" && !OWN_BRAND_ROLES.includes(user.role)) {
    return <AccessDenied />;
  }

  // Rutas de ventas accesibles para own_brand_user (tableros generales)
  const SALES_ROUTES_FOR_OWN_BRAND = ["/", "/sales", "/hourly", "/sales-vs-target", "/top-products", "/top-customers", "/sales-by-shelf", "/sales-by-category", "/tickets"];
  const isOnSalesRoute = SALES_ROUTES_FOR_OWN_BRAND.some((r) => path === r || path.startsWith(r + "/"));
  // own_brand_user → puede acceder a ventas y a su portal; en cualquier otra ruta va a /marca-propia
  if (user.role === "own_brand_user" && path !== "/marca-propia" && !isOnSalesRoute) {
    return <Redirect to="/marca-propia" />;
  }

  return <Component />;
}

function Router() {
  const { user, loading } = useAuth();
  const [location] = useLocation();
  const isCoordinator = isCashierCoordinator(user?.role);
  // Solo las rutas públicas reales de onboarding quedan fuera de la allowlist.
  const isOnboardingPath = location === "/login" || /^\/activate\/[^/]+$/.test(location);

  // Resolver la sesión ANTES de montar páginas, incluso rutas sin ProtectedRoute.
  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center" role="status">
        <Loader2 className="h-8 w-8 animate-spin text-primary" aria-label="Cargando" />
        <span className="ml-2 text-lg font-medium">Verificando autenticación...</span>
      </div>
    );
  }

  if (isCoordinator && !isOnboardingPath && !canCashierCoordinatorAccessPath(location)) {
    return <Redirect to={getRoleHomePath(user?.role)} />;
  }

  return (
    <>
    {!isCoordinator && <TrialPopup />}
    <Switch>
      <Route path="/login" component={Login} />
      <Route path="/activate/:token" component={ActivateAccount} />

      {/* Style Guide — página pública de referencia de diseño, sin autenticación */}
      <Route path="/style-guide" component={StyleGuide} />

      {/* Portal exclusivo para proveedores */}
      <Route path="/supplier">
        {() => <ProtectedRoute component={SupplierPortal} path="/supplier" />}
      </Route>

      {/* Términos del servicio — accesible para proveedores */}
      <Route path="/terminos">
        {() => <ProtectedRoute component={TermsPage} path="/terminos" />}
      </Route>

      {/* Acceso vencido — accesible para proveedores */}
      <Route path="/acceso-vencido">
        {() => <ProtectedRoute component={AccessExpiredPage} path="/acceso-vencido" />}
      </Route>

      {/* Portal Marca Propia — own_brand_user, system_specialist, admin */}
      <Route path="/marca-propia">
        {() => <ProtectedRoute component={OwnBrandPortal} path="/marca-propia" guard="own_brand_only" />}
      </Route>

      {/* Monitoreo de proveedores — solo especialistas */}
      <Route path="/monitoreo-proveedores">
        {() => <ProtectedRoute component={SupplierMonitor} path="/monitoreo-proveedores" guard="managers_only" />}
      </Route>

      {/* Reporte de afiliación — solo especialistas */}
      <Route path="/afiliacion">
        {() => <ProtectedRoute component={AffiliationReport} path="/afiliacion" guard="managers_only" />}
      </Route>

      {/* Páginas generales — bloqueadas para supplier_user */}
      <Route path="/">
        {() => <ProtectedRoute component={Home} path="/" guard="no_supplier" />}
      </Route>
      <Route path="/sales">
        {() => <ProtectedRoute component={SalesByCategory} path="/sales" guard="no_supplier" />}
      </Route>
      <Route path="/hourly">
        {() => <ProtectedRoute component={HourlyAnalysis} path="/hourly" guard="no_supplier" />}
      </Route>
      <Route path="/sales-vs-target">
        {() => <ProtectedRoute component={SalesVsTarget} path="/sales-vs-target" guard="no_supplier" />}
      </Route>
      <Route path="/tickets">
        {() => <ProtectedRoute component={DiscrepancyTickets} path="/tickets" guard="no_supplier" />}
      </Route>
      <Route path="/identified-transactions">
        {() => (
          <ProtectedRoute
            component={IdentifiedTransactions}
            path="/identified-transactions"
            guard="no_own_brand"
          />
        )}
      </Route>
      <Route path="/top-products">
        {() => <ProtectedRoute component={TopProducts} path="/top-products" guard="no_supplier" />}
      </Route>
      <Route path="/credit-notes">
        {() => <ProtectedRoute component={CreditNotes} path="/credit-notes" guard="no_own_brand" />}
      </Route>
      <Route path="/top-customers">
        {() => <ProtectedRoute component={TopCustomers} path="/top-customers" guard="no_supplier" />}
      </Route>
      <Route path="/sales-by-shelf">
        {() => <ProtectedRoute component={SalesByShelf} path="/sales-by-shelf" guard="no_supplier" />}
      </Route>
      <Route path="/sales-by-category">
        {() => <ProtectedRoute component={SalesByCategoryAnalysis} path="/sales-by-category" guard="no_supplier" />}
      </Route>

      <Route path="/campaigns">
        {() => <ProtectedRoute component={Campaigns} path="/campaigns" guard="campaigns" />}
      </Route>

      {/* Gestión de usuarios — Sistemas, Operaciones y CST; acciones acotadas en API */}
      <Route path="/admin/users">
        {() => <ProtectedRoute component={UserManagement} path="/admin/users" guard="user_management" />}
      </Route>

      {/* Conexiones de base de datos — SOLO system_specialist */}
      <Route path="/admin/db-connections">
        {() => <ProtectedRoute component={DatabaseConnections} path="/admin/db-connections" guard="system_specialist_strict" />}
      </Route>

      <Route path="/404" component={NotFound} />
      {/* Final fallback route */}
      <Route component={NotFound} />
    </Switch>
    </>
  );
}

function App() {
  return (
    <ErrorBoundary>
      <ThemeProvider defaultTheme="system" switchable={true}>
        <FiltersProvider>
          <IgvProvider>
            <TooltipProvider>
              <Toaster />
              <Router />
            </TooltipProvider>
          </IgvProvider>
        </FiltersProvider>
      </ThemeProvider>
    </ErrorBoundary>
  );
}

export default App;
