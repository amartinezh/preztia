import { initContract } from "@ts-rest/core";
import { z } from "zod";

const c = initContract();

// Contrato de CONFIGURACIÓN DE COBRO por tenant (toggles del legado). Solo el ADMIN la edita.
// Dinero en unidades menores; comisión en base-mil (200 = 20%), igual que el interés.

export const operationalSettings = z.object({
  // Zona horaria IANA de la EMPRESA: el "hoy" y los cortes de todo el sistema (liquidación, fecha de
  // los pagos, rendición, cartera, recordatorios, migrados). El dominio valida que exista.
  timeZone: z.string().min(1).max(64),
  // Calendario de cobro: el domingo y/o los feriados nacionales no vence cuota (el cronograma los salta).
  collectionSkipSundays: z.boolean(),
  collectionHolidays: z.enum(["NONE", "BR"]),
  rechargesEnabled: z.boolean(),
  manualRoute: z.boolean(),
  // Fechas atrasadas de pagos: con el bloqueo, solo el ADMIN elige una fecha pasada a mano (la
  // captura offline del cobrador lleva su hora real). Nunca más de `backdateMaxDays` días atrás.
  blockBackdatedPayments: z.boolean(),
  backdateMaxDays: z.number().int().min(0).max(30),
  // Modo flexible: prioriza recibir el dinero; sin límite de días ni de período sellado (nunca futuro).
  relaxedPaymentDates: z.boolean(),
  // Antifraude del interés: con el bloqueo, el interés de un crédito sale de un plan activo; la
  // excepción deja al ADMIN usar "Personalizado".
  blockInterestChange: z.boolean(),
  adminCustomInterestAllowed: z.boolean(),
  // Comisión del cobrador (base-mil): valor por defecto para zonas sin configuración propia, su base
  // y el tope que fija el ADMIN (ninguna zona lo supera; 0 = nadie cobra comisión). El dominio valida
  // que el valor por defecto no supere el tope.
  commissionPctBaseThousand: z.number().int().min(0).max(1000),
  // Interruptor general de comisiones (ADMIN). Apagadas, la liquidación no causa ninguna.
  commissionsEnabled: z.boolean(),
  commissionBase: z.enum(["COLLECTED", "REMITTED", "PRINCIPAL_RECOVERED"]),
  commissionMaxPctBaseThousand: z.number().int().min(0).max(1000),
  defaultCreditLimitMinor: z.number().int().min(0),
  applyColorByOverdue: z.boolean(),
  // Negociación de planes por WhatsApp (Fase 10): autonomía del cliente, vencimiento de la oferta
  // (1 hora a 30 días) y override del administrador cuando el cliente no responde.
  clientChoosesPlan: z.boolean(),
  planOfferTtlHours: z.number().int().min(1).max(720),
  allowAdminOverride: z.boolean(),
  // Conciliación automática de settlement: ON = abono inmediato cuando un crédito real coincide;
  // OFF (default) = el pago espera aprobación humana (conciliación manual).
  autoConfirmSettlement: z.boolean(),
  // Cuotas vencidas a partir de las cuales se agenda una visita del cobrador en campo. Tras
  // visitar, el cliente reaparece cuando la mora crece otro umbral (3 → 6 → 9 …). También es el
  // umbral con el que el mapa de cobro marca a un cliente como "crítico".
  visitOverdueThreshold: z.number().int().min(1).max(60),
  // Hora local (0–23) límite para que el cobrador rinda cuentas del efectivo del día.
  remittanceDeadlineHourLocal: z.number().int().min(0).max(23),
  // Liquidación por períodos: semanal (inicio 1–7 = lunes a domingo), quincenal (1–15 / 16–fin) o
  // mensual (inicio 1–28); con cierre automático al pasar el corte o manual por el ADMIN.
  settlementFrequency: z.enum(["WEEKLY", "BIWEEKLY", "MONTHLY"]),
  settlementAnchorDay: z.number().int().min(1).max(28),
  // El tope por frecuencia (1–7 en semanal) lo valida el dominio al guardar.
  settlementAutoClose: z.boolean(),
  // Liquidar desde (YYYY-MM-DD): la historia anterior no se reconstruye. Sin definir (null), el
  // cierre automático no corre.
  settlementStartDate: z.string().date().nullable(),
});
export type OperationalSettings = z.infer<typeof operationalSettings>;

