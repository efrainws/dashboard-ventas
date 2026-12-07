import { useEffect, useState } from "react";
import { Link, useLocation } from "wouter";
import { useAuth } from "@/_core/hooks/useAuth";
import { useTheme } from "@/contexts/ThemeContext";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  DropdownMenuGroup,
} from "@/components/ui/dropdown-menu";
import {
  LogOut,
  User,
  ChevronDown,
  Home,
  BarChart3,
  Clock,
  Target,
  Ticket,
  Users,
  UserCheck,
  Truck,
  Menu,
  X,
  Trophy,
  Activity,
  Tag,
  Layers,
  Database,
  ReceiptText,
  LayoutGrid,
  FolderTree,
  Gauge,
} from "lucide-react";
import { trpc } from "@/lib/trpc";
import { getLoginUrl } from "@/const";
import { getRoleHomePath, hasCommercialScope, isCashierCoordinator } from "@shared/roleAccess";
import { canViewCampaigns } from "@shared/campaigns";
import {
  buildTemporalNavigationHref,
  type SalesTemporalPageId,
} from "@shared/temporalFilterState";
import { toast } from "sonner";

const SALES_TEMPORAL_PAGES: Record<string, SalesTemporalPageId> = {
  "/sales": "P01",
  "/hourly": "P02",
  "/sales-vs-target": "P03",
  "/top-products": "P04",
  "/top-customers": "P05",
  "/sales-by-shelf": "P06",
  "/sales-by-category": "P07",
  "/credit-notes": "P08",
  "/identified-transactions": "P09",
  "/supplier": "P10",
  "/marca-propia": "P11",
};

