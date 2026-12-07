import { boolean, decimal, index, int, mysqlEnum, mysqlTable, text, timestamp, uniqueIndex, varchar } from "drizzle-orm/mysql-core";

/**
 * Roles de usuario:
 * - system_specialist: Especialista de Sistemas. Sin restricciones. Puede crear cualquier tipo de usuario.
 * - operations_specialist: Especialista de Operaciones. Mismas potestades que system_specialist pero SOLO para gestionar usuarios de tienda (store_user).
 * - cst_user: Usuario CST. Sin restricciones de datos. Solo puede crear usuarios tipo store_user.
 * - commercial_specialist: Especialista Comercial. Igual que cst_user pero solo puede crear supplier_user.
 * - management_user: Gerencia. Mismo alcance y restricciones que Especialista Comercial.
 * - store_user: Usuario Tienda. Solo ve datos de su tienda asignada (assigned_store_code). No puede crear usuarios.
 * - supplier_user: Usuario Proveedor. Solo accede al módulo de proveedores. Requiere assigned_supplier_id.
 * - own_brand_user: Usuario Marca Propia. Accede al Portal Marca Propia. Mismos accesos que commercial_specialist.
 * - cashier_coordinator: Coordinador de Caja. Todas las tiendas en los dos indicadores autorizados y tickets propios. No gestiona usuarios; solo system_specialist puede crearlo/asignarlo.
 */
export const users = mysqlTable("users", {
  /**
   * Surrogate primary key. Auto-incremented numeric value managed by the database.
   * Use this for relations between tables.
   */
  id: int("id").autoincrement().primaryKey(),
  /** Manus OAuth identifier (openId) returned from the OAuth callback. Unique per user. */
  openId: varchar("openId", { length: 64 }).unique(),
  /** Username for local authentication (optional, kept for backward compatibility) */
  username: varchar("username", { length: 64 }),
  /** Hash de contraseña local (Argon2id; bcrypt se mantiene solo para verificación heredada) */
  password: varchar("password", { length: 255 }),
  name: text("name"),
  email: varchar("email", { length: 320 }).unique(),
  loginMethod: varchar("loginMethod", { length: 64 }),
  role: mysqlEnum("role", ["system_specialist", "operations_specialist", "cst_user", "commercial_specialist", "management_user", "store_user", "supplier_user", "own_brand_user", "cashier_coordinator"]).default("cst_user").notNull(),
  /**
   * SAP ID de la tienda asignada al usuario.
   * Obligatorio para store_user. Vacío para los demás roles.
   */
  assignedStoreCode: varchar("assigned_store_code", { length: 32 }),
  /**
   * ID del proveedor asignado (de la tabla public.suppliers en PostgreSQL).
   * Obligatorio para supplier_user. Vacío para los demás roles.
   */
  assignedSupplierId: varchar("assigned_supplier_id", { length: 64 }),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
  lastSignedIn: timestamp("lastSignedIn").defaultNow().notNull(),

  // ── Trial / Subscription fields (supplier_user only) ──────────────────────
  /**
   * Estado del acceso del proveedor:
   * - trial_active: dentro del período de prueba (activation_date .. trial_end_date)
   * - trial_expired: trial vencido sin aceptar términos
   * - subscribed_active: aceptó términos y fue activado para facturación
   * - access_requested: vencido, aceptó términos, pendiente de aprobación
   * - suspended: deshabilitado manualmente
   */
  supplierStatus: mysqlEnum("supplier_status", [
    "pending_activation",
    "trial_active",
    "trial_expired",
    "subscribed_active",
    "access_requested",
    "suspended",
  ]),
  /** Fecha en que se activó el acceso (inicio del trial) */
  activationDate: timestamp("activation_date"),
  /** Fecha de vencimiento del trial (activationDate + 7 días) */
  trialEndDate: timestamp("trial_end_date"),
  /** Fecha en que inició la suscripción facturada */
  subscriptionStartDate: timestamp("subscription_start_date"),
  /** ID de la versión de términos aceptada */
  termsVersionId: int("terms_version_id"),
  /** Timestamp de aceptación de términos */
  termsAcceptedAt: timestamp("terms_accepted_at"),
  /** IP desde la que se aceptaron los términos */
  termsAcceptedIp: varchar("terms_accepted_ip", { length: 64 }),
  /** ID del usuario que aprobó la solicitud de acceso */
  approvedById: int("approved_by_id"),
  /** Timestamp de aprobación */
  approvedAt: timestamp("approved_at"),
});

