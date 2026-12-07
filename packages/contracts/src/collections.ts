import { initContract } from "@ts-rest/core";
import { z } from "zod";

import { paginationQuery } from "./payments";

import { messagingProvider } from "./tenant-config";

const c = initContract();

// Contrato de COBRANZA por chat, WhatsApp o Telegram (vista de Cartera/Gestión de Créditos). El historial del hilo
// se consulta con `getConversationThread` (contrato conversations-inbox); aquí va el panel de cobro
// de un crédito y el disparo MANUAL del recordatorio. El envío AUTOMÁTICO lo hace el cron (sin HTTP).

const tenantHeaders = z.object({ "x-tenant-id": z.string().uuid() });

// Panel de cobranza de un crédito: cuánto debe hoy, su teléfono (para abrir el historial) y si se
// puede recordar. El teléfono va en claro porque el revisor (coordinador/ADMIN) ya está autorizado
// y lo necesita para el hilo; igual que `getConversationThread`.
export const creditCollectionPanel = z.object({
  creditId: z.string().uuid(),
  firstName: z.string(),
  phone: z.string().nullable(),
  phoneMasked: z.string().nullable(),
  dueMinor: z.number().int(),
  currency: z.string(),
  /** ¿El tenant tiene llave PIX configurada? Sin ella no se puede enviar el recordatorio. */
  pixConfigured: z.boolean(),
  /**
   * Proveedor por el que saldría HOY el recordatorio (regla de canal alcanzable, ADR #40); null si
   * el cliente no es alcanzable por ningún canal habilitado (p. ej. nunca escribió al bot).
   */
  reachableChannel: messagingProvider.nullable(),
});
export type CreditCollectionPanel = z.infer<typeof creditCollectionPanel>;

// Resultado del envío manual. `sent=false` con un motivo accionable para la UI (nada por cobrar,
// ya enviado hoy, sin teléfono). El texto enviado se devuelve para reflejarlo de inmediato.
export const sendReminderOutput = z.object({
  sent: z.boolean(),
  reason: z
    .enum([
      "NO_ACTIVE_CREDIT",
      "NOTHING_DUE",
      "NO_PIX_KEY",
      "NO_REACHABLE_CHANNEL",
      // WhatsApp solo entrega texto libre dentro de las 24 h siguientes al último mensaje del
      // cliente; fuera de ella Meta lo rechaza en silencio. Se omite y se usa el envío asistido.
      "OUTSIDE_SERVICE_WINDOW",
      "ALREADY_SENT_TODAY",
    ])
    .nullable(),
  /** Proveedor por el que salió el recordatorio (null si no se envió). */
  channel: messagingProvider.nullable(),
  /** Texto libre (ventana de 24 h abierta) o plantilla aprobada de WhatsApp (null si no se envió). */
  delivery: z.enum(["FREE_FORM", "TEMPLATE"]).nullable(),
  phone: z.string().nullable(),
  dueMinor: z.number().int().nullable(),
  currency: z.string().nullable(),
  messagePreview: z.string().nullable(),
});
export type SendReminderOutput = z.infer<typeof sendReminderOutput>;

// ── Envío ASISTIDO de recordatorios ─────────────────────────────────────────────────────────
// La persona (cobrador: su cartera; coordinador: sus zonas; ADMIN: todo) abre SU WhatsApp con el
// recordatorio ya escrito para cada cliente con cuota a hoy y solo pulsa "Enviar". Cubre a quien el
// número oficial no puede escribirle (fuera de la ventana de 24 h, sin canal).

export const listAssistedRemindersQuery = paginationQuery;

/** Por qué el número oficial NO puede enviar hoy el recordatorio (null: sí puede). */
export const officialReminderBlock = z.enum(["NO_PIX_KEY", "NO_REACHABLE_CHANNEL", "OUTSIDE_SERVICE_WINDOW"]);
export type OfficialReminderBlock = z.infer<typeof officialReminderBlock>;

