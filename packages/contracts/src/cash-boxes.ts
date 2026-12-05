import { initContract } from "@ts-rest/core";
import { z } from "zod";

import { paginationQuery } from "./payments";

const c = initContract();

// Contrato de CAJAS y CUENTAS BANCARIAS. Clasificación de cajas (efectivo / bancaria /
// tránsito), CRUD de cuentas bancarias (solo ADMIN), libro de movimientos con filtros y
// dashboard financiero. Dinero en unidades menores; el secreto `apiKey` NUNCA se devuelve.

export const cashBoxType = z.enum(["CASH", "BANK", "TRANSIT"]);
export type CashBoxType = z.infer<typeof cashBoxType>;

export const cashTxDirection = z.enum(["IN", "OUT"]);
export const cashTxKind = z.enum([
  "PAYMENT_IN",
  "DISBURSEMENT",
  "WITHDRAWAL",
  "EXPENSE",
  "TRANSFER",
  "ADJUSTMENT",
  "UNIDENTIFIED",
  "DEBT_CLOSURE",
  "COMMISSION",
  "DISBURSEMENT_REVERSAL",
]);

// --- Cuentas bancarias ------------------------------------------------------

// Proveedor/integración de la cuenta: decide el adaptador y las capacidades (qué credenciales
// pide, si tiene reporte de liquidación, saldo en tiempo real, etc.).
export const bankProviderType = z.enum(["MANUAL", "INTER", "MERCADOPAGO", "PICPAY"]);
export type BankProviderType = z.infer<typeof bankProviderType>;

// Configuración NO secreta del reporte de liquidación del proveedor (ej. Mercado Pago).
export const bankReportConfig = z
  .object({
    prefix: z.string().trim().min(1).max(60).optional(),
    reportTranslation: z.enum(["en", "es", "pt"]).optional(),
    timezone: z.string().trim().min(1).max(60).optional(),
    windowDays: z.number().int().positive().max(90).optional(),
  })
  .strict();
export type BankReportConfig = z.infer<typeof bankReportConfig>;

// Vista de una cuenta. `apiKey` es secreto: se expone solo `hasApiKey` (booleano).
export const bankAccount = z.object({
  id: z.string().uuid(),
  label: z.string(),
  bankName: z.string(),
  accountNumber: z.string().nullable(),
  countryCode: z.string(),
  bankCode: z.string(),
  providerType: bankProviderType,
  pixKey: z.string().nullable(),
  // Identidad del recebedor para el match antifraude (CPF/CNPJ y titular configurados).
  receiverTaxId: z.string().nullable(),
  receiverName: z.string().nullable(),
  // Presencia de secretos (write-only): nunca se devuelve el valor, solo si está configurado.
  hasApiKey: z.boolean(),
  hasPublicKey: z.boolean(),
  hasAccessToken: z.boolean(),
  hasWebhookSecret: z.boolean(),
  // PicPay: client_id + client_secret (OAuth2) — mismos semánticos write-only.
  hasClientId: z.boolean(),
  hasClientSecret: z.boolean(),
  reportConfig: bankReportConfig.nullable(),
  unverifiedPolicy: z.enum(["HOLD", "ALLOCATE"]),
  // Toggles de validación por cuenta: participar en la validación de pagos entrantes y
  // permitir la validación de saldo contra el banco.
  verifyPaymentsEnabled: z.boolean(),
  balanceCheckEnabled: z.boolean(),
  active: z.boolean(),
  createdAt: z.string(),
});
export type BankAccount = z.infer<typeof bankAccount>;

export const listBankAccountsOutput = z.object({ items: z.array(bankAccount) });

