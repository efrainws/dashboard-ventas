import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MySqlDialect } from "drizzle-orm/mysql-core";
import type { TrpcContext } from "./_core/context";
import { z } from "zod";

/** No test connects to PostgreSQL/MySQL or sends email/owner notifications. */
const effects = vi.hoisted(() => ({
  query: vi.fn(),
  poolQuery: vi.fn(),
  poolConnect: vi.fn(),
  getDb: vi.fn(),
  drizzle: vi.fn(),
  createTicket: vi.fn(),
  listTickets: vi.fn(),
  getTicket: vi.fn(),
  updateTicket: vi.fn(),
  countTickets: vi.fn(),
  adminEmails: vi.fn(),
  email: vi.fn(),
  notify: vi.fn(),
  storage: vi.fn(),
  cache: vi.fn(),
  password: vi.fn(),
}));

// Mock the driver too: importOriginal below only reads helper code, never real DBs.
vi.mock("drizzle-orm/mysql2", () => ({ drizzle: effects.drizzle }));
vi.mock("./postgres", () => ({
  queryWithRetry: effects.query,
  pool: {
    query: effects.poolQuery,
    connect: effects.poolConnect,
    end: vi.fn(),
    on: vi.fn(),
  },
  initPool: vi.fn(),
}));
vi.mock("./db", async importOriginal => {
  const actual = await importOriginal<typeof import("./db")>();
  return {
    ...actual,
    getDb: effects.getDb,
    createDiscrepancyTicket: effects.createTicket,
    getDiscrepancyTickets: effects.listTickets,
    getDiscrepancyTicketById: effects.getTicket,
    updateDiscrepancyTicketStatus: effects.updateTicket,
    countDiscrepancyTickets: effects.countTickets,
    getAdminEmails: effects.adminEmails,
  };
});
vi.mock("./email", () => ({
  sendTicketNotificationEmail: effects.email,
  sendDomainChangeEmail: effects.email,
  sendPasswordResetEmail: effects.email,
  sendActivationEmail: effects.email,
  sendWelcomeEmail: effects.email,
  sendTrialExpiryWarning: effects.email,
  sendTermsAcceptedEmail: effects.email,
  sendAccessRequestedEmail: effects.email,
  sendAccessApprovedEmail: effects.email,
}));
vi.mock("./_core/notification", () => ({ notifyOwner: effects.notify }));
vi.mock("./storage", () => ({
  storagePut: effects.storage,
  storageGet: effects.storage,
}));
vi.mock("./passwordHash", () => ({
  hashPassword: effects.password,
  verifyPassword: effects.password,
}));
vi.mock("./queryCache", () => ({
  cached: effects.cache,
  invalidateByPrefix: vi.fn(),
  invalidateKey: vi.fn(),
  TTL: { STATIC: 1, SEMI_STATIC: 1, DYNAMIC: 1, CONFIG: 1 },
}));

import { appRouter } from "./routers";
import { protectedProcedure, router, salesDataProcedure } from "./_core/trpc";
import {
  CASHIER_COORDINATOR_ROLE,
  canCashierCoordinatorCallProcedure,
  canCashierCoordinatorReportModule,
  canReassignShelfProducts,
  hasCommercialOrSystemScope,
} from "../shared/roleAccess";

const HEADER_ID = "d7d0e7cf-c06f-4a14-9e5a-ec99f8280ff1";
const OTHER_HEADER_ID = "d7d0e7cf-c06f-4a14-9e5a-ec99f8280ff2";
const PERIOD = { fecha_min: "2026-11-01", fecha_max: "2026-11-23" };
const OWNER_ID = 41;

// Session fixtures exist solely in memory: no user creation/login, no seed data.
function context(
  role: string = CASHIER_COORDINATOR_ROLE,
  assignedStoreCode: string | null = "FF01"
): TrpcContext {
  const user = {
    id: OWNER_ID,
    role,
    name: "Autora de sesión",
    username: "session-owner",
    assignedStoreCode,
    assignedSupplierId: null,
  } as NonNullable<TrpcContext["user"]>;
  return {
    user,
    req: { protocol: "https", headers: {} } as TrpcContext["req"],
    res: {} as TrpcContext["res"],
  };
}
const caller = (role?: string, store?: string | null) =>
  appRouter.createCaller(context(role, store));