export const assistedReminderItem = z.object({
  creditId: z.string().uuid(),
  borrowerName: z.string(),
  /** Teléfono del cliente (E.164 sin '+'): destino del chat. Solo dentro del alcance del operador. */
  phone: z.string(),
  dueMinor: z.number().int(),
  currency: z.string(),
  /** ¿Ya salió hoy un recordatorio (número oficial o asistido) y Meta no avisó que fallara? */
  remindedToday: z.boolean(),
  /** Por dónde salió el de hoy: número de la empresa (manual o automático) o WhatsApp propio. */
  remindedVia: z.enum(["OFFICIAL", "ASSISTED"]).nullable(),
  /** Motivo de Meta si el último de hoy NO se entregó; el cliente vuelve a quedar pendiente. */
  deliveryFailure: z.string().nullable(),
  officialBlock: officialReminderBlock.nullable(),
  /** Texto exacto del recordatorio en el idioma de atención; null si falta la llave PIX. */
  message: z.string().nullable(),
});
export type AssistedReminderItem = z.infer<typeof assistedReminderItem>;

export const listAssistedRemindersOutput = z.object({
  /** Día de negocio del tenant (ISO `YYYY-MM-DD`). */
  date: z.string(),
  pixConfigured: z.boolean(),
  /** Clientes del alcance aún sin recordatorio hoy (de toda la lista, no solo de la página). */
  pendingCount: z.number().int(),
  items: z.array(assistedReminderItem),
  page: z.number().int(),
  pageSize: z.number().int(),
  total: z.number().int(),
});
export type ListAssistedRemindersOutput = z.infer<typeof listAssistedRemindersOutput>;

export const recordAssistedReminderOutput = z.discriminatedUnion("recorded", [
  z.object({ recorded: z.literal(true) }),
  z.object({ recorded: z.literal(false), reason: z.literal("NOTHING_DUE") }),
]);
export type RecordAssistedReminderOutput = z.infer<typeof recordAssistedReminderOutput>;

// ── Mapa de cobro: clientes críticos por alta mora (ruta de cobranza inteligente) ───────────
// Cliente CRÍTICO: crédito activo con nº de cuotas vencidas ≥ umbral (env CRITICAL_OVERDUE_THRESHOLD)
// y con coordenadas del cliente registradas (para poder ubicarlo y rutearlo).
export const criticalClient = z.object({
  creditId: z.string().uuid(),
  borrowerName: z.string(),
  latitude: z.number(),
  longitude: z.number(),
  overdueCount: z.number().int(),
  daysOverdue: z.number().int(),
  outstandingMinor: z.number().int(),
  currency: z.string(),
});
export type CriticalClient = z.infer<typeof criticalClient>;

export const listCriticalClientsOutput = z.object({
  // Umbral vigente (nº de cuotas vencidas) con el que se marcó "crítico"; informa la UI.
  threshold: z.number().int(),
  items: z.array(criticalClient),
});

// ── Mapa de cartera: TODOS los clientes con crédito activo y coordenadas ────────────────────
// Vista complementaria al mapa crítico: ubica a toda la cartera activa en el mapa; al tocar un
// marcador la UI muestra el detalle completo del crédito. `critical` replica el umbral del mapa
// de cobro para pintar el marcador según severidad (al día / en mora / crítico).
export const portfolioMapClient = z.object({
  creditId: z.string().uuid(),
  borrowerName: z.string(),
  // Teléfono en claro: el consumidor es un revisor autorizado (igual que el panel de cobranza).
  phone: z.string().nullable(),
  business: z.string().nullable(),
  zoneName: z.string().nullable(),
  latitude: z.number(),
  longitude: z.number(),
  principalMinor: z.number().int(),
  totalDueMinor: z.number().int(),
  paidMinor: z.number().int(),
  outstandingMinor: z.number().int(),
  currency: z.string(),
  installmentsCount: z.number().int(),
  installmentsPaid: z.number().int(),
  overdueCount: z.number().int(),
  daysOverdue: z.number().int(),
  // Próxima cuota pendiente (ISO date); null si ya no queda ninguna por saldar.
  nextDueDate: z.string().nullable(),
  startDate: z.string(),
  critical: z.boolean(),
});
export type PortfolioMapClient = z.infer<typeof portfolioMapClient>;