export type User = typeof users.$inferSelect;
export type InsertUser = typeof users.$inferInsert;
export type SupplierStatus = "pending_activation" | "trial_active" | "trial_expired" | "subscribed_active" | "access_requested" | "suspended";

/**
 * Campañas manuales de comunicación por cambio de dominio.
 * La clave de idempotencia evita reenviar accidentalmente el mismo aviso para una URL pública.
 */
export const domainChangeCampaigns = mysqlTable("domain_change_campaigns", {
  id: int("id").autoincrement().primaryKey(),
  idempotencyKey: varchar("idempotency_key", { length: 64 }).notNull().unique(),
  publicUrl: varchar("public_url", { length: 512 }).notNull(),
  senderEmail: varchar("sender_email", { length: 320 }).notNull(),
  subject: varchar("subject", { length: 255 }).notNull(),
  status: mysqlEnum("status", ["draft", "tested", "sending", "sent", "partial", "failed"]).default("draft").notNull(),
  recipientCount: int("recipient_count").default(0).notNull(),
  sentCount: int("sent_count").default(0).notNull(),
  failedCount: int("failed_count").default(0).notNull(),
  createdById: int("created_by_id").notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  testedById: int("tested_by_id"),
  testRecipientEmail: varchar("test_recipient_email", { length: 320 }),
  testedAt: timestamp("tested_at"),
  completedAt: timestamp("completed_at"),
});

export type DomainChangeCampaign = typeof domainChangeCampaigns.$inferSelect;

/**
 * Resultado de un destinatario dentro de una campaña. La clave por campaña y usuario
 * preserva una única tentativa por destinatario y evita duplicados al reintentar la acción.
 */
export const domainChangeEmailDeliveries = mysqlTable("domain_change_email_deliveries", {
  id: int("id").autoincrement().primaryKey(),
  deliveryKey: varchar("delivery_key", { length: 96 }).notNull().unique(),
  campaignId: int("campaign_id").notNull(),
  userId: int("user_id").notNull(),
  recipientEmail: varchar("recipient_email", { length: 320 }).notNull(),
  status: mysqlEnum("status", ["pending", "sending", "sent", "failed"]).default("pending").notNull(),
  errorCode: varchar("error_code", { length: 64 }),
  providerMessageId: varchar("provider_message_id", { length: 255 }),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().onUpdateNow().notNull(),
});

export type DomainChangeEmailDelivery = typeof domainChangeEmailDeliveries.$inferSelect;

/**
 * Configuración persistente del aviso diario de vencimiento de trial. El handler
 * programado solo se ejecuta cuando su task UID coincide con esta fila.
 */
