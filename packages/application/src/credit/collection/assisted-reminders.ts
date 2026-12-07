import {
  buildCollectionReminderMessage,
  hasCollectionReminderTemplate,
  NotFoundError,
  type Role,
} from "@preztiaos/domain";
import type { ClientLanguageResolver } from "../../conversations/text/ports";
import type { CollectionAuditLog, CollectionReminderTarget, ReminderIdempotencyStore } from "./ports";
import { reminderReadiness, type ReminderBlock } from "./reminder-readiness";

// ENVÍO ASISTIDO de recordatorios: la persona (cobrador, coordinador o ADMIN) abre SU WhatsApp con
// el mensaje ya escrito para cada cliente con cuota a hoy y solo pulsa "Enviar". Cubre a quien el
// número oficial no puede escribirle (fuera de la ventana de 24 h, sin canal) sin automatizar un
// cliente no oficial de WhatsApp.

/** Quién opera el envío asistido. La infraestructura traduce su alcance a la consulta. */
export interface ReminderOperator {
  readonly userId: string;
  /** COLLECTOR → su cartera (`collector_client`); COORDINATOR → su(s) subárbol(es); ADMIN → todo. */
  readonly role: Role;
  readonly zonePaths: readonly string[];
}

/** Crédito con cuota a hoy (> 0) dentro del alcance del operador. */
export interface AssistedReminderCandidate extends CollectionReminderTarget {
  /** Nombre completo para que la persona reconozca al cliente en la lista. */
  readonly borrowerName: string;
  /** ¿Ya salió hoy un recordatorio de este crédito (número oficial o asistido) y no falló? */
  readonly remindedToday: boolean;
  /** Por dónde salió el de hoy: número oficial (manual o automático) o WhatsApp propio. */
  readonly remindedVia: ReminderVia | null;
  /** Motivo de Meta si el último recordatorio de hoy NO se entregó (vuelve a quedar pendiente). */
  readonly deliveryFailure: string | null;
}

/** Por dónde le llegó al cliente el recordatorio de hoy. */
export type ReminderVia = "OFFICIAL" | "ASSISTED";

/** Página del read model, ordenada con los pendientes primero. */
export interface AssistedReminderPage {
  readonly asOfDate: string;
  readonly pixConfigured: boolean;
  readonly items: readonly AssistedReminderCandidate[];
  readonly total: number;
  /** Créditos del alcance aún sin recordatorio hoy (de toda la lista, no solo de la página). */
  readonly pendingCount: number;
}

/** Read model del envío asistido, acotado al alcance del operador (authZ de datos). */
export interface AssistedReminderReader {
  listInScope(input: {
    tenantId: string;
    operator: ReminderOperator;
    page: number;
    pageSize: number;
  }): Promise<AssistedReminderPage>;
  /** Un crédito con cuota a hoy del alcance; null si no existe, no está activo o es ajeno. */
  findInScope(input: {
    tenantId: string;
    operator: ReminderOperator;
    creditId: string;
  }): Promise<AssistedReminderCandidate | null>;
}

/** Fila lista para la UI: a quién, cuánto, el texto a enviar y si el número oficial puede hacerlo. */
export interface AssistedReminderItem {
  readonly creditId: string;
  readonly borrowerName: string;
  readonly phone: string;
  readonly dueMinor: number;
  readonly currency: string;
  readonly remindedToday: boolean;
  readonly remindedVia: ReminderVia | null;
  readonly deliveryFailure: string | null;
  /** Por qué el número oficial no puede enviarlo ahora; null si sí puede. */
  readonly officialBlock: Exclude<ReminderBlock, "NOTHING_DUE"> | null;
  /** Mensaje en el idioma de atención del tenant; null si falta la llave PIX (no hay qué pedir). */
  readonly message: string | null;
}

export interface AssistedReminderList {
  readonly date: string;
  readonly pixConfigured: boolean;
  readonly pendingCount: number;
  readonly items: readonly AssistedReminderItem[];
  readonly page: number;
  readonly pageSize: number;
  readonly total: number;
}