export const listPortfolioMapOutput = z.object({
  // Umbral vigente (nº de cuotas vencidas) con el que se marcó `critical`; informa la UI.
  threshold: z.number().int(),
  items: z.array(portfolioMapClient),
});

// Un punto de la geografía (cliente o punto de partida del cobrador).
export const geoPoint = z.object({ latitude: z.number(), longitude: z.number() });

// Parada optimizada de la ruta crítica (en el orden de visita sugerido).
export const routeStop = criticalClient.extend({ order: z.number().int() });

export const criticalRouteInput = z.object({
  // Punto de consulta: ubicación actual del cobrador (origen de la ruta).
  start: geoPoint,
});

export const criticalRouteOutput = z.object({
  // Paradas en el ORDEN óptimo de visita (1..N) calculado por el motor de rutas.
  stops: z.array(routeStop),
  // Geometría de la ruta como lista de puntos para dibujar la polilínea en el mapa.
  geometry: z.array(geoPoint),
  distanceMeters: z.number(),
  durationSeconds: z.number(),
  // true si el motor de rutas no estuvo disponible y se devolvió un orden de respaldo sin geometría.
  degraded: z.boolean(),
});
export type CriticalRouteOutput = z.infer<typeof criticalRouteOutput>;

// ── Visitas de cobro en campo (perfil del COBRADOR) ─────────────────────────────────────────
// El cobrador visita a los clientes cuyo crédito acumula ≥ `visitOverdueThreshold` cuotas vencidas
// (config del admin). El listado se divide en Pendientes (por visitar) y Visitados (ya atendidos
// en el ciclo de mora vigente). Al visitar deja observaciones textuales y marca la visita; el
// cliente reaparece cuando la mora crece otro umbral respecto a la última visita (3 → 6 → 9 …).

export const visitStatus = z.enum(["pending", "visited"]);
export type VisitStatus = z.infer<typeof visitStatus>;

export const visitTarget = z.object({
  creditId: z.string().uuid(),
  borrowerId: z.string().uuid(),
  borrowerName: z.string(),
  phone: z.string().nullable(),
  // Coordenadas del cliente para ubicarlo en el mapa; null si aún no se han registrado.
  latitude: z.number().nullable(),
  longitude: z.number().nullable(),
  overdueCount: z.number().int(),
  daysOverdue: z.number().int(),
  outstandingMinor: z.number().int(),
  currency: z.string(),
  zonePath: z.string().nullable(),
  // Última visita (ISO) y si hay una observación NUEVA desde entonces (habilita "marcar visitado").
  lastVisitAt: z.string().nullable(),
  hasFreshObservation: z.boolean(),
});
export type VisitTarget = z.infer<typeof visitTarget>;

export const listVisitTargetsQuery = z.object({ status: visitStatus });

// ── Mis cobros de hoy: la lista OPERATIVA del cobrador ──────────────────────────────────────
// Todos los créditos ACTIVE de sus clientes asignados (no solo los en mora), con lo que debe
// cobrar hoy, lo que ya cobró hoy y el saldo. Es el camino para abonar al cliente al día.
export const collectionTodayStatus = z.enum(["PENDING", "PAID_TODAY", "UP_TO_DATE"]);
export type CollectionTodayStatus = z.infer<typeof collectionTodayStatus>;