const report = (module: string) => ({
  module,
  dateFrom: PERIOD.fecha_min,
  dateTo: PERIOD.fecha_max,
  storeId: "FF99",
  storeName: "Otra tienda",
  dashboardAmount: 100,
  analystAmount: 125,
  description: "Discrepancia de indicadores revisada por caja",
});
const normalize = (sql: string) => sql.replace(/\s+/g, " ").trim();

function expectNoDataOrSideEffects() {
  for (const mock of [
    effects.query,
    effects.poolQuery,
    effects.poolConnect,
    effects.getDb,
    effects.drizzle,
    effects.createTicket,
    effects.listTickets,
    effects.getTicket,
    effects.updateTicket,
    effects.countTickets,
    effects.adminEmails,
    effects.email,
    effects.notify,
    effects.storage,
    effects.cache,
    effects.password,
  ]) {
    expect(mock).not.toHaveBeenCalled();
  }
}

beforeEach(() => {
  vi.resetAllMocks();
  effects.query.mockResolvedValue({ rows: [] });
  effects.poolQuery.mockResolvedValue({ rows: [] });
  effects.cache.mockImplementation(
    (_key: string, _ttl: number, factory: () => unknown) => factory()
  );
  effects.createTicket.mockResolvedValue({ id: 701 });
  effects.listTickets.mockResolvedValue([]);
  effects.getTicket.mockResolvedValue(undefined);
  effects.adminEmails.mockResolvedValue([
    { name: "Administrador simulado", email: "admin@example.invalid" },
  ]);
  effects.email.mockResolvedValue(true);
  effects.notify.mockResolvedValue(true);
  const denyUnexpectedDatabase = () => {
    throw new Error("Unexpected database access in isolated permission test");
  };
  effects.getDb.mockImplementation(denyUnexpectedDatabase);
  effects.drizzle.mockImplementation(denyUnexpectedDatabase);
  effects.poolConnect.mockImplementation(denyUnexpectedDatabase);
});
afterEach(() => vi.unstubAllEnvs());

const allowedQueries = [
  "getIdentifiedTransactions",
  "getIdentifiedTransactionsByCashier",
  "getCreditNotes",
  "getCreditNotesByCashier",
  "getCreditNoteTransactionsByCashier",
  "getTransactionDetail",
] as const;

function readOperation(
  client: ReturnType<typeof caller>,
  operation: (typeof allowedQueries)[number],
  store = "FF99"
) {
  switch (operation) {
    case "getIdentifiedTransactions":
      return client.sales.getIdentifiedTransactions({
        ...PERIOD,
        branch_sap_id: store,
      });
    case "getIdentifiedTransactionsByCashier":
      return client.sales.getIdentifiedTransactionsByCashier({
        ...PERIOD,
        branch_sap_id: store,
      });
    case "getCreditNotes":
      return client.sales.getCreditNotes({ ...PERIOD, branch_sap_id: store });
    case "getCreditNotesByCashier":
      return client.sales.getCreditNotesByCashier({
        ...PERIOD,
        branch_sap_id: store,
      });
    case "getCreditNoteTransactionsByCashier":
      return client.sales.getCreditNoteTransactionsByCashier({
        ...PERIOD,
        branch_sap_id: store,
        cashier_id: null,
      });
    case "getTransactionDetail":
      return client.sales.getTransactionDetail({
        header_id: HEADER_ID,
        branch_sap_id: store,
      });
  }
}