// Actualización parcial: solo se aplican los campos presentes.
export const updateOperationalSettingsInput = operationalSettings.partial();
export type UpdateOperationalSettingsInput = z.infer<typeof updateOperationalSettingsInput>;

// ── Configuración del CRON DE COBRANZA por WhatsApp (hora local + llave PIX) ──────────────────
// `sendHourLocal` es la hora (0–23) en la zona horaria de la EMPRESA (`operationalSettings.timeZone`);
// el cron horario la compara con la hora actual. Default: deshabilitado, 7:00 AM.
// Titular y ciudad de la cuenta que recibe: con ambos el recordatorio suma el Pix copia e cola con
// la cuota. Sus topes son los del BR Code del Banco Central (titular 25, ciudad 15 caracteres).
export const PIX_RECEIVER_NAME_MAX = 25;
export const PIX_RECEIVER_CITY_MAX = 15;
export const collectionReminderSettings = z.object({
  enabled: z.boolean(),
  sendHourLocal: z.number().int().min(0).max(23),
  pixKey: z.string().trim().min(1).max(140).nullable(),
  pixReceiverName: z.string().trim().min(1).max(PIX_RECEIVER_NAME_MAX).nullable(),
  pixReceiverCity: z.string().trim().min(1).max(PIX_RECEIVER_CITY_MAX).nullable(),
});
export type CollectionReminderSettings = z.infer<typeof collectionReminderSettings>;

// Actualización parcial: solo se aplican los campos presentes.
export const updateCollectionReminderSettingsInput = collectionReminderSettings.partial();
export type UpdateCollectionReminderSettingsInput = z.infer<
  typeof updateCollectionReminderSettingsInput
>;

// ── Configuración del asistente de WhatsApp por tenant (base de conocimiento + IA) ──────────
// Espeja el enum `ai_provider` de la BD. Hoy solo GEMINI está implementado en el servidor.
export const assistantAiProvider = z.enum(["GEMINI", "OPENAI", "CLAUDE"]);
export type AssistantAiProvider = z.infer<typeof assistantAiProvider>;

// Vista de lectura del asistente. SEGURIDAD: NUNCA expone la API key (secreto, §3.7); solo
// informa si hay una configurada (`hasApiKey`).
export const assistantConfigView = z.object({
  knowledgeBase: z.string(),
  aiProvider: assistantAiProvider,
  hasApiKey: z.boolean(),
});
export type AssistantConfigView = z.infer<typeof assistantConfigView>;

// Actualización parcial. `aiApiKey` solo viaja al ESCRIBIR; si se omite, no se toca; si llega
// vacío, se borra la credencial. Solo el ADMIN puede editarla.
export const updateAssistantConfigInput = z.object({
  knowledgeBase: z.string().max(20000).optional(),
  aiProvider: assistantAiProvider.optional(),
  aiApiKey: z.string().max(400).optional(),
});
export type UpdateAssistantConfigInput = z.infer<typeof updateAssistantConfigInput>;

// ── Canales de mensajería del tenant (ADR #40): WhatsApp, Telegram o ambos ─────────────────────
// Cada zona configura después su número/bot. Los invariantes (≥ 1 habilitado; el preferido para
// cobranza, habilitado) los valida el dominio sobre el estado resultante del parche (400 si no).
export const messagingProvider = z.enum(["WHATSAPP", "TELEGRAM"]);
export type MessagingProviderContract = z.infer<typeof messagingProvider>;

export const messagingChannelsSettings = z.object({
  whatsappEnabled: z.boolean(),
  telegramEnabled: z.boolean(),
  preferredProactiveChannel: messagingProvider,
});
export type MessagingChannelsSettings = z.infer<typeof messagingChannelsSettings>;