export function NavigationMenu() {
  const [location] = useLocation();
  const { user, logout, isAuthenticated } = useAuth();
  const { effectiveTheme } = useTheme();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [salesExpanded, setSalesExpanded] = useState(false);
  const [opsExpanded, setOpsExpanded] = useState(false);
  const isCoordinator = isCashierCoordinator(user?.role);
  const homePath = getRoleHomePath(user?.role);
  const ticketsLabel = isCoordinator ? "Mis tickets" : "Tickets";

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const notice = params.get("aviso_periodo");
    if (!notice) return;

    toast.message(
      notice === "conservado"
        ? "Se conservó el período temporal compatible."
        : "Se aplicó el período predeterminado de este módulo.",
    );
    params.delete("aviso_periodo");
    const query = params.toString();
    window.history.replaceState({}, "", `${window.location.pathname}${query ? `?${query}` : ""}`);
  }, [location]);

  const { data: openTicketCount } = trpc.tickets.countOpen.useQuery(undefined, {
    enabled: isAuthenticated && !isCoordinator && user?.role === "system_specialist",
    refetchInterval: 60_000,
  });

  // Logo según tema: Logoclarochico para tema oscuro, Logonegro para tema claro
  const logoSrc = effectiveTheme === "dark" ? "/Logoclarochico.svg" : "/Logonegro.svg";

  const isActive = (path: string) => location === path;
  const isSalesActive =
    location.startsWith("/sales") ||
    location.startsWith("/hourly") ||
    location.startsWith("/sales-vs-target") ||
    location.startsWith("/top-products") ||
    location.startsWith("/top-customers") ||
    location.startsWith("/sales-by-shelf") ||
    location.startsWith("/sales-by-category") ||
    location === "/campaigns";
  const isOpsActive =
    location.startsWith("/identified-transactions") ||
    location.startsWith("/credit-notes");

  const salesHref = (destinationPath: string) => {
    const from = SALES_TEMPORAL_PAGES[location];
    const to = SALES_TEMPORAL_PAGES[destinationPath];
    if (!from || !to) return destinationPath;
    return buildTemporalNavigationHref(destinationPath, from, to, window.location.search);
  };

  const closeMobile = () => {
    setMobileOpen(false);
    setSalesExpanded(false);
    setOpsExpanded(false);
  };

  if (!isAuthenticated) {
    return (
      <nav className="border-b border-border bg-[var(--surface-page)]">
        <div className="container flex h-[4.5rem] items-center justify-between">
          <Link href="/" className="flex items-center space-x-2">
            <img src={logoSrc} alt="Flora & Fauna" className="h-6 w-auto" />
          </Link>
          <Button asChild>
            <a href={getLoginUrl()}>Iniciar Sesión</a>
          </Button>
        </div>
      </nav>
    );
  }

  return (
      <nav className="sticky top-0 z-50 border-b border-border bg-[var(--surface-page)]">
      <div className="container flex h-[4.5rem] items-center justify-between">
        {/* Logo */}
        <Link href={homePath} className="flex items-center space-x-2" onClick={closeMobile}>
          <img src={logoSrc} alt="Flora & Fauna" className="h-7 w-auto" />
        </Link>

        {/* ── DESKTOP NAV (md+) ── */}
        <div className="hidden md:flex items-stretch self-stretch">
          <Link
            href={homePath}
            className={`flex items-center space-x-2 border-b-2 px-4 font-heading text-xs font-bold uppercase tracking-[0.1em] transition-colors hover:text-primary ${
              isActive(homePath) ? "border-primary text-primary" : "border-transparent text-muted-foreground"
            }`}
          >
            <Home className="h-4 w-4" />
            <span>Inicio</span>
          </Link>

          {/* Dropdown Ventas */}
          {!isCoordinator && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant="ghost"
                className={`h-full rounded-none border-b-2 px-4 text-xs ${
                  isSalesActive ? "border-primary text-primary" : "border-transparent text-muted-foreground"
                }`}
              >
                <BarChart3 className="h-4 w-4" />
                <span>Ventas</span>
                <ChevronDown className="h-4 w-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-56">
              <DropdownMenuLabel>Análisis de Ventas</DropdownMenuLabel>
              <DropdownMenuSeparator />
              <DropdownMenuGroup>
                <DropdownMenuItem asChild>
                  <Link href={salesHref("/sales")} className="flex items-center w-full cursor-pointer">
                    <BarChart3 className="mr-2 h-4 w-4" />
                    <span>Análisis General</span>
                  </Link>
                </DropdownMenuItem>
                <DropdownMenuItem asChild>
                  <Link href={salesHref("/hourly")} className="flex items-center w-full cursor-pointer">
                    <Clock className="mr-2 h-4 w-4" />
                    <span>Análisis por Horas</span>
                  </Link>
                </DropdownMenuItem>
                <DropdownMenuItem asChild>
                  <Link href={salesHref("/sales-vs-target")} className="flex items-center w-full cursor-pointer">
                    <Target className="mr-2 h-4 w-4" />
                    <span>Ventas vs Meta</span>
                  </Link>
                </DropdownMenuItem>
                <DropdownMenuItem asChild>
                  <Link href={salesHref("/top-products")} className="flex items-center w-full cursor-pointer">
                    <Trophy className="mr-2 h-4 w-4" />
                    <span>Top Productos</span>
                  </Link>
                </DropdownMenuItem>
                <DropdownMenuItem asChild>
                  <Link href={salesHref("/top-customers")} className="flex items-center w-full cursor-pointer">
                    <Users className="mr-2 h-4 w-4" />
                    <span>Top Clientes</span>
                  </Link>
                </DropdownMenuItem>
                <DropdownMenuItem asChild>
                  <Link href={salesHref("/sales-by-shelf")} className="flex items-center w-full cursor-pointer">
                    <LayoutGrid className="mr-2 h-4 w-4" />
                    <span>Análisis por Góndola</span>
                  </Link>
                </DropdownMenuItem>
                <DropdownMenuItem asChild>
                  <Link href={salesHref("/sales-by-category")} className="flex items-center w-full cursor-pointer">
                    <FolderTree className="mr-2 h-4 w-4" />
                    <span>Análisis por Categorías</span>
                  </Link>
                </DropdownMenuItem>
                {canViewCampaigns(user?.role) && <DropdownMenuItem asChild>
                  <Link href="/campaigns" className="flex items-center w-full cursor-pointer">
                    <Tag className="mr-2 h-4 w-4" /><span>Campañas comerciales</span>
                  </Link>
                </DropdownMenuItem>}
              </DropdownMenuGroup>
            </DropdownMenuContent>
          </DropdownMenu>
          )}

          {isCoordinator && <Link href="/campaigns" className={`flex items-center gap-2 border-b-2 px-4 font-heading text-xs font-bold uppercase tracking-[0.1em] ${isActive("/campaigns") ? "border-primary text-primary" : "border-transparent text-muted-foreground"}`}>
            <Tag className="h-4 w-4" /><span>Campañas</span>
          </Link>}

          {/* Dropdown Indicadores de Operación — oculto para own_brand_user */}
          {user?.role !== "own_brand_user" && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="ghost"
                  className={`h-full rounded-none border-b-2 px-4 text-xs ${
                    isOpsActive ? "border-primary text-primary" : "border-transparent text-muted-foreground"
                  }`}
                >
                  <Gauge className="h-4 w-4" />
                  <span>Indicadores de Operación</span>
                  <ChevronDown className="h-4 w-4" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-60">
                <DropdownMenuLabel>Indicadores de Operación</DropdownMenuLabel>
                <DropdownMenuSeparator />
                <DropdownMenuGroup>
                  <DropdownMenuItem asChild>
                    <Link href={salesHref("/identified-transactions")} className="flex items-center w-full cursor-pointer">
                      <UserCheck className="mr-2 h-4 w-4" />
                      <span>Transacciones Identificadas</span>
                    </Link>
                  </DropdownMenuItem>
                  <DropdownMenuItem asChild>
                    <Link href={salesHref("/credit-notes")} className="flex items-center w-full cursor-pointer">
                      <ReceiptText className="mr-2 h-4 w-4" />
                      <span>Notas de Crédito</span>
                    </Link>
                  </DropdownMenuItem>
                </DropdownMenuGroup>
              </DropdownMenuContent>
            </DropdownMenu>
          )}

          {/* Tickets */}
          <Link
            href="/tickets"
            className={`relative flex items-center space-x-2 border-b-2 px-4 font-heading text-xs font-bold uppercase tracking-[0.1em] transition-colors hover:text-primary ${
              isActive("/tickets") ? "border-primary text-primary" : "border-transparent text-muted-foreground"
            }`}
          >
            <Ticket className="h-4 w-4" />
            <span>{ticketsLabel}</span>
            {!isCoordinator && openTicketCount !== undefined && openTicketCount > 0 && (
              <span className="absolute -top-1.5 -right-2.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-red-500 px-1 text-[10px] font-bold text-white">
                {openTicketCount > 99 ? "99+" : openTicketCount}
              </span>
            )}
          </Link>

          {/* Portales Adicionales — especialistas, Gerencia, admin y Marca Propia */}
          {!isCoordinator && (["system_specialist", "admin", "own_brand_user"].includes(user?.role as string) || hasCommercialScope(user?.role)) && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="ghost"
                  className={`h-full rounded-none border-b-2 px-4 text-xs ${
                    isActive("/supplier") || isActive("/monitoreo-proveedores") || isActive("/afiliacion") || isActive("/marca-propia")
                      ? "border-primary text-primary"
                      : "border-transparent text-muted-foreground"
                  }`}
                >
                  <Layers className="h-4 w-4" />
                  <span>Portales Adicionales</span>
                  <ChevronDown className="h-4 w-4" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-64">
                <DropdownMenuLabel>Portales Adicionales</DropdownMenuLabel>
                <DropdownMenuSeparator />
                <DropdownMenuGroup>
                  {/* Ventas por Proveedor — especialistas, Gerencia y admin */}
                  {(["system_specialist", "admin"].includes(user?.role as string) || hasCommercialScope(user?.role)) && (
                    <DropdownMenuItem asChild>
                      <Link href={salesHref("/supplier")} className="flex items-center w-full cursor-pointer">
                        <Truck className="mr-2 h-4 w-4" />
                        <span>Ventas por Proveedor</span>
                      </Link>
                    </DropdownMenuItem>
                  )}
                  {/* Administración de Proveedores — especialistas, Gerencia y admin */}
                  {(["system_specialist", "admin"].includes(user?.role as string) || hasCommercialScope(user?.role)) && (
                    <DropdownMenuItem asChild>
                      <Link href="/monitoreo-proveedores" className="flex items-center w-full cursor-pointer">
                        <Activity className="mr-2 h-4 w-4" />
                        <span>Administración de Proveedores</span>
                      </Link>
                    </DropdownMenuItem>
                  )}
                  <DropdownMenuSeparator />
                  {/* Portal Marca Propia — especialistas, Gerencia, admin y Marca Propia */}
                  {(["system_specialist", "admin", "own_brand_user"].includes(user?.role as string) || hasCommercialScope(user?.role)) && (
                    <DropdownMenuItem asChild>
                      <Link href={salesHref("/marca-propia")} className="flex items-center w-full cursor-pointer">
                        <Tag className="mr-2 h-4 w-4" />
                        <span>Portal Marca Propia</span>
                      </Link>
                    </DropdownMenuItem>
                  )}
                </DropdownMenuGroup>
              </DropdownMenuContent>
            </DropdownMenu>
          )}

          {/* User Menu */}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" className="ml-3 flex h-9 self-center items-center justify-center space-x-2 border-l border-border pl-5 text-xs">
                <User className="h-4 w-4" />
                <span className="text-sm font-medium">{user?.name}</span>
                <ChevronDown className="h-4 w-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-48">
              <DropdownMenuLabel>
                <div className="flex flex-col space-y-1">
                  <p className="text-sm font-medium">{user?.name}</p>
                  <p className="text-xs text-muted-foreground">
                    {user?.role === 'system_specialist' ? 'Especialista de Sistemas'
                      : user?.role === 'operations_specialist' ? 'Especialista de Operaciones'
                      : isCoordinator ? 'Coordinador de Caja'
                      : user?.role === 'cst_user' ? 'Usuario CST'
                      : user?.role === 'commercial_specialist' ? 'Especialista Comercial'
                      : user?.role === 'management_user' ? 'Gerencia'
                      : user?.role === 'store_user' ? 'Usuario Tienda'
                      : user?.role === 'supplier_user' ? 'Usuario Proveedor'
                      : user?.role === 'own_brand_user' ? 'Usuario Marca Propia'
                      : user?.role}
                  </p>
                </div>
              </DropdownMenuLabel>
              <DropdownMenuSeparator />
              {/* Gestión de Usuarios — system_specialist, operations_specialist y cst_user */}
              {!isCoordinator && (["system_specialist", "operations_specialist", "cst_user"].includes(user?.role as string)) && (
                <DropdownMenuItem asChild>
                  <Link href="/admin/users" className="flex items-center w-full cursor-pointer">
                    <Users className="mr-2 h-4 w-4" />
                    <span>Gestión de Usuarios</span>
                  </Link>
                </DropdownMenuItem>
              )}
              {/* Conexiones DB — solo system_specialist */}
              {!isCoordinator && user?.role === "system_specialist" && (
                <DropdownMenuItem asChild>
                  <Link href="/admin/db-connections" className="flex items-center w-full cursor-pointer">
                    <Database className="mr-2 h-4 w-4" />
                    <span>Conexiones de BD</span>
                  </Link>
                </DropdownMenuItem>
              )}
              <DropdownMenuSeparator />
              <DropdownMenuItem onClick={logout} className="cursor-pointer">
                <LogOut className="mr-2 h-4 w-4" />
                <span>Cerrar Sesión</span>
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>

        {/* ── MOBILE: hamburger button ── */}
        <button
          className="md:hidden flex items-center justify-center h-10 w-10 rounded-none border border-transparent text-muted-foreground transition-colors hover:border-border hover:bg-secondary hover:text-foreground"
          onClick={() => setMobileOpen((prev) => !prev)}
          aria-label={mobileOpen ? "Cerrar menú" : "Abrir menú"}
        >
          {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
        </button>
      </div>

      {/* ── MOBILE DROPDOWN PANEL ── */}
      {mobileOpen && (
        <div className="md:hidden border-t border-border bg-[var(--surface-cream)]">
          <div className="container flex flex-col space-y-1 py-4">

            {/* Inicio */}
            <Link
              href={homePath}
              onClick={closeMobile}
              className={`flex items-center space-x-3 px-3 py-2.5 rounded-md text-sm font-medium transition-colors ${
                isActive(homePath)
                  ? "bg-primary/10 text-primary"
                  : "text-foreground hover:bg-muted"
              }`}
            >
              <Home className="h-4 w-4 shrink-0" />
              <span>Inicio</span>
            </Link>

            {/* Ventas — sección expandible */}
            {!isCoordinator && (
            <div>
              <button
                onClick={() => setSalesExpanded((prev) => !prev)}
                className={`w-full flex items-center justify-between px-3 py-2.5 rounded-md text-sm font-medium transition-colors ${
                  isSalesActive
                    ? "bg-primary/10 text-primary"
                    : "text-foreground hover:bg-muted"
                }`}
              >
                <span className="flex items-center space-x-3">
                  <BarChart3 className="h-4 w-4 shrink-0" />
                  <span>Ventas</span>
                </span>
                <ChevronDown
                  className={`h-4 w-4 transition-transform duration-200 ${
                    salesExpanded ? "rotate-180" : ""
                  }`}
                />
              </button>

              {salesExpanded && (
                <div className="mt-1 ml-4 pl-3 border-l border-border flex flex-col space-y-1">
                  <Link
                    href={salesHref("/sales")}
                    onClick={closeMobile}
                    className={`flex items-center space-x-3 px-3 py-2 rounded-md text-sm transition-colors ${
                      isActive("/sales")
                        ? "text-primary font-medium"
                        : "text-muted-foreground hover:text-foreground hover:bg-muted"
                    }`}
                  >
                    <BarChart3 className="h-4 w-4 shrink-0" />
                    <span>Análisis General</span>
                  </Link>
                  <Link
                    href={salesHref("/hourly")}
                    onClick={closeMobile}
                    className={`flex items-center space-x-3 px-3 py-2 rounded-md text-sm transition-colors ${
                      isActive("/hourly")
                        ? "text-primary font-medium"
                        : "text-muted-foreground hover:text-foreground hover:bg-muted"
                    }`}
                  >
                    <Clock className="h-4 w-4 shrink-0" />
                    <span>Análisis por Horas</span>
                  </Link>
                  <Link
                    href={salesHref("/sales-vs-target")}
                    onClick={closeMobile}
                    className={`flex items-center space-x-3 px-3 py-2 rounded-md text-sm transition-colors ${
                      isActive("/sales-vs-target")
                        ? "text-primary font-medium"
                        : "text-muted-foreground hover:text-foreground hover:bg-muted"
                    }`}
                  >
                    <Target className="h-4 w-4 shrink-0" />
                    <span>Ventas vs Meta</span>
                  </Link>
                  <Link
                    href={salesHref("/top-products")}
                    onClick={closeMobile}
                    className={`flex items-center space-x-3 px-3 py-2 rounded-md text-sm transition-colors ${
                      isActive("/top-products")
                        ? "text-primary font-medium"
                        : "text-muted-foreground hover:text-foreground hover:bg-muted"
                    }`}
                  >
                    <Trophy className="h-4 w-4 shrink-0" />
                    <span>Top Productos</span>
                  </Link>
                  <Link
                    href={salesHref("/top-customers")}
                    onClick={closeMobile}
                    className={`flex items-center space-x-3 px-3 py-2 rounded-md text-sm transition-colors ${
                      isActive("/top-customers")
                        ? "text-primary font-medium"
                        : "text-muted-foreground hover:text-foreground hover:bg-muted"
                    }`}
                  >
                    <Users className="h-4 w-4 shrink-0" />
                    <span>Top Clientes</span>
                  </Link>
                  <Link
                    href={salesHref("/sales-by-shelf")}
                    onClick={closeMobile}
                    className={`flex items-center space-x-3 px-3 py-2 rounded-md text-sm transition-colors ${
                      isActive("/sales-by-shelf")
                        ? "text-primary font-medium"
                        : "text-muted-foreground hover:text-foreground hover:bg-muted"
                    }`}
                  >
                    <LayoutGrid className="h-4 w-4 shrink-0" />
                    <span>Análisis por Góndola</span>
                  </Link>
                  <Link
                    href={salesHref("/sales-by-category")}
                    onClick={closeMobile}
                    className={`flex items-center space-x-3 px-3 py-2 rounded-md text-sm transition-colors ${
                      isActive("/sales-by-category")
                        ? "text-primary font-medium"
                        : "text-muted-foreground hover:text-foreground hover:bg-muted"
                    }`}
                  >
                    <FolderTree className="h-4 w-4 shrink-0" />
                    <span>Análisis por Categorías</span>
                  </Link>
                  {canViewCampaigns(user?.role) && <Link href="/campaigns" onClick={closeMobile} className={`flex items-center gap-3 px-3 py-2 text-sm ${isActive("/campaigns") ? "text-primary font-medium" : "text-muted-foreground hover:text-foreground hover:bg-muted"}`}>
                    <Tag className="h-4 w-4 shrink-0" /><span>Campañas comerciales</span>
                  </Link>}
                </div>
              )}
            </div>
            )}

            {isCoordinator && <Link href="/campaigns" onClick={closeMobile} className={`flex items-center gap-3 px-3 py-2.5 text-sm ${isActive("/campaigns") ? "bg-primary/10 text-primary" : "text-foreground hover:bg-muted"}`}>
              <Tag className="h-4 w-4 shrink-0" /><span>Campañas comerciales</span>
            </Link>}

            {/* Indicadores de Operación — sección expandible móvil — oculto para own_brand_user */}
            {user?.role !== "own_brand_user" && (
              <div>
                <button
                  onClick={() => setOpsExpanded((prev) => !prev)}
                  className={`w-full flex items-center justify-between px-3 py-2.5 rounded-md text-sm font-medium transition-colors ${
                    isOpsActive
                      ? "bg-primary/10 text-primary"
                      : "text-foreground hover:bg-muted"
                  }`}
                >
                  <span className="flex items-center space-x-3">
                    <Gauge className="h-4 w-4 shrink-0" />
                    <span>Indicadores de Operación</span>
                  </span>
                  <ChevronDown
                    className={`h-4 w-4 transition-transform duration-200 ${
                      opsExpanded ? "rotate-180" : ""
                    }`}
                  />
                </button>
                {opsExpanded && (
                  <div className="mt-1 ml-4 pl-3 border-l border-border flex flex-col space-y-1">
                    <Link
                      href={salesHref("/identified-transactions")}
                      onClick={closeMobile}
                      className={`flex items-center space-x-3 px-3 py-2 rounded-md text-sm transition-colors ${
                        isActive("/identified-transactions")
                          ? "text-primary font-medium"
                          : "text-muted-foreground hover:text-foreground hover:bg-muted"
                      }`}
                    >
                      <UserCheck className="h-4 w-4 shrink-0" />
                      <span>Transacciones Identificadas</span>
                    </Link>
                    <Link
                      href={salesHref("/credit-notes")}
                      onClick={closeMobile}
                      className={`flex items-center space-x-3 px-3 py-2 rounded-md text-sm transition-colors ${
                        isActive("/credit-notes")
                          ? "text-primary font-medium"
                          : "text-muted-foreground hover:text-foreground hover:bg-muted"
                      }`}
                    >
                      <ReceiptText className="h-4 w-4 shrink-0" />
                      <span>Notas de Crédito</span>
                    </Link>
                  </div>
                )}
              </div>
            )}

            {/* Tickets */}
            <Link
              href="/tickets"
              onClick={closeMobile}
              className={`flex items-center justify-between px-3 py-2.5 rounded-md text-sm font-medium transition-colors ${
                isActive("/tickets")
                  ? "bg-primary/10 text-primary"
                  : "text-foreground hover:bg-muted"
              }`}
            >
              <span className="flex items-center space-x-3">
                <Ticket className="h-4 w-4 shrink-0" />
                <span>{ticketsLabel}</span>
              </span>
              {!isCoordinator && openTicketCount !== undefined && openTicketCount > 0 && (
                <span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-red-500 px-1.5 text-[10px] font-bold text-white">
                  {openTicketCount > 99 ? "99+" : openTicketCount}
                </span>
              )}
            </Link>

            {/* Usuarios — system_specialist y operations_specialist */}
            {!isCoordinator && (["system_specialist", "operations_specialist"].includes(user?.role as string)) && (
              <Link
                href="/admin/users"
                onClick={closeMobile}
                className={`flex items-center space-x-3 px-3 py-2.5 rounded-md text-sm font-medium transition-colors ${
                  isActive("/admin/users")
                    ? "bg-primary/10 text-primary"
                    : "text-foreground hover:bg-muted"
                }`}
              >
                <Users className="h-4 w-4 shrink-0" />
                <span>Usuarios</span>
              </Link>
            )}

            {/* Portales Adicionales — especialistas, Gerencia, admin y Marca Propia */}
            {!isCoordinator && (["system_specialist", "admin", "own_brand_user"].includes(user?.role as string) || hasCommercialScope(user?.role)) && (
              <>
                <div className="px-3 pt-2 pb-1">
                  <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider flex items-center gap-1">
                    <Layers className="h-3 w-3" />
                    Portales Adicionales
                  </p>
                </div>
                {/* Ventas por Proveedor */}
                {(["system_specialist", "admin"].includes(user?.role as string) || hasCommercialScope(user?.role)) && (
                  <Link
                    href={salesHref("/supplier")}
                    onClick={closeMobile}
                    className={`flex items-center space-x-3 px-3 py-2.5 rounded-md text-sm font-medium transition-colors ml-2 ${
                      isActive("/supplier")
                        ? "bg-primary/10 text-primary"
                        : "text-foreground hover:bg-muted"
                    }`}
                  >
                    <Truck className="h-4 w-4 shrink-0" />
                    <span>Ventas por Proveedor</span>
                  </Link>
                )}
                {/* Administración de Proveedores */}
                {(["system_specialist", "admin"].includes(user?.role as string) || hasCommercialScope(user?.role)) && (
                  <Link
                    href="/monitoreo-proveedores"
                    onClick={closeMobile}
                    className={`flex items-center space-x-3 px-3 py-2.5 rounded-md text-sm font-medium transition-colors ml-2 ${
                      isActive("/monitoreo-proveedores") || isActive("/afiliacion")
                        ? "bg-primary/10 text-primary"
                        : "text-foreground hover:bg-muted"
                    }`}
                  >
                    <Activity className="h-4 w-4 shrink-0" />
                    <span>Administración de Proveedores</span>
                  </Link>
                )}
                {/* Portal Marca Propia */}
                {(["system_specialist", "admin", "own_brand_user"].includes(user?.role as string) || hasCommercialScope(user?.role)) && (
                  <Link
                    href={salesHref("/marca-propia")}
                    onClick={closeMobile}
                    className={`flex items-center space-x-3 px-3 py-2.5 rounded-md text-sm font-medium transition-colors ml-2 ${
                      isActive("/marca-propia")
                        ? "bg-primary/10 text-primary"
                        : "text-foreground hover:bg-muted"
                    }`}
                  >
                    <Tag className="h-4 w-4 shrink-0" />
                    <span>Portal Marca Propia</span>
                  </Link>
                )}
              </>
            )}

            {/* Gestión de Usuarios (mobile) — system_specialist, operations_specialist y cst_user */}
            {!isCoordinator && (["system_specialist", "operations_specialist", "cst_user"].includes(user?.role as string)) && (
              <Link
                href="/admin/users"
                onClick={closeMobile}
                className={`flex items-center space-x-3 px-3 py-2.5 rounded-md text-sm font-medium transition-colors ${
                  isActive("/admin/users")
                    ? "bg-primary/10 text-primary"
                    : "text-foreground hover:bg-muted"
                }`}
              >
                <Users className="h-4 w-4 shrink-0" />
                <span>Gestión de Usuarios</span>
              </Link>
            )}

            {/* Conexiones DB (mobile) — solo system_specialist */}
            {!isCoordinator && user?.role === "system_specialist" && (
              <Link
                href="/admin/db-connections"
                onClick={closeMobile}
                className={`flex items-center space-x-3 px-3 py-2.5 rounded-md text-sm font-medium transition-colors ${
                  isActive("/admin/db-connections")
                    ? "bg-primary/10 text-primary"
                    : "text-foreground hover:bg-muted"
                }`}
              >
                <Database className="h-4 w-4 shrink-0" />
                <span>Conexiones de BD</span>
              </Link>
            )}

            {/* Separador */}
            <div className="border-t border-border pt-2 mt-1">
              {/* Info usuario */}
              <div className="flex items-center space-x-3 px-3 py-2 text-sm text-muted-foreground">
                <User className="h-4 w-4 shrink-0" />
                <div className="flex flex-col">
                  <span className="font-medium text-foreground">{user?.name}</span>
                  <span className="text-xs">
                    {user?.role === 'system_specialist' ? 'Especialista de Sistemas'
                      : user?.role === 'operations_specialist' ? 'Especialista de Operaciones'
                      : isCoordinator ? 'Coordinador de Caja'
                      : user?.role === 'cst_user' ? 'Usuario CST'
                      : user?.role === 'commercial_specialist' ? 'Especialista Comercial'
                      : user?.role === 'management_user' ? 'Gerencia'
                      : user?.role === 'store_user' ? 'Usuario Tienda'
                      : user?.role === 'supplier_user' ? 'Usuario Proveedor'
                      : user?.role === 'own_brand_user' ? 'Usuario Marca Propia'
                      : user?.role}
                  </span>
                </div>
              </div>

              {/* Cerrar Sesión */}
              <button
                onClick={() => { closeMobile(); logout(); }}
                className="w-full flex items-center space-x-3 px-3 py-2.5 rounded-md text-sm font-medium text-foreground hover:bg-muted transition-colors"
              >
                <LogOut className="h-4 w-4 shrink-0" />
                <span>Cerrar Sesión</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </nav>
  );
}