describe("cashier_coordinator — six explicit read permissions at full RPC paths", () => {
  it("never inherits commercial, system, or shelf reassignment authority", () => {
    expect(CASHIER_COORDINATOR_ROLE).toBe("cashier_coordinator");
    expect(hasCommercialOrSystemScope(CASHIER_COORDINATOR_ROLE)).toBe(false);
    expect(canReassignShelfProducts(CASHIER_COORDINATOR_ROLE)).toBe(false);
  });

  it.each(allowedQueries)(
    "allows sales.%s for a store other than the session's store",
    async operation => {
      const result = await readOperation(caller(), operation);
      expect(result).toMatchObject({ success: true, data: [] });
      expect(effects.query).toHaveBeenCalledOnce();
      const [sql, params] = effects.query.mock.calls[0];
      expect(params).toContain("FF99");
      expect(params).not.toContain("FF01");
      const branchPredicate =
        operation === "getTransactionDetail"
          ? /b\.sap_id = \$2/
          : operation === "getCreditNoteTransactionsByCashier"
            ? /branch\.sap_id = \$3/
            : /b\.sap_id = \$3/;
      expect(normalize(sql)).toMatch(branchPredicate);
      expect(effects.getDb).not.toHaveBeenCalled();
      expect(effects.email).not.toHaveBeenCalled();
      expect(effects.notify).not.toHaveBeenCalled();
    }
  );

  it.each(["getIdentifiedTransactions", "getCreditNotes"] as const)(
    "allows all stores in sales.%s",
    async operation => {
      const result = await readOperation(
        caller(CASHIER_COORDINATOR_ROLE, null),
        operation,
        "all"
      );
      expect(result).toMatchObject({
        success: true,
        metadata: { branch_sap_id: "all" },
      });
      const [sql, params] = effects.query.mock.calls[0];
      expect(params).toEqual([PERIOD.fecha_min, PERIOD.fecha_max]);
      expect(sql).not.toMatch(/AND b2?\.sap_id = \$/);
    }
  );

  it("allows the unfiltered, omitted-store indicator query even if session has an assigned store", async () => {
    await caller().sales.getIdentifiedTransactions(PERIOD);
    expect(effects.query.mock.calls[0][1]).toEqual([
      PERIOD.fecha_min,
      PERIOD.fecha_max,
    ]);
  });

  it.each(allowedQueries)(
    "preserves store_user scope in sales.%s even when another store is supplied",
    async operation => {
      await readOperation(caller("store_user", "FF01"), operation, "FF99");
      const params = effects.query.mock.calls[0][1];
      expect(params).toContain("FF01");
      expect(params).not.toContain("FF99");
    }
  );

  it("preserves the correct aliases for BOTH credit-note and sales comparison scopes", async () => {
    await caller().sales.getCreditNotes({ ...PERIOD, branch_sap_id: "FF99" });
    const [sql, params] = effects.query.mock.calls[0];
    expect(normalize(sql)).toContain("AND b.sap_id = $3");
    expect(normalize(sql)).toContain("AND b2.sap_id = $3");
    expect(params).toEqual([PERIOD.fecha_min, PERIOD.fecha_max, "FF99"]);
  });

  it.each([
    { fecha_min: "2026-11-01' OR TRUE --", fecha_max: PERIOD.fecha_max },
    {
      fecha_min: PERIOD.fecha_min,
      fecha_max: "2026-11-23'; DROP TABLE sales_header; --",
    },
    { fecha_min: "2026-11-31", fecha_max: "2026-12-01" },
    { fecha_min: "2026-11-23", fecha_max: "2026-11-01" },
    { fecha_min: "2026-11-01T00:00:00Z", fecha_max: PERIOD.fecha_max },
  ])(
    "rejects invalid/injected identified dates before executing SQL: %j",
    async input => {
      await expect(
        caller().sales.getIdentifiedTransactions(input)
      ).rejects.toMatchObject({ code: "BAD_REQUEST" });
      expectNoDataOrSideEffects();
    }
  );

  it("binds a hostile store value using the correct b.sap_id $3 alias", async () => {
    const store = "FF99' OR TRUE --";
    await caller().sales.getIdentifiedTransactions({
      ...PERIOD,
      branch_sap_id: store,
    });
    const [sql, params] = effects.query.mock.calls[0];
    expect(normalize(sql)).toContain("AND b.sap_id = $3");
    expect(sql).not.toContain(store);
    expect(params).toEqual([PERIOD.fecha_min, PERIOD.fecha_max, store]);
  });
});