export const updateMessagingChannelsInput = messagingChannelsSettings.partial();
export type UpdateMessagingChannelsInput = z.infer<typeof updateMessagingChannelsInput>;

// ── Idioma de atención al cliente por chat (diccionarios de mensajes) ─────────────────────────
// Espejo de `CLIENT_LANGUAGES` del dominio: agregar un idioma = sumarlo en ambos lados (el dominio
// exige su diccionario completo). Todo lo que el sistema escribe al cliente sale en este idioma y el
// cambio aplica desde el siguiente mensaje.
export const clientLanguage = z.enum(["es", "pt-BR"]);
export type ClientLanguageContract = z.infer<typeof clientLanguage>;

export const clientLanguageSettings = z.object({ language: clientLanguage });
export type ClientLanguageSettings = z.infer<typeof clientLanguageSettings>;

const tenantHeaders = z.object({ "x-tenant-id": z.string().uuid() });

export const tenantConfigContract = c.router({
  getOperationalSettings: {
    method: "GET",
    path: "/tenant-config/operational-settings",
    headers: tenantHeaders,
    responses: { 200: operationalSettings },
    summary: "Ajustes operativos del tenant (configuración de cobro)",
  },
  updateOperationalSettings: {
    method: "PATCH",
    path: "/tenant-config/operational-settings",
    headers: tenantHeaders,
    body: updateOperationalSettingsInput,
    responses: { 200: operationalSettings },
    summary: "Actualiza los ajustes operativos del tenant (ADMIN)",
  },
  getCollectionReminderSettings: {
    method: "GET",
    path: "/tenant-config/collection-reminder",
    headers: tenantHeaders,
    responses: { 200: collectionReminderSettings },
    summary: "Configuración del cron de cobranza por WhatsApp del tenant",
  },
  updateCollectionReminderSettings: {
    method: "PATCH",
    path: "/tenant-config/collection-reminder",
    headers: tenantHeaders,
    body: updateCollectionReminderSettingsInput,
    responses: { 200: collectionReminderSettings },
    summary: "Actualiza el horario/zona/PIX del cron de cobranza (ADMIN)",
  },
  getAssistantConfig: {
    method: "GET",
    path: "/tenant-config/assistant",
    headers: tenantHeaders,
    responses: { 200: assistantConfigView },
    summary: "Configuración del asistente de WhatsApp (sin exponer la API key)",
  },
  updateAssistantConfig: {
    method: "PATCH",
    path: "/tenant-config/assistant",
    headers: tenantHeaders,
    body: updateAssistantConfigInput,
    responses: { 200: assistantConfigView },
    summary: "Actualiza base de conocimiento, proveedor y API key del asistente (ADMIN)",
  },
  getMessagingChannels: {
    method: "GET",
    path: "/tenant-config/messaging-channels",
    headers: tenantHeaders,
    responses: { 200: messagingChannelsSettings },
    summary: "Proveedores de mensajería habilitados en el tenant (WhatsApp/Telegram)",
  },
  updateMessagingChannels: {
    method: "PATCH",
    path: "/tenant-config/messaging-channels",
    headers: tenantHeaders,
    body: updateMessagingChannelsInput,
    responses: { 200: messagingChannelsSettings, 400: z.object({ message: z.string() }) },
    summary: "Habilita/deshabilita WhatsApp y Telegram y fija el canal preferido de cobranza (ADMIN)",
  },
  getClientLanguage: {
    method: "GET",
    path: "/tenant-config/client-language",
    headers: tenantHeaders,
    responses: { 200: clientLanguageSettings },
    summary: "Idioma en que la empresa atiende a sus clientes por chat",
  },
  updateClientLanguage: {
    method: "PATCH",
    path: "/tenant-config/client-language",
    headers: tenantHeaders,
    body: clientLanguageSettings,
    responses: { 200: clientLanguageSettings },
    summary: "Cambia el idioma de atención al cliente; aplica desde el siguiente mensaje (ADMIN)",
  },
});