/**
 * Caso de uso (consulta): la lista del envío asistido. El texto es EXACTAMENTE el recordatorio que
 * enviaría el número oficial (`buildCollectionReminderMessage`) y el motivo por el que el oficial
 * no puede enviarlo sale de la MISMA regla del envío (`reminderReadiness`): la persona ve por qué
 * ese cliente le toca a ella.
 */
export class ListAssistedRemindersHandler {
  constructor(
    private readonly reader: AssistedReminderReader,
    private readonly languages: ClientLanguageResolver,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async execute(input: {
    tenantId: string;
    operator: ReminderOperator;
    page: number;
    pageSize: number;
  }): Promise<AssistedReminderList> {
    const result = await this.reader.listInScope(input);
    const language = await this.languages.byTenant(input.tenantId);
    const now = this.now();
    const templateAvailable = hasCollectionReminderTemplate(language);
    const items = result.items.map((candidate): AssistedReminderItem => {
      const readiness = reminderReadiness(candidate, now, { templateAvailable });
      return {
        creditId: candidate.creditId,
        borrowerName: candidate.borrowerName,
        phone: candidate.phone,
        dueMinor: candidate.dueMinor,
        currency: candidate.currency,
        remindedToday: candidate.remindedToday,
        remindedVia: candidate.remindedVia,
        deliveryFailure: candidate.deliveryFailure,
        officialBlock: readiness.ready || readiness.reason === "NOTHING_DUE" ? null : readiness.reason,
        message:
          candidate.pixKey && candidate.dueMinor > 0
            ? buildCollectionReminderMessage(
                {
                  firstName: candidate.firstName,
                  dueMinor: candidate.dueMinor,
                  arrearsMinor: candidate.arrearsMinor,
                  currency: candidate.currency,
                  pixKey: candidate.pixKey,
                  pixReceiver: candidate.pixReceiver,
                },
                language,
              )
            : null,
      };
    });
    return {
      date: result.asOfDate,
      pixConfigured: result.pixConfigured,
      pendingCount: result.pendingCount,
      items,
      page: input.page,
      pageSize: input.pageSize,
      total: result.total,
    };
  }
}

/** Resultado de registrar un envío asistido. */
export type RecordAssistedReminderResult =
  | { readonly recorded: true }
  | { readonly recorded: false; readonly reason: "NOTHING_DUE" };

/**
 * Caso de uso (comando): deja constancia de que la persona abrió su WhatsApp con el recordatorio
 * de un crédito. Reserva el día en la MISMA idempotencia del envío oficial, así el automático ya
 * no le escribe otra vez hoy (un recordatorio por crédito y día, venga de donde venga), y lo
 * registra en la bitácora append-only con el actor. El servidor no puede saber si la persona
 * pulsó "Enviar" en WhatsApp: lo auditado es que se abrió el chat con el mensaje.
 *
 * Fallo rápido: un crédito fuera del alcance del operador (o inexistente) → NotFoundError, sin
 * confirmar que existe.
 */
export class RecordAssistedReminderHandler {
  constructor(
    private readonly reader: AssistedReminderReader,
    private readonly idempotency: ReminderIdempotencyStore,
    private readonly audit: CollectionAuditLog,
  ) {}

  async execute(input: {
    tenantId: string;
    operator: ReminderOperator;
    creditId: string;
  }): Promise<RecordAssistedReminderResult> {
    const candidate = await this.reader.findInScope(input);
    if (!candidate) throw new NotFoundError("Crédito no encontrado");
    if (candidate.dueMinor <= 0) return { recorded: false, reason: "NOTHING_DUE" };

    await this.idempotency.claimDailyReminder({
      tenantId: input.tenantId,
      creditId: candidate.creditId,
      date: candidate.asOfDate,
    });
    await this.audit.recordReminderSent({
      tenantId: input.tenantId,
      creditId: candidate.creditId,
      actorId: input.operator.userId,
      trigger: "ASSISTED",
      dueMinor: candidate.dueMinor,
      currency: candidate.currency,
    });
    return { recorded: true };
  }
}