export const bankAccountInput = z.object({
  label: z.string().trim().min(1).max(80),
  bankName: z.string().trim().min(1).max(80),
  accountNumber: z.string().trim().min(1).max(60).optional(),
  countryCode: z.string().trim().length(2).toUpperCase(),
  bankCode: z.string().trim().min(1).max(40).toUpperCase(),
  providerType: bankProviderType.optional(),
  pixKey: z.string().trim().min(1).max(140).optional(),
  receiverTaxId: z.string().trim().min(1).max(40).optional(),
  receiverName: z.string().trim().min(1).max(140).optional(),
  apiKey: z.string().trim().min(1).max(400).optional(),
  // Secretos del proveedor (ej. Mercado Pago, PicPay); se guardan cifrados, nunca se devuelven.
  publicKey: z.string().trim().min(1).max(400).optional(),
  accessToken: z.string().trim().min(1).max(400).optional(),
  webhookSecret: z.string().trim().min(1).max(400).optional(),
  clientId: z.string().trim().min(1).max(400).optional(),
  clientSecret: z.string().trim().min(1).max(400).optional(),
  reportConfig: bankReportConfig.optional(),
  unverifiedPolicy: z.enum(["HOLD", "ALLOCATE"]).optional(),
  verifyPaymentsEnabled: z.boolean().optional(),
  balanceCheckEnabled: z.boolean().optional(),
});
export type BankAccountInput = z.infer<typeof bankAccountInput>;

// En edición todo es opcional (PATCH parcial). `apiKey: null` borra la credencial.
export const bankAccountPatch = z.object({
  label: z.string().trim().min(1).max(80).optional(),
  bankName: z.string().trim().min(1).max(80).optional(),
  accountNumber: z.string().trim().min(1).max(60).nullable().optional(),
  providerType: bankProviderType.optional(),
  pixKey: z.string().trim().min(1).max(140).nullable().optional(),
  receiverTaxId: z.string().trim().min(1).max(40).nullable().optional(),
  receiverName: z.string().trim().min(1).max(140).nullable().optional(),
  apiKey: z.string().trim().min(1).max(400).nullable().optional(),
  // Secretos del proveedor: string setea, null borra, ausente no toca.
  publicKey: z.string().trim().min(1).max(400).nullable().optional(),
  accessToken: z.string().trim().min(1).max(400).nullable().optional(),
  webhookSecret: z.string().trim().min(1).max(400).nullable().optional(),
  clientId: z.string().trim().min(1).max(400).nullable().optional(),
  clientSecret: z.string().trim().min(1).max(400).nullable().optional(),
  reportConfig: bankReportConfig.nullable().optional(),
  unverifiedPolicy: z.enum(["HOLD", "ALLOCATE"]).optional(),
  verifyPaymentsEnabled: z.boolean().optional(),
  balanceCheckEnabled: z.boolean().optional(),
  active: z.boolean().optional(),
});

// Resultado de "Probar credenciales": sin secretos, solo si el proveedor las acepta.
export const verifyCredentialsOutput = z.object({
  ok: z.boolean(),
  detail: z.string().optional(),
});

// --- Cajas ------------------------------------------------------------------

export const cashBox = z.object({
  id: z.string().uuid(),
  type: cashBoxType,
  name: z.string(),
  currency: z.string(),
  bankAccountId: z.string().uuid().nullable(),
  /** Cobrador dueño de la caja de ruta; null = caja de oficina/menor o no asignada. */
  assignedTo: z.string().uuid().nullable(),
  /** Zona dueña de la caja; null = caja del tenant (la usa cualquier zona). */
  zoneId: z.string().uuid().nullable(),
  active: z.boolean(),
  createdAt: z.string(),
});
export type CashBox = z.infer<typeof cashBox>;

export const listCashBoxesOutput = z.object({ items: z.array(cashBox) });

// Crear caja: BANK exige bankAccountId; CASH/TRANSIT lo prohíben (espejo del CHECK en BD).
// assignedTo (cobrador de ruta) solo es válido para cajas CASH.
export const createCashBoxInput = z
  .object({
    type: cashBoxType,
    name: z.string().trim().min(1).max(80),
    bankAccountId: z.string().uuid().optional(),
    assignedTo: z.string().uuid().optional(),
    // Zona dueña; ausente = caja del tenant. La usan la zona y sus zonas hijas.
    zoneId: z.string().uuid().optional(),
  })
  .superRefine((v, ctx) => {
    if (v.type === "BANK" && !v.bankAccountId) {
      ctx.addIssue({ code: "custom", path: ["bankAccountId"], message: "Una caja bancaria exige una cuenta vinculada" });
    }
    if (v.type !== "BANK" && v.bankAccountId) {
      ctx.addIssue({ code: "custom", path: ["bankAccountId"], message: "Solo las cajas bancarias se vinculan a una cuenta" });
    }
    if (v.type !== "CASH" && v.assignedTo) {
      ctx.addIssue({ code: "custom", path: ["assignedTo"], message: "Solo una caja de efectivo se asigna a un cobrador" });
    }
  });