export const collectionTodayItem = z.object({
  creditId: z.string().uuid(),
  borrowerId: z.string().uuid(),
  borrowerName: z.string(),
  nationalId: z.string().nullable(),
  phone: z.string().nullable(),
  latitude: z.number().nullable(),
  longitude: z.number().nullable(),
  currency: z.string(),
  /** Valor de la cuota pactada (la primera; la última absorbe el redondeo). */
  installmentValueMinor: z.number().int(),
  /** Lo que debería cobrar hoy: pendiente de las cuotas vencidas hasta hoy inclusive. */
  dueTodayMinor: z.number().int(),
  /** Saldo total pendiente del crédito. */
  outstandingMinor: z.number().int(),
  overdueCount: z.number().int(),
  daysOverdue: z.number().int(),
  /** Abonos del día de negocio de hoy (zona horaria de la empresa). */
  paidTodayMinor: z.number().int(),
  lastPaymentAt: z.string().nullable(),
  /** Parada de ruta abierta despachada por el coordinador para este crédito, si la hay. */
  openRouteStopId: z.string().uuid().nullable(),
  /** PENDING = debe cobrar hoy; PAID_TODAY = ya abonó hoy y no debe más por hoy; UP_TO_DATE = nada vence hoy. */
  status: collectionTodayStatus,
});
export type CollectionTodayItem = z.infer<typeof collectionTodayItem>;

export const collectionTodaySummary = z.object({
  /** Σ dueTodayMinor de todos los clientes del cobrador (no solo la página). */
  expectedMinor: z.number().int(),
  /** Σ paidTodayMinor de todos los clientes del cobrador. */
  collectedMinor: z.number().int(),
  pendingCount: z.number().int(),
  paidCount: z.number().int(),
  clientsCount: z.number().int(),
});
export type CollectionTodaySummary = z.infer<typeof collectionTodaySummary>;

export const listCollectionTodayQuery = paginationQuery.extend({
  /** Búsqueda por nombre, cédula o teléfono (coincidencia parcial). */
  q: z.string().trim().min(1).max(80).optional(),
  status: collectionTodayStatus.optional(),
});

export const listCollectionTodayOutput = z.object({
  /** Día de negocio (YYYY-MM-DD) en la zona horaria de la empresa. */
  date: z.string(),
  currency: z.string(),
  summary: collectionTodaySummary,
  items: z.array(collectionTodayItem),
  page: z.number().int(),
  pageSize: z.number().int(),
  total: z.number().int(),
});
export type ListCollectionTodayOutput = z.infer<typeof listCollectionTodayOutput>;

export const listVisitTargetsOutput = z.object({
  // Umbral vigente (cuotas vencidas) del tenant con el que se arma el listado; informa la UI.
  threshold: z.number().int(),
  items: z.array(visitTarget),
});
export type ListVisitTargetsOutput = z.infer<typeof listVisitTargetsOutput>;

// Bitácora unificada de un crédito, ordenada por fecha: una entrada por observación (NOTE) o por
// visita marcada (VISIT). La consume el cobrador (en el detalle del cobro) y el admin (historial).
export const collectionLogEntry = z.object({
  kind: z.enum(["NOTE", "VISIT"]),
  at: z.string(),
  authorId: z.string().uuid(),
  authorName: z.string().nullable(),
  // Texto de la observación (kind=NOTE); null en las visitas.
  body: z.string().nullable(),
  // Cuotas vencidas registradas al marcar (kind=VISIT); null en las observaciones.
  overdueCountAtVisit: z.number().int().nullable(),
});
export type CollectionLogEntry = z.infer<typeof collectionLogEntry>;

export const listCollectionLogOutput = z.object({ items: z.array(collectionLogEntry) });
export type ListCollectionLogOutput = z.infer<typeof listCollectionLogOutput>;

export const addCollectionObservationInput = z.object({
  body: z.string().trim().min(1).max(1000),
});

export const markCollectionVisitedOutput = z.object({
  visitId: z.string().uuid(),
  visitedAt: z.string(),
  overdueCountAtVisit: z.number().int(),
});
export type MarkCollectionVisitedOutput = z.infer<typeof markCollectionVisitedOutput>;