describe("cashier_coordinator — transaction detail cannot bypass the NC document scope", () => {
  it("derives NC restriction from session even when a client spoofs creditNotesOnly=false", async () => {
    const input = {
      header_id: HEADER_ID,
      branch_sap_id: "FF99",
      creditNotesOnly: false,
      credit_notes_only: false,
      role: "system_specialist",
    };
    await caller().sales.getTransactionDetail(input);
    const [sql, params] = effects.query.mock.calls[0];
    expect(normalize(sql)).toContain("AND EXISTS");
    expect(sql).toMatch(/nc_series\.serie\s*=\s*allowed_header\.order_serial/);
    expect(sql).toMatch(/nc_series\.is_nc\s*=\s*TRUE/);
    expect(sql).toMatch(/allowed_header\.id\s*=\s*sd\.header_id/);
    expect(normalize(sql)).toContain(
      "WHERE sd.header_id = $1::uuid AND b.sap_id = $2"
    );
    expect(params).toEqual([HEADER_ID, "FF99"]);
  });

  it("does not fetch or expose product lines for an arbitrary valid non-NC UUID", async () => {
    // The fake SQL boundary models NC vs ordinary document selection. The real
    // builder itself is tested separately; this does not claim to execute SQL.
    effects.query.mockImplementation(async (sql: string, params: unknown[]) => {
      if (!sql.includes("is_nc = TRUE") || !sql.includes("EXISTS")) {
        throw new Error("Missing NC authorization gate before data retrieval");
      }
      return {
        rows:
          params[0] === HEADER_ID
            ? [
                {
                  producto_nombre: "Producto NC",
                  sku: "NC-1",
                  cantidad: "2",
                  precio_unitario: "3",
                  monto_linea: "6",
                },
              ]
            : [],
      };
    });
    const client = caller();
    await expect(
      client.sales.getTransactionDetail({ header_id: OTHER_HEADER_ID })
    ).resolves.toEqual({ success: true, data: [] });
    await expect(
      client.sales.getTransactionDetail({ header_id: HEADER_ID })
    ).resolves.toEqual({
      success: true,
      data: [
        {
          producto_nombre: "Producto NC",
          sku: "NC-1",
          cantidad: 2,
          precio_unitario: 3,
          monto_linea: 6,
        },
      ],
    });
    expect(effects.query).toHaveBeenCalledTimes(2);
    expect(effects.query.mock.calls[0][1]).toEqual([OTHER_HEADER_ID]);
  });

  it.each(["not-a-uuid", "d7d0e7cf-c06f-4a14-9e5a-ec99f8280ff1' OR TRUE --"])(
    "rejects malformed/injected header %s before data",
    async header_id => {
      await expect(
        caller().sales.getTransactionDetail({ header_id })
      ).rejects.toMatchObject({ code: "BAD_REQUEST" });
      expectNoDataOrSideEffects();
    }
  );

  it.each([
    "system_specialist",
    "operations_specialist",
    "cst_user",
    "commercial_specialist",
    "management_user",
    "own_brand_user",
  ])("does not impose the NC-only restriction on legacy %s", async role => {
    await caller(role).sales.getTransactionDetail({
      header_id: HEADER_ID,
      branch_sap_id: "FF99",
    });
    const [sql, params] = effects.query.mock.calls[0];
    expect(sql).not.toContain("EXISTS");
    expect(sql).not.toContain("is_nc");
    expect(normalize(sql)).toContain("AND b.sap_id = $2");
    expect(params).toEqual([HEADER_ID, "FF99"]);
  });

  it("still forces store_user's session store and leaves NC restriction off", async () => {
    await caller("store_user", "FF01").sales.getTransactionDetail({
      header_id: HEADER_ID,
      branch_sap_id: "FF99",
    });
    const [sql, params] = effects.query.mock.calls[0];
    expect(params).toEqual([HEADER_ID, "FF01"]);
    expect(sql).not.toContain("is_nc");
    expect(normalize(sql)).toContain("AND b.sap_id = $2");
  });

  it("refuses a store user with no assigned store before data", async () => {
    await expect(
      caller("store_user", null).sales.getTransactionDetail({
        header_id: HEADER_ID,
      })
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    expectNoDataOrSideEffects();
  });
});

describe("cashier_coordinator — reports are limited to the two authorized modules and session owner", () => {
  it.each(["identified-transactions", "credit-notes"])(
    "creates a mocked report for %s in any store; ignores spoofed author/status",
    async module => {
      const input = {
        ...report(module),
        reportedById: 999,
        reportedByName: "Impostor",
        authorId: 999,
        status: "closed",
        role: "system_specialist",
      };
      await expect(caller().tickets.create(input)).resolves.toEqual({
        success: true,
        ticketId: 701,
      });
      expect(effects.createTicket).toHaveBeenCalledOnce();
      expect(effects.createTicket).toHaveBeenCalledWith(
        expect.objectContaining({
          module,
          storeId: "FF99",
          status: "open",
          difference: 25,
          reportedById: OWNER_ID,
          reportedByName: "Autora de sesión",
        })
      );
      expect(effects.notify).toHaveBeenCalledOnce();
      expect(effects.adminEmails).toHaveBeenCalledOnce();
      expect(effects.email).toHaveBeenCalledWith(
        expect.objectContaining({ reportedByName: "Autora de sesión", module })
      );
      expect(effects.getDb).not.toHaveBeenCalled();
      expect(effects.drizzle).not.toHaveBeenCalled();
    }
  );

  it("supports reports covering all stores", async () => {
    await caller().tickets.create({
      ...report("credit-notes"),
      storeId: "all",
      storeName: "Todas las tiendas",
    });
    expect(effects.createTicket).toHaveBeenCalledWith(
      expect.objectContaining({ storeId: "all", reportedById: OWNER_ID })
    );
  });

  it.each([
    "sales-by-category",
    "hourly-analysis",
    "sales-vs-target",
    "own-brand",
    "credit-notes-extra",
    "IDENTIFIED-TRANSACTIONS",
    "future-module",
  ])(
    "refuses another module %s before DB, notifications, and email",
    async module => {
      expect(canCashierCoordinatorReportModule(module)).toBe(false);
      await expect(
        caller().tickets.create(report(module))
      ).rejects.toMatchObject({ code: "FORBIDDEN" });
      expectNoDataOrSideEffects();
    }
  );

  it("uses username from session when name is absent, never the supplied author", async () => {
    const ctx = context();
    ctx.user!.name = null;
    await appRouter
      .createCaller(ctx)
      .tickets.create({
        ...report("credit-notes"),
        reportedByName: "Impostor",
      } as ReturnType<typeof report>);
    expect(effects.createTicket).toHaveBeenCalledWith(
      expect.objectContaining({
        reportedById: OWNER_ID,
        reportedByName: "session-owner",
      })
    );
  });

  it("passes session owner to the ticket helper together with filters and pagination, ignoring a spoofed owner", async () => {
    const own = { id: 3, reportedById: OWNER_ID, module: "credit-notes" };
    effects.listTickets.mockResolvedValue([own, { id: 4, reportedById: 99 }]);
    const input = {
      limit: 1,
      offset: 7,
      module: "credit-notes",
      status: "open" as const,
      reportedById: 99,
    };
    await expect(caller().tickets.list(input)).resolves.toEqual([own]);
    expect(effects.listTickets).toHaveBeenCalledWith({
      reportedById: OWNER_ID,
      module: "credit-notes",
      status: "open",
      limit: 1,
      offset: 7,
    });
  });

  it("real helper builds WHERE owner before ORDER/LIMIT/OFFSET, so foreign tickets cannot consume the page", async () => {
    // Exercise the actual helper through the real router; only the MySQL driver
    // and fluent query execution are simulated, so the WHERE construction is real.
    const actualDb = await vi.importActual<typeof import("./db")>("./db");
    const dialect = new MySqlDialect();
    const stages: string[] = [];
    let owner: unknown;
    let limit = 0;
    const records = [
      { id: 10, reportedById: 99, status: "open", module: "credit-notes" },
      { id: 9, reportedById: OWNER_ID, status: "open", module: "credit-notes" },
      { id: 8, reportedById: 99, status: "open", module: "credit-notes" },
      { id: 7, reportedById: OWNER_ID, status: "open", module: "credit-notes" },
    ];
    const chain = {
      from: vi.fn(() => {
        stages.push("from");
        return chain;
      }),
      where: vi.fn((condition: Parameters<MySqlDialect["sqlToQuery"]>[0]) => {
        stages.push("where");
        const built = dialect.sqlToQuery(condition);
        expect(built.sql).toContain(
          "`discrepancy_tickets`.`reported_by_id` = ?"
        );
        expect(built.params).toEqual(["open", "credit-notes", OWNER_ID]);
        owner = built.params.at(-1);
        return chain;
      }),
      orderBy: vi.fn(() => {
        stages.push("orderBy");
        return chain;
      }),
      limit: vi.fn((value: number) => {
        stages.push("limit");
        limit = value;
        return chain;
      }),
      offset: vi.fn(async (value: number) => {
        stages.push("offset");
        return records
          .filter(row => row.reportedById === owner)
          .slice(value, value + limit);
      }),
    };
    effects.drizzle.mockReturnValue({
      select: vi.fn(() => {
        stages.push("select");
        return chain;
      }),
    });
    vi.stubEnv("DATABASE_URL", "mysql://isolated.invalid/no-real-connection");
    effects.listTickets.mockImplementation(actualDb.getDiscrepancyTickets);
    await expect(
      caller().tickets.list({
        status: "open",
        module: "credit-notes",
        limit: 1,
        offset: 1,
      })
    ).resolves.toEqual([records[3]]);
    expect(stages).toEqual([
      "select",
      "from",
      "where",
      "orderBy",
      "limit",
      "offset",
    ]);
    expect(chain.limit).toHaveBeenCalledWith(1);
    expect(chain.offset).toHaveBeenCalledWith(1);
    expect(effects.email).not.toHaveBeenCalled();
    expect(effects.notify).not.toHaveBeenCalled();
  });

  it("reads its own ticket even if its legacy module is outside the creation allowlist", async () => {
    const ticket = {
      id: 701,
      reportedById: OWNER_ID,
      module: "sales-by-category",
    };
    effects.getTicket.mockResolvedValue(ticket);
    await expect(caller().tickets.getById({ id: 701 })).resolves.toEqual(
      ticket
    );
    expect(effects.getTicket).toHaveBeenCalledWith(701);
  });

  it("returns FORBIDDEN for another author's ticket", async () => {
    effects.getTicket.mockResolvedValue({ id: 701, reportedById: 99 });
    await expect(caller().tickets.getById({ id: 701 })).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    expect(effects.getTicket).toHaveBeenCalledOnce();
    expect(effects.updateTicket).not.toHaveBeenCalled();
  });

  it("returns NOT_FOUND for an absent ticket", async () => {
    await expect(caller().tickets.getById({ id: 701 })).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
  });

  it("keeps system_specialist's unrestricted ticket listing", async () => {
    const foreign = { id: 1, reportedById: 99 };
    effects.listTickets.mockResolvedValue([foreign]);
    await expect(caller("system_specialist").tickets.list({})).resolves.toEqual(
      [foreign]
    );
    expect(effects.listTickets).toHaveBeenCalledWith(
      expect.objectContaining({ reportedById: undefined })
    );
  });

  it.each(["commercial_specialist", "management_user", "system_specialist"])(
    "keeps legacy %s report creation outside the cashier modules",
    async role => {
      await expect(
        caller(role).tickets.create(report("sales-vs-target"))
      ).resolves.toMatchObject({ success: true });
    }
  );
});

const deniedCalls = [
  [
    "tickets.updateStatus",
    (c: ReturnType<typeof caller>) =>
      c.tickets.updateStatus({ id: 701, status: "resolved" }),
  ],
  [
    "tickets.countOpen",
    (c: ReturnType<typeof caller>) => c.tickets.countOpen(),
  ],
  [
    "sales.getAggregatedSales",
    (c: ReturnType<typeof caller>) => c.sales.getAggregatedSales(PERIOD),
  ],
  [
    "sales.getHourlySales",
    (c: ReturnType<typeof caller>) => c.sales.getHourlySales(PERIOD),
  ],
  [
    "sales.getCustomerByDni",
    (c: ReturnType<typeof caller>) =>
      c.sales.getCustomerByDni({ ...PERIOD, dni: "12345678" }),
  ],
  [
    "sales.getSalesByShelf",
    (c: ReturnType<typeof caller>) => c.sales.getSalesByShelf(PERIOD),
  ],
  [
    "sales.getShelfCatalog",
    (c: ReturnType<typeof caller>) => c.sales.getShelfCatalog(),
  ],
  [
    "targets.getAllStores",
    (c: ReturnType<typeof caller>) => c.targets.getAllStores(),
  ],
  [
    "targets.getSalesVsTarget",
    (c: ReturnType<typeof caller>) => c.targets.getSalesVsTarget({ ...PERIOD }),
  ],
  ["users.listUsers", (c: ReturnType<typeof caller>) => c.users.listUsers()],
  [
    "shelfLayout.listLayouts",
    (c: ReturnType<typeof caller>) => c.shelfLayout.listLayouts(),
  ],
  [
    "shelfLayout.listShelfs",
    (c: ReturnType<typeof caller>) => c.shelfLayout.listShelfs(),
  ],
  [
    "supplierPortal.listAllSuppliers",
    (c: ReturnType<typeof caller>) => c.supplierPortal.listAllSuppliers(),
  ],
  [
    "supplierPortal.getMySupplier",
    (c: ReturnType<typeof caller>) => c.supplierPortal.getMySupplier({}),
  ],
  [
    "ownBrand.listBrands",
    (c: ReturnType<typeof caller>) => c.ownBrand.listBrands(),
  ],
  [
    "ownBrand.listAllBrands",
    (c: ReturnType<typeof caller>) => c.ownBrand.listAllBrands(),
  ],
  [
    "ownBrandCategories.listCategories",
    (c: ReturnType<typeof caller>) => c.ownBrandCategories.listCategories(),
  ],
  [
    "ownBrandCategories.listCategoryBrands",
    (c: ReturnType<typeof caller>) => c.ownBrandCategories.listCategoryBrands(),
  ],
  [
    "categoryAnalysis.getCategoryTree",
    (c: ReturnType<typeof caller>) => c.categoryAnalysis.getCategoryTree(),
  ],
  [
    "shelfComparison.products",
    (c: ReturnType<typeof caller>) =>
      c.shelfComparison.products({
        branch_sap_id: "FF99",
        shelf_id: null,
        ...PERIOD,
        include_igv: true,
        product_ids: [],
      }),
  ],
  [
    "dbConnections.list",
    (c: ReturnType<typeof caller>) => c.dbConnections.list(),
  ],
] as const;

// Enumerate real registered procedures, not a parallel copy of their policies.
// Invalid empty input deliberately demonstrates that denial precedes each parser.
const restrictedNamespaces = new Set([
  "sales",
  "targets",
  "users",
  "shelfLayout",
  "supplierPortal",
  "supplierTrial",
  "ownBrand",
  "ownBrandCategories",
  "categoryAnalysis",
  "shelfComparison",
  "dbConnections",
]);
const allowedSalesPaths = new Set(allowedQueries.map(name => `sales.${name}`));
const allDeniedRealPaths = Object.keys(appRouter._def.procedures)
  .filter(
    path =>
      restrictedNamespaces.has(path.split(".")[0]) &&
      !allowedSalesPaths.has(path)
  )
  .sort();

describe("cashier_coordinator — deny by default before input processing or data access", () => {
  it.each(deniedCalls)(
    "blocks %s before all data/side effects",
    async (_path, invoke) => {
      await expect(invoke(caller())).rejects.toMatchObject({
        code: "FORBIDDEN",
      });
      expectNoDataOrSideEffects();
    }
  );

  it.each(allDeniedRealPaths)(
    "deny-default regression for every registered restricted API: %s",
    async path => {
      const procedure = path
        .split(".")
        .reduce<unknown>(
          (node, key) => (node as Record<string, unknown>)[key],
          caller()
        );
      await expect(
        (procedure as (input: unknown) => Promise<unknown>)({})
      ).rejects.toMatchObject({ code: "FORBIDDEN" });
      expectNoDataOrSideEffects();
    }
  );

  it("denies malformed prohibited inputs as FORBIDDEN (not BAD_REQUEST), before parsers", async () => {
    await expect(
      caller().sales.getAggregatedSales(null as unknown as typeof PERIOD)
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(
      caller().tickets.updateStatus(
        null as unknown as { id: number; status: "resolved" }
      )
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    expectNoDataOrSideEffects();
  });

  it("does not let simultaneous allowed and denied calls spill permissions", async () => {
    const client = caller();
    const results = await Promise.allSettled([
      client.sales.getIdentifiedTransactions({
        ...PERIOD,
        branch_sap_id: "FF99",
      }),
      client.sales.getAggregatedSales(PERIOD),
      client.tickets.create(report("credit-notes")),
      client.shelfLayout.listLayouts(),
      client.tickets.countOpen(),
      client.sales.getCreditNotes({ ...PERIOD, branch_sap_id: "FF02" }),
    ]);
    expect(results.map(result => result.status)).toEqual([
      "fulfilled",
      "rejected",
      "fulfilled",
      "rejected",
      "rejected",
      "fulfilled",
    ]);
    for (const index of [1, 3, 4])
      expect(results[index]).toMatchObject({ reason: { code: "FORBIDDEN" } });
    expect(effects.query).toHaveBeenCalledTimes(2);
    expect(effects.createTicket).toHaveBeenCalledOnce();
    expect(effects.email).toHaveBeenCalledOnce();
    expect(effects.notify).toHaveBeenCalledOnce();
    expect(effects.getDb).not.toHaveBeenCalled();
    expect(effects.poolQuery).not.toHaveBeenCalled();
    expect(effects.countTickets).not.toHaveBeenCalled();
    await expect(client.sales.getHourlySales(PERIOD)).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    expect(effects.query).toHaveBeenCalledTimes(2);
  });

  it.each([
    "system_specialist",
    "operations_specialist",
    "cst_user",
    "commercial_specialist",
    "management_user",
    "store_user",
    "own_brand_user",
  ])("preserves legacy %s access to general sales", async role => {
    await expect(
      caller(role).sales.getAggregatedSales({ ...PERIOD, branch_id: "FF99" })
    ).resolves.toMatchObject({ success: true });
    expect(effects.query).toHaveBeenCalledOnce();
    expect(effects.query.mock.calls[0][1]).toEqual([
      PERIOD.fecha_min,
      PERIOD.fecha_max,
      role === "store_user" ? "FF01" : "FF99",
    ]);
  });

  it("requires an authenticated session even for an allowlisted operation", async () => {
    await expect(
      appRouter
        .createCaller({ ...context(), user: null })
        .sales.getIdentifiedTransactions(PERIOD)
    ).rejects.toMatchObject({ code: "UNAUTHORIZED" });
    expectNoDataOrSideEffects();
  });

  it("checks full namespace and RPC type for future procedures, not just matching leaf names", async () => {
    const resolve = vi.fn(() => "unexpected data");
    const parse = vi.fn();
    const schema = z.unknown().transform(value => {
      parse();
      return value;
    });
    const synthetic = router({
      sales: router({
        getCreditNotes: salesDataProcedure.input(schema).mutation(resolve), // allowed leaf, wrong RPC type
        futureAnalytics: salesDataProcedure.input(schema).query(resolve),
        futureMutation: protectedProcedure.input(schema).mutation(resolve),
        getCreditNotesExtra: protectedProcedure.input(schema).query(resolve),
      }),
      futureNamespace: router({
        getCreditNotes: protectedProcedure.input(schema).query(resolve),
        create: protectedProcedure.input(schema).mutation(resolve),
      }),
      tickets: router({
        create: protectedProcedure.input(schema).query(resolve), // allowed path, wrong type
        list: protectedProcedure.input(schema).mutation(resolve),
        futureQuery: protectedProcedure.input(schema).query(resolve),
      }),
    }).createCaller(context());
    const results = await Promise.allSettled([
      synthetic.sales.getCreditNotes({}),
      synthetic.sales.futureAnalytics({}),
      synthetic.sales.futureMutation({}),
      synthetic.sales.getCreditNotesExtra({}),
      synthetic.futureNamespace.getCreditNotes({}),
      synthetic.futureNamespace.create({}),
      synthetic.tickets.create({}),
      synthetic.tickets.list({}),
      synthetic.tickets.futureQuery({}),
    ]);
    for (const result of results)
      expect(result).toMatchObject({
        status: "rejected",
        reason: { code: "FORBIDDEN" },
      });
    expect(resolve).not.toHaveBeenCalled();
    expect(parse).not.toHaveBeenCalled();
    expectNoDataOrSideEffects();
  });

  it.each([
    ["sales.getCreditNotes", "mutation"],
    ["tickets.create", "query"],
    ["tickets.list", "mutation"],
    ["sales.future", "query"],
    ["future.sales.getCreditNotes", "query"],
    ["sales.getCreditNotesExtra", "query"],
    ["sales.getCreditNotes", "subscription"],
    ["tickets.create", "subscription"],
  ])("rejects policy path=%s type=%s", (path, type) => {
    expect(canCashierCoordinatorCallProcedure(path, type)).toBe(false);
  });
});