export type CreateCashBoxInput = z.infer<typeof createCashBoxInput>;

// Editar caja: nombre/estado, reasignación de cobrador y de zona (null desvincula).
// El tipo y la cuenta son inmutables: protegen el libro mayor. Cambiar la zona no altera
// los asientos ya registrados (cada uno selló su zona al postearse).
export const updateCashBoxInput = z.object({
  name: z.string().trim().min(1).max(80).optional(),
  active: z.boolean().optional(),
  assignedTo: z.string().uuid().nullable().optional(),
  zoneId: z.string().uuid().nullable().optional(),
});
export type UpdateCashBoxInput = z.infer<typeof updateCashBoxInput>;

// --- Movimientos ------------------------------------------------------------

// Retiro/egreso (Req 6): el motivo es obligatorio.
export const registerWithdrawalInput = z.object({
  amountMinor: z.number().int().positive(),
  reason: z.string().trim().min(3).max(280),
});

// Ingreso/egreso manual de la caja menor (Req 4): motivo obligatorio.
export const registerCashMovementInput = z.object({
  direction: cashTxDirection,
  amountMinor: z.number().int().positive(),
  reason: z.string().trim().min(3).max(280),
});

// Transferencia entre cajas (p. ej. clasificar fondos de tránsito a su caja real).
export const transferInput = z.object({
  fromBoxId: z.string().uuid(),
  toBoxId: z.string().uuid(),
  amountMinor: z.number().int().positive(),
  reason: z.string().trim().min(3).max(280),
});

export const cashTransactionRow = z.object({
  id: z.string().uuid(),
  cashBoxId: z.string().uuid(),
  boxName: z.string(),
  direction: cashTxDirection,
  kind: cashTxKind,
  amountMinor: z.number().int(),
  currency: z.string(),
  reason: z.string().nullable(),
  paymentId: z.string().uuid().nullable(),
  transferGroupId: z.string().uuid().nullable(),
  /** null = asiento generado por el sistema (ruteo automático de un pago). */
  createdBy: z.string().uuid().nullable(),
  /** Zona sellada en el asiento (atribución de la liquidación); null = sin zona. */
  zoneId: z.string().uuid().nullable(),
  zoneName: z.string().nullable(),
  createdAt: z.string(),
});
export type CashTransactionRow = z.infer<typeof cashTransactionRow>;

export const listCashTransactionsOutput = z.object({
  items: z.array(cashTransactionRow),
  page: z.number().int(),
  pageSize: z.number().int(),
  total: z.number().int(),
});

// Historial detallado con filtros (Req 5): por caja, tipo, sentido, usuario y rango de fechas.
// `userId` filtra por quien REGISTRÓ el asiento; `collectorId`, por el cobrador DUEÑO de la caja
// (su efectivo de ruta), aunque el asiento lo haya registrado otro o el sistema. `borrowerId`
// filtra los movimientos que CAUSA un cliente: sus abonos (PAYMENT_IN, vía payment→credit) y sus
// desembolsos (DISBURSEMENT, vía credit), para su libro de ingresos/egresos.
export const listCashTransactionsQuery = paginationQuery.extend({
  cashBoxId: z.string().uuid().optional(),
  kind: cashTxKind.optional(),
  direction: cashTxDirection.optional(),
  userId: z.string().uuid().optional(),
  collectorId: z.string().uuid().optional(),
  borrowerId: z.string().uuid().optional(),
  from: z.string().datetime().optional(),
  to: z.string().datetime().optional(),
  /** Corte EXCLUSIVO (< before): el detalle de una liquidación usa exactamente su [inicio, fin). */
  before: z.string().datetime().optional(),
  /** Zona sellada en el asiento. */
  zoneId: z.string().uuid().optional(),
});
export type ListCashTransactionsQuery = z.infer<typeof listCashTransactionsQuery>;

// --- Dashboard --------------------------------------------------------------

export const bankSyncStatus = z.enum(["MATCHED", "MISMATCH", "UNAVAILABLE"]);