export const supplierTrialAlertSchedules = mysqlTable("supplier_trial_alert_schedules", {
  id: int("id").autoincrement().primaryKey(),
  scheduleCronTaskUid: varchar("schedule_cron_task_uid", { length: 65 }).notNull().unique(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().onUpdateNow().notNull(),
});

export type SupplierTrialAlertSchedule = typeof supplierTrialAlertSchedules.$inferSelect;

/**
 * Entrega única del aviso de vencimiento por proveedor y fecha de vencimiento.
 * La clave única mantiene el handler idempotente ante reintentos de la plataforma.
 */
export const supplierTrialAlertDeliveries = mysqlTable("supplier_trial_alert_deliveries", {
  id: int("id").autoincrement().primaryKey(),
  deliveryKey: varchar("delivery_key", { length: 96 }).notNull().unique(),
  scheduleCronTaskUid: varchar("schedule_cron_task_uid", { length: 65 }).notNull(),
  userId: int("user_id").notNull(),
  recipientEmail: varchar("recipient_email", { length: 320 }).notNull(),
  trialEndDate: timestamp("trial_end_date").notNull(),
  status: mysqlEnum("status", ["sending", "sent", "failed"]).notNull(),
  errorCode: varchar("error_code", { length: 64 }),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  sentAt: timestamp("sent_at"),
  updatedAt: timestamp("updated_at").defaultNow().onUpdateNow().notNull(),
});

export type SupplierTrialAlertDelivery = typeof supplierTrialAlertDeliveries.$inferSelect;

/**
 * Store monthly sales targets for tracking performance vs goals.
 * Each row represents a target for a specific store in a specific month.
 */
export const storeMonthlyTargets = mysqlTable("store_monthly_targets", {
  id: int("id").autoincrement().primaryKey(),
  /** Month in YYYY-MM format (e.g., "2026-02") */
  month: varchar("month", { length: 7 }).notNull(),
  /** Store ID from external PostgreSQL database */
  storeId: varchar("store_id", { length: 64 }).notNull(),
  /** Monthly sales target amount */
  monthlyTargetAmount: int("monthly_target_amount").notNull(),
  /**
   * Porcentaje de la venta total que corresponde al canal eCommerce (VTEX).
   * Valor entre 0 y 100. Obligatorio cuando se usan filtros de canal.
   * Ejemplo: 4 significa que el 4% de la meta total es la meta de eCommerce.
   */
  ecommerceTargetPct: decimal("ecommerce_target_pct", { precision: 5, scale: 2 }).default("0").notNull(),
  /**
   * Porcentaje de la venta total que corresponde al canal Rappi.
   * Valor entre 0 y 100. Obligatorio cuando se usan filtros de canal.
   * Ejemplo: 3 significa que el 3% de la meta total es la meta de Rappi.
   */
  rappiTargetPct: decimal("rappi_target_pct", { precision: 5, scale: 2 }).default("0").notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});

export type StoreMonthlyTarget = typeof storeMonthlyTargets.$inferSelect;
export type InsertStoreMonthlyTarget = typeof storeMonthlyTargets.$inferInsert;

/**
 * Discrepancy tickets: analysts report when dashboard numbers don't match their sources.
 * Used to notify the technical team and track resolution.
 */
export const discrepancyTickets = mysqlTable("discrepancy_tickets", {
  id: int("id").autoincrement().primaryKey(),
  /** Dashboard module where the discrepancy was found */
  module: varchar("module", { length: 64 }).notNull(),
  /** Date range start (YYYY-MM-DD) */
  dateFrom: varchar("date_from", { length: 10 }).notNull(),
  /** Date range end (YYYY-MM-DD) */
  dateTo: varchar("date_to", { length: 10 }).notNull(),
  /** Store ID or 'all' for all stores */
  storeId: varchar("store_id", { length: 64 }).notNull().default("all"),
  /** Store name for display */
  storeName: varchar("store_name", { length: 128 }).notNull().default("Todas las tiendas"),
  /** Amount shown in the dashboard */
  dashboardAmount: int("dashboard_amount"),
  /** Amount the analyst has in their source */
  analystAmount: int("analyst_amount"),
  /** Difference (analyst - dashboard) */
  difference: int("difference"),
  /** Description of the discrepancy */
  description: text("description").notNull(),
  /** Data source the analyst is comparing against */
  dataSource: varchar("data_source", { length: 128 }),
  /** Priority: low, medium, high */
  priority: mysqlEnum("priority", ["low", "medium", "high"]).default("medium").notNull(),
  /** Status: open, in_review, resolved, closed */
  status: mysqlEnum("status", ["open", "in_review", "resolved", "closed"]).default("open").notNull(),
  /** Resolution notes from the technical team */
  resolutionNotes: text("resolution_notes"),
  /** User ID who reported the ticket */
  reportedById: int("reported_by_id").notNull(),
  /** User name who reported the ticket (denormalized for display) */
  reportedByName: varchar("reported_by_name", { length: 128 }).notNull(),
  /** User ID who resolved the ticket */
  resolvedById: int("resolved_by_id"),
  /** User name who resolved the ticket */
  resolvedByName: varchar("resolved_by_name", { length: 128 }),
  /**
   * Monto de la venta relacionada con la discrepancia.
   * La plataforma lo autocompleta con el monto del contexto activo, pero el usuario puede editarlo.
   */
  relatedSaleAmount: decimal("related_sale_amount", { precision: 14, scale: 2 }),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});

export type DiscrepancyTicket = typeof discrepancyTickets.$inferSelect;
export type InsertDiscrepancyTicket = typeof discrepancyTickets.$inferInsert;

/**
 * Account activation tokens for new users.
 * When a user is created, a token is generated and sent via email.
 * The user must visit /activate/:token, verify their temporary credentials,
 * and set a new password before they can log in.
 */
export const activationTokens = mysqlTable("activation_tokens", {
  id: int("id").autoincrement().primaryKey(),
  /** Unique token (UUID v4 or random hex) sent in the activation link */
  token: varchar("token", { length: 128 }).notNull().unique(),
  /** The user this token belongs to */
  userId: int("user_id").notNull(),
  /** Email for verification on the activation page */
  email: varchar("email", { length: 320 }).notNull(),
  /** Token expiration timestamp (48 hours from creation) */
  expiresAt: timestamp("expires_at").notNull(),
  /** Whether the token has been used */
  used: int("used").default(0).notNull(),
  /** Whether this link replaces the current password and lets the user set a new one directly */
  requiresPasswordReset: int("requires_password_reset").default(0).notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
});

export type ActivationToken = typeof activationTokens.$inferSelect;
export type InsertActivationToken = typeof activationTokens.$inferInsert;

/**
 * Versiones de los términos y condiciones del servicio.
 * Solo una versión puede estar activa a la vez (is_active = true).
 */
export const termsVersions = mysqlTable("terms_versions", {
  id: int("id").autoincrement().primaryKey(),
  /** Número de versión legible (e.g., "1.0", "1.1") */
  version: varchar("version", { length: 16 }).notNull(),
  /** Contenido completo de los términos (HTML o Markdown) */
  content: text("content").notNull(),
  /** Si esta versión está actualmente vigente */
  isActive: int("is_active").default(0).notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
});

export type TermsVersion = typeof termsVersions.$inferSelect;
export type InsertTermsVersion = typeof termsVersions.$inferInsert;

/**
 * Registro de aceptaciones de términos por usuario.
 * Cada vez que un usuario acepta una versión de términos se crea un registro.
 */
export const termsAcceptance = mysqlTable("terms_acceptance", {
  id: int("id").autoincrement().primaryKey(),
  userId: int("user_id").notNull(),
  termsVersionId: int("terms_version_id").notNull(),
  /** Timestamp de aceptación */
  acceptedAt: timestamp("accepted_at").defaultNow().notNull(),
  /** IP desde la que se aceptó */
  ip: varchar("ip", { length: 64 }),
});

export type TermsAcceptance = typeof termsAcceptance.$inferSelect;
export type InsertTermsAcceptance = typeof termsAcceptance.$inferInsert;

/**
 * Marcas configuradas globalmente como "Marca Propia".
 * Cualquier usuario own_brand_user ve todos los artículos cuyas marcas estén en esta tabla.
 * La configuración es global para toda la empresa; no hay asignación por usuario.
 * Seeds iniciales: f51ff5db-d8e0-47a3-8057-e85f0ae62fa4 y bc20be58-3ad4-47c3-bebf-cae8607d99ce.
 */
export const ownBrandBrands = mysqlTable("own_brand_brands", {
  id: int("id").autoincrement().primaryKey(),
  /** UUID de la marca en la tabla public.brands de PostgreSQL */
  brandId: varchar("brand_id", { length: 64 }).notNull().unique(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
});

export type OwnBrandBrand = typeof ownBrandBrands.$inferSelect;
export type InsertOwnBrandBrand = typeof ownBrandBrands.$inferInsert;

/**
 * Conexiones a bases de datos PostgreSQL externas.
 * Almacena los parámetros de conexión para las fuentes de datos de ventas y stock.
 * Solo accesible y editable por system_specialist.
 * Las contraseñas se almacenan cifradas en el servidor.
 */
export const dbConnections = mysqlTable("db_connections", {
  id: int("id").autoincrement().primaryKey(),
  /** Nombre descriptivo de la conexión (e.g., "Producción - Ventas") */
  name: varchar("name", { length: 128 }).notNull(),
  /** Descripción opcional del propósito de la conexión */
  description: text("description"),
  /** Host o IP del servidor PostgreSQL */
  host: varchar("host", { length: 255 }).notNull(),
  /** Puerto de conexión (default 5432) */
  port: int("port").notNull().default(5432),
  /** Nombre de la base de datos */
  database: varchar("database", { length: 128 }).notNull(),
  /** Usuario de la base de datos */
  username: varchar("username", { length: 128 }).notNull(),
  /** Contraseña cifrada (AES-256) */
  passwordEncrypted: text("password_encrypted").notNull(),
  /** Si la conexión usa SSL */
  sslEnabled: int("ssl_enabled").default(1).notNull(),
  /** Modo SSL: disable, require, verify-ca, verify-full */
  sslMode: varchar("ssl_mode", { length: 32 }).default("require"),
  /** Propósito de la conexión: sales (ventas), stock (inventario), both */
  purpose: mysqlEnum("purpose", ["sales", "stock", "both", "other"]).default("both").notNull(),
  /** Si esta conexión está activa */
  isActive: int("is_active").default(1).notNull(),
  /** Último resultado de prueba de conexión: ok, error, pending */
  lastTestStatus: varchar("last_test_status", { length: 16 }).default("pending"),
  /** Mensaje del último test de conexión */
  lastTestMessage: text("last_test_message"),
  /** Timestamp del último test */
  lastTestedAt: timestamp("last_tested_at"),
  /** ID del usuario que creó la conexión */
  createdById: int("created_by_id").notNull(),
  /** Nombre del usuario que creó la conexión */
  createdByName: varchar("created_by_name", { length: 128 }).notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});

export type DbConnection = typeof dbConnections.$inferSelect;
export type InsertDbConnection = typeof dbConnections.$inferInsert;

/**
 * Categorías internas de Marca Propia.
 * Son independientes de las categorías declaradas en PostgreSQL.
 * Seeds: 'Marca Propia', 'El Huerto', 'Merch F&F'.
 */
export const ownBrandCategories = mysqlTable("own_brand_categories", {
  id: int("id").autoincrement().primaryKey(),
  /** Nombre de la categoría interna (ej. 'Marca Propia', 'El Huerto', 'Merch F&F') */
  name: varchar("name", { length: 128 }).notNull().unique(),
  /** Descripción opcional de la categoría */
  description: text("description"),
  /** Color de acento para mostrar en la UI (hex, ej. '#008064') */
  color: varchar("color", { length: 16 }).default("#008064"),
  /** Si la categoría está activa */
  isActive: int("is_active").default(1).notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});

export type OwnBrandCategory = typeof ownBrandCategories.$inferSelect;
export type InsertOwnBrandCategory = typeof ownBrandCategories.$inferInsert;

/**
 * Relación entre productos de marca propia y sus categorías internas.
 * Un producto puede pertenecer a una sola categoría interna.
 * El campo articleId corresponde al UUID del artículo en PostgreSQL (articles.id).
 */
export const ownBrandProductCategories = mysqlTable("own_brand_product_categories", {
  id: int("id").autoincrement().primaryKey(),
  /** UUID del artículo en la tabla public.articles de PostgreSQL */
  articleId: varchar("article_id", { length: 64 }).notNull().unique(),
  /** ID de la categoría interna en own_brand_categories */
  categoryId: int("category_id").notNull(),
  /** Nombre del artículo (desnormalizado para consultas rápidas) */
  articleName: varchar("article_name", { length: 255 }),
  /** Código SAP del artículo (desnormalizado) */
  articleCode: varchar("article_code", { length: 64 }),
  /** ID del usuario que realizó la asignación */
  assignedById: int("assigned_by_id").notNull(),
  /** Nombre del usuario que realizó la asignación */
  assignedByName: varchar("assigned_by_name", { length: 128 }).notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});

export type OwnBrandProductCategory = typeof ownBrandProductCategories.$inferSelect;
export type InsertOwnBrandProductCategory = typeof ownBrandProductCategories.$inferInsert;

/**
 * Mapeo automático: brand_id de PostgreSQL → categoría interna de Marca Propia.
 * Permite que todos los productos de una marca queden asignados automáticamente
 * a una categoría interna sin necesidad de asignación manual por producto.
 * Una marca puede pertenecer a una sola categoría interna.
 */
export const ownBrandCategoryBrands = mysqlTable("own_brand_category_brands", {
  id: int("id").autoincrement().primaryKey(),
  /** UUID de la marca en la tabla public.brands de PostgreSQL */
  brandId: varchar("brand_id", { length: 64 }).notNull().unique(),
  /** ID de la categoría interna en own_brand_categories */
  categoryId: int("category_id").notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});

export type OwnBrandCategoryBrand = typeof ownBrandCategoryBrands.$inferSelect;
export type InsertOwnBrandCategoryBrand = typeof ownBrandCategoryBrands.$inferInsert;

/**
 * Layout de planta de cada tienda.
 * Almacena la imagen del plano de la tienda (subida a S3) y su referencia por SAP ID.
 * Cada tienda puede tener un único layout activo.
 */
export const storeLayouts = mysqlTable("store_layouts", {
  id: int("id").autoincrement().primaryKey(),
  /** SAP ID de la tienda (e.g., 'FF01') — clave de referencia con PostgreSQL */
  sapId: varchar("sap_id", { length: 16 }).notNull().unique(),
  /** Nombre descriptivo de la tienda */
  branchName: varchar("branch_name", { length: 128 }).notNull(),
  /** URL pública del archivo en S3 */
  imageUrl: text("image_url").notNull(),
  /** Clave del archivo en S3 (para eliminación) */
  imageKey: varchar("image_key", { length: 512 }).notNull(),
  /** Tipo MIME del archivo (image/png, image/svg+xml, image/jpeg) */
  mimeType: varchar("mime_type", { length: 64 }).notNull(),
  /** Usuario que subió el layout */
  uploadedBy: int("uploaded_by").notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});
export type StoreLayout = typeof storeLayouts.$inferSelect;
export type InsertStoreLayout = typeof storeLayouts.$inferInsert;

/**
 * Zonas de góndola dibujadas sobre el layout de cada tienda.
 * Almacena las coordenadas y dimensiones de cada zona en el canvas de Konva.js.
 * Cada zona se vincula a una góndola (shelf) de PostgreSQL por su UUID.
 */
export const shelfZones = mysqlTable("shelf_zones", {
  id: int("id").autoincrement().primaryKey(),
  /** SAP ID de la tienda a la que pertenece esta zona */
  sapId: varchar("sap_id", { length: 16 }).notNull(),
  /** UUID de la góndola en public.shelfs de PostgreSQL (puede ser null si es zona libre) */
  shelfId: varchar("shelf_id", { length: 64 }),
  /** Nombre de la góndola (redundante para mostrar sin consultar PostgreSQL) */
  shelfName: varchar("shelf_name", { length: 256 }),
  /** Coordenada X en el canvas (píxeles relativos al canvas base) */
  x: decimal("x", { precision: 10, scale: 2 }).notNull(),
  /** Coordenada Y en el canvas */
  y: decimal("y", { precision: 10, scale: 2 }).notNull(),
  /** Ancho de la zona */
  width: decimal("width", { precision: 10, scale: 2 }).notNull(),
  /** Alto de la zona */
  height: decimal("height", { precision: 10, scale: 2 }).notNull(),
  /** Rotación en grados (0 por defecto) */
  rotation: decimal("rotation", { precision: 6, scale: 2 }).default("0"),
  /** Color de relleno en hex (opcional, se sobreescribe por heatmap) */
  fillColor: varchar("fill_color", { length: 16 }),
  /** Usuario que creó la zona */
  createdBy: int("created_by").notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});
export type ShelfZone = typeof shelfZones.$inferSelect;
export type InsertShelfZone = typeof shelfZones.$inferInsert;

/** Metadatos comerciales locales; las fechas son días de negocio (America/Lima). */
export const commercialCampaigns = mysqlTable("commercial_campaigns", {
  id: int("id").autoincrement().primaryKey(),
  name: varchar("name", { length: 255 }).notNull(),
  type: mysqlEnum("type", ["product_offer", "active_sale"]).notNull(),
  startDate: varchar("start_date", { length: 10 }).notNull(),
  endDate: varchar("end_date", { length: 10 }).notNull(),
  description: text("description"),
  createdById: int("created_by_id").notNull(),
  createdByName: varchar("created_by_name", { length: 255 }).notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().onUpdateNow().notNull(),
  cancelledAt: timestamp("cancelled_at"),
  cancelledById: int("cancelled_by_id"),
  cancellationReason: text("cancellation_reason"),
  revision: int("revision").default(1).notNull(),
}, table => [
  index("commercial_campaigns_start_date_idx").on(table.startDate),
  index("commercial_campaigns_end_date_idx").on(table.endDate),
  index("commercial_campaigns_created_by_idx").on(table.createdById),
]);

/** UUID externo sin FK a PostgreSQL; no se escribe en esa base de datos. */
export const commercialCampaignProducts = mysqlTable("commercial_campaign_products", {
  id: int("id").autoincrement().primaryKey(),
  campaignId: int("campaign_id").notNull(),
  productId: varchar("product_id", { length: 36 }).notNull(),
}, table => [
  uniqueIndex("commercial_campaign_products_campaign_product_uq").on(table.campaignId, table.productId),
]);

export type CommercialCampaign = typeof commercialCampaigns.$inferSelect;
export type InsertCommercialCampaign = typeof commercialCampaigns.$inferInsert;
export type CommercialCampaignProduct = typeof commercialCampaignProducts.$inferSelect;