export const collectionsContract = c.router({
  getCreditCollection: {
    method: "GET",
    path: "/credits/:creditId/collection",
    pathParams: z.object({ creditId: z.string().uuid() }),
    headers: tenantHeaders,
    responses: { 200: creditCollectionPanel },
    summary: "Panel de cobranza de un crédito: cuota de hoy, teléfono y estado PIX",
  },
  sendCollectionReminder: {
    method: "POST",
    path: "/credits/:creditId/collection-reminder",
    pathParams: z.object({ creditId: z.string().uuid() }),
    headers: tenantHeaders,
    body: z.object({}),
    responses: { 200: sendReminderOutput },
    summary:
      "Envía manualmente el recordatorio de cobro por WhatsApp (idempotente por crédito y día)",
  },
  listAssistedReminders: {
    method: "GET",
    path: "/collections/assisted-reminders",
    headers: tenantHeaders,
    query: listAssistedRemindersQuery,
    responses: { 200: listAssistedRemindersOutput },
    summary:
      "Clientes con cuota a hoy del alcance del operador, con el recordatorio listo para enviar desde su WhatsApp",
  },
  recordAssistedReminder: {
    method: "POST",
    path: "/credits/:creditId/assisted-reminder",
    pathParams: z.object({ creditId: z.string().uuid() }),
    headers: tenantHeaders,
    body: z.object({}),
    responses: { 200: recordAssistedReminderOutput },
    summary:
      "Registra que se abrió el WhatsApp del operador con el recordatorio (reserva el día: el automático no repite)",
  },
  listCriticalClients: {
    method: "GET",
    path: "/collections/critical-clients",
    headers: tenantHeaders,
    responses: { 200: listCriticalClientsOutput },
    summary: "Clientes en mora crítica (≥ umbral de cuotas vencidas) con coordenadas, para el mapa",
  },
  listPortfolioMap: {
    method: "GET",
    path: "/collections/portfolio-map",
    headers: tenantHeaders,
    responses: { 200: listPortfolioMapOutput },
    summary: "Toda la cartera activa con coordenadas y detalle del crédito, para el mapa de clientes",
  },
  criticalRoute: {
    method: "POST",
    path: "/collections/critical-route",
    headers: tenantHeaders,
    body: criticalRouteInput,
    responses: { 200: criticalRouteOutput },
    summary: "Genera la ruta de cobro óptima (OSRM) que visita a los clientes críticos desde el origen",
  },
  listCollectionVisits: {
    method: "GET",
    path: "/collections/visits",
    headers: tenantHeaders,
    query: listVisitTargetsQuery,
    responses: { 200: listVisitTargetsOutput },
    summary: "Clientes del cobrador por visitar (status=pending) o ya visitados (status=visited)",
  },
  listCollectionToday: {
    method: "GET",
    path: "/me/collection-today",
    headers: tenantHeaders,
    query: listCollectionTodayQuery,
    responses: { 200: listCollectionTodayOutput },
    summary: "Mis cobros de hoy: todos los clientes del cobrador con cuota, saldo, cobrado hoy y estado",
  },
  listCollectionLog: {
    method: "GET",
    path: "/credits/:creditId/collection-log",
    pathParams: z.object({ creditId: z.string().uuid() }),
    headers: tenantHeaders,
    responses: { 200: listCollectionLogOutput },
    summary: "Bitácora de visitas y observaciones de un crédito, ordenada por fecha",
  },
  addCollectionObservation: {
    method: "POST",
    path: "/credits/:creditId/collection-notes",
    pathParams: z.object({ creditId: z.string().uuid() }),
    headers: tenantHeaders,
    body: addCollectionObservationInput,
    responses: { 201: z.object({ id: z.string().uuid() }) },
    summary: "Agrega una observación de visita al crédito (cobrador)",
  },
  markCollectionVisited: {
    method: "POST",
    path: "/credits/:creditId/collection-visit",
    pathParams: z.object({ creditId: z.string().uuid() }),
    headers: tenantHeaders,
    body: z.object({}),
    responses: { 200: markCollectionVisitedOutput },
    summary: "Marca el crédito como visitado (requiere una observación nueva); reagenda por ciclo de mora",
  },
});