// Última conciliación bancaria conocida de una caja (para resaltar descuadres en el dashboard).
export const lastReconciliation = z.object({
  status: bankSyncStatus,
  differenceMinor: z.number().int().nullable(),
  /** Saldo real reportado por el banco en esa sync; null si UNAVAILABLE (Nivel 2). */
  bankMinor: z.number().int().nullable(),
  /** Cuándo ocurrió la última sincronización (para el "conectado hace X" del Nivel 2). */
  syncedAt: z.string(),
});

export const dashboardBox = z.object({
  id: z.string().uuid(),
  name: z.string(),
  type: cashBoxType,
  currency: z.string(),
  balanceMinor: z.number().int(),
  bankAccountId: z.string().uuid().nullable(),
  bankName: z.string().nullable(),
  /** Número de cuenta abreviado (últimos 4 dígitos) para la grilla; null si no aplica (Nivel 2). */
  accountNumberMasked: z.string().nullable(),
  /** Cobrador dueño de la caja de ruta; null = caja de oficina/menor (Nivel 2). */
  assignedTo: z.string().uuid().nullable(),
  /** Email del cobrador asignado, para mostrarlo en la grilla; null si no aplica (Nivel 2). */
  assignedToEmail: z.string().nullable(),
  assignedToName: z.string().nullable(),
  /** Caja de ruta que carga efectivo y no se ha arqueado hoy: requiere cierre urgente (Nivel 2). */
  needsClose: z.boolean(),
  /** Resultado de la última sincronización bancaria; null si nunca se sincronizó (Req 7). */
  lastReconciliation: lastReconciliation.nullable(),
});

// ── Tesorería por clase: la ÚNICA forma de hablar de "caja" en toda la app ──────────────────
// Reparte el dinero de la empresa según quién lo tiene. La misma regla pura la usan el panel de
// Inicio, el Resumen de Dinero y el panel de Operación, así que las cifras cuadran entre pantallas.
export const treasuryByClass = z.object({
  /** Todo el dinero de la empresa: oficina + ruta + bancos + tránsito. */
  totalMinor: z.number().int(),
  /** Efectivo en cajas de oficina (CASH sin cobrador). */
  officeMinor: z.number().int(),
  /** Efectivo en la calle: cajas de ruta de los cobradores (aún no entregado). */
  routeMinor: z.number().int(),
  /** Dinero en cuentas bancarias (BANK). */
  bankMinor: z.number().int(),
  /** Dinero recibido sin identificar aún (TRANSIT). */
  transitMinor: z.number().int(),
  /** Liquidez disponible: lo que la empresa puede usar hoy = oficina + bancos. */
  availableMinor: z.number().int(),
});
export type TreasuryByClass = z.infer<typeof treasuryByClass>;

export const cashDashboardOutput = z.object({
  /** Reparto canónico de la tesorería (misma regla que Inicio y Operación). */
  treasury: treasuryByClass,
  /** Σ saldo de todas las cajas activas del tenant (= `treasury.totalMinor`). */
  totalMinor: z.number().int(),
  /** Efectivo Total en Custodia: Σ cajas CASH activas (Nivel 1). */
  cashTotalMinor: z.number().int(),
  /** Dinero Bancario Total: Σ cajas BANK activas (Nivel 1). */
  bankTotalMinor: z.number().int(),
  /** Liquidez disponible = `treasury.availableMinor` (oficina + bancos; el efectivo en ruta y el tránsito no). */
  liquidityTotalMinor: z.number().int(),
  currency: z.string(),
  boxes: z.array(dashboardBox),
  /** Saldo retenido en la caja de tránsito: alerta para coordinador/admin si > 0 (Req 4). */
  unidentifiedMinor: z.number().int(),
});
export type CashDashboardOutput = z.infer<typeof cashDashboardOutput>;

// Cajas/cuentas de las que una zona puede sacar dinero (desembolsos): las del tenant, las de la
// zona y las de sus zonas superiores, activas y con su saldo. La regla la aplica el servidor.
export const fundingBoxesQuery = z.object({ zoneId: z.string().uuid() });
export const fundingBox = z.object({
  id: z.string().uuid(),
  name: z.string(),
  type: cashBoxType,
  currency: z.string(),
  balanceMinor: z.number().int(),
});
export type FundingBox = z.infer<typeof fundingBox>;
export const listFundingBoxesOutput = z.object({ items: z.array(fundingBox) });

// Caja de ruta del usuario autenticado (efectivo en su poder). null = no puede recibir efectivo.
export const myCashBoxOutput = z.object({
  box: z
    .object({
      id: z.string().uuid(),
      name: z.string(),
      currency: z.string(),
      balanceMinor: z.number().int(),
    })
    .nullable(),
});
export type MyCashBoxOutput = z.infer<typeof myCashBoxOutput>;

// --- Arqueo y conciliación bancaria (Req 7) ---------------------------------

// Arqueo: el operador reporta el conteo físico; el sistema lo compara con el saldo Σ.
export const cashCountInput = z.object({
  countedMinor: z.number().int().nonnegative(),
  notes: z.string().trim().max(280).optional(),
});

// Ajuste manual de saldo: sella el descuadre de un arqueo como asiento ADJUSTMENT. Referencia
// el arqueo (evidencia verificada), nunca un monto libre; el motivo es obligatorio.
export const adjustCashBalanceInput = z.object({
  cashCountId: z.string().uuid(),
  reason: z.string().trim().min(3).max(280),
});
export type AdjustCashBalanceInput = z.infer<typeof adjustCashBalanceInput>;

export const cashCountResultView = z.object({
  id: z.string().uuid(),
  cashBoxId: z.string().uuid(),
  systemMinor: z.number().int(),
  countedMinor: z.number().int(),
  differenceMinor: z.number().int(),
  isBalanced: z.boolean(),
  createdAt: z.string(),
});
export type CashCountResultView = z.infer<typeof cashCountResultView>;

export const bankSyncResultView = z.object({
  id: z.string().uuid(),
  cashBoxId: z.string().uuid(),
  status: bankSyncStatus,
  systemMinor: z.number().int(),
  /** Saldo real del banco; null si UNAVAILABLE. */
  bankMinor: z.number().int().nullable(),
  /** bank − system; null si UNAVAILABLE. Distinto de 0 ⇒ descuadre a investigar. */
  differenceMinor: z.number().int().nullable(),
  createdAt: z.string(),
});
export type BankSyncResultView = z.infer<typeof bankSyncResultView>;

const tenantHeaders = z.object({ "x-tenant-id": z.string().uuid() });
const idParam = z.object({ id: z.string().uuid() });

export const cashBoxesContract = c.router({
  // Cuentas bancarias (solo ADMIN).
  listBankAccounts: {
    method: "GET",
    path: "/bank-accounts",
    headers: tenantHeaders,
    responses: { 200: listBankAccountsOutput },
    summary: "Lista de cuentas bancarias del tenant (ADMIN)",
  },
  createBankAccount: {
    method: "POST",
    path: "/bank-accounts",
    headers: tenantHeaders,
    body: bankAccountInput,
    responses: { 201: bankAccount },
    summary: "Crea una cuenta bancaria (ADMIN)",
  },
  updateBankAccount: {
    method: "PATCH",
    path: "/bank-accounts/:id",
    pathParams: idParam,
    headers: tenantHeaders,
    body: bankAccountPatch,
    responses: { 200: bankAccount },
    summary: "Edita una cuenta bancaria (ADMIN)",
  },
  deleteBankAccount: {
    method: "DELETE",
    path: "/bank-accounts/:id",
    pathParams: idParam,
    headers: tenantHeaders,
    body: z.object({}),
    responses: { 200: z.object({ id: z.string().uuid() }) },
    summary: "Elimina una cuenta bancaria sin caja vinculada (ADMIN)",
  },
  verifyBankCredentials: {
    method: "POST",
    path: "/bank-accounts/:id/verify-credentials",
    pathParams: idParam,
    headers: tenantHeaders,
    body: z.object({}),
    responses: { 200: verifyCredentialsOutput },
    summary: "Prueba las credenciales del proveedor sin exponerlas (ADMIN)",
  },

  // Cajas (CRUD solo ADMIN).
  listCashBoxes: {
    method: "GET",
    path: "/cash/boxes",
    headers: tenantHeaders,
    responses: { 200: listCashBoxesOutput },
    summary: "Lista de cajas del tenant",
  },
  createCashBox: {
    method: "POST",
    path: "/cash/boxes",
    headers: tenantHeaders,
    body: createCashBoxInput,
    responses: { 201: cashBox },
    summary: "Crea una caja (ADMIN)",
  },
  updateCashBox: {
    method: "PATCH",
    path: "/cash/boxes/:id",
    pathParams: idParam,
    headers: tenantHeaders,
    body: updateCashBoxInput,
    responses: { 200: cashBox },
    summary: "Edita el nombre/estado de una caja (ADMIN)",
  },
  deleteCashBox: {
    method: "DELETE",
    path: "/cash/boxes/:id",
    pathParams: idParam,
    headers: tenantHeaders,
    body: z.object({}),
    responses: { 200: z.object({ id: z.string().uuid() }) },
    summary: "Elimina una caja sin movimientos (ADMIN)",
  },

  // Movimientos.
  registerWithdrawal: {
    method: "POST",
    path: "/cash/boxes/:id/withdrawals",
    pathParams: idParam,
    headers: tenantHeaders,
    body: registerWithdrawalInput,
    responses: { 201: cashTransactionRow },
    summary: "Registra un retiro/egreso (ADMIN/COORDINATOR)",
  },
  registerCashMovement: {
    method: "POST",
    path: "/cash/boxes/:id/movements",
    pathParams: idParam,
    headers: tenantHeaders,
    body: registerCashMovementInput,
    responses: { 201: cashTransactionRow },
    summary: "Ingreso/egreso manual de caja menor con motivo (ADMIN/COORDINATOR)",
  },
  transfer: {
    method: "POST",
    path: "/cash/transfers",
    headers: tenantHeaders,
    body: transferInput,
    responses: { 201: z.object({ transferGroupId: z.string().uuid() }) },
    summary: "Transfiere entre dos cajas (ADMIN/COORDINATOR)",
  },

  // Vistas.
  listCashTransactions: {
    method: "GET",
    path: "/cash/transactions",
    headers: tenantHeaders,
    query: listCashTransactionsQuery,
    responses: { 200: listCashTransactionsOutput },
    summary: "Historial de movimientos con filtros (fecha/caja/tipo/usuario)",
  },
  getCashDashboard: {
    method: "GET",
    path: "/cash/dashboard",
    headers: tenantHeaders,
    responses: { 200: cashDashboardOutput },
    summary: "Dashboard financiero: saldo total y por caja",
  },
  listFundingBoxes: {
    method: "GET",
    path: "/cash/funding-boxes",
    headers: tenantHeaders,
    query: fundingBoxesQuery,
    responses: { 200: listFundingBoxesOutput },
    summary: "Cajas/cuentas que una zona puede usar para desembolsar (propias, superiores y del tenant)",
  },
  getMyCashBox: {
    method: "GET",
    path: "/me/cash-box",
    headers: tenantHeaders,
    responses: { 200: myCashBoxOutput },
    summary: "Caja de ruta del usuario autenticado y su saldo (efectivo en su poder)",
  },

  // Arqueo y conciliación (Req 7).
  performCashCount: {
    method: "POST",
    path: "/cash/boxes/:id/count",
    pathParams: idParam,
    headers: tenantHeaders,
    body: cashCountInput,
    responses: { 201: cashCountResultView },
    summary: "Registra un arqueo de caja y reporta el descuadre (ADMIN/COORDINATOR)",
  },
  adjustCashBalance: {
    method: "POST",
    path: "/cash/boxes/:id/adjust",
    pathParams: idParam,
    headers: tenantHeaders,
    body: adjustCashBalanceInput,
    responses: { 201: cashTransactionRow },
    summary: "Ajusta el saldo de la caja al valor de un arqueo (ADMIN/COORDINATOR)",
  },
  syncBankBalance: {
    method: "POST",
    path: "/cash/boxes/:id/sync",
    pathParams: idParam,
    headers: tenantHeaders,
    body: z.object({}),
    responses: { 200: bankSyncResultView },
    summary: "Sincroniza el saldo real del banco y resalta descuadres (ADMIN)",
  },
});
