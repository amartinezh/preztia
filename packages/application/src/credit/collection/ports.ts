// Puertos del slice de COBRANZA por chat (WhatsApp o Telegram). La capa de aplicación los define; la
// infraestructura (Drizzle/WhatsApp) los implementa (inversión de dependencias).

import type { PixReceiver } from "@preztiaos/domain";

/** Cliente a cobrar hoy, con todo lo que el caso de uso necesita para redactar y enviar. */
export interface CollectionReminderTarget {
  readonly creditId: string;
  readonly firstName: string;
  /** Teléfono del cliente (destinatario, E.164 sin '+'). */
  readonly phone: string;
  /**
   * Canal por el que se le puede escribir al cliente (WhatsApp o Telegram), elegido por la regla
   * de dominio `chooseProactiveChannel`. `null` si no hay ninguno alcanzable (p. ej. tenant solo
   * Telegram y el cliente nunca escribió al bot): el recordatorio se omite con motivo explícito.
   */
  readonly channelId: string | null;
  /** Cuota a cobrar hoy en unidades menores (entero); el read model la calcula en la zona horaria del tenant. */
  readonly dueMinor: number;
  /** Parte de `dueMinor` que venció ANTES de hoy (0 si va al día); separa cuota de hoy y atraso. */
  readonly arrearsMinor: number;
  readonly currency: string;
  /** Llave PIX del tenant para recibir el pago; null si el tenant aún no la configuró. */
  readonly pixKey: string | null;
  /**
   * Titular y ciudad de la cuenta que recibe; con ambos el recordatorio suma el Pix copia e cola
   * con la cuota. null si la empresa aún no los configuró (el recordatorio sale solo con la llave).
   */
  readonly pixReceiver: PixReceiver | null;
  /** Fecha de negocio usada como "hoy" (ISO `YYYY-MM-DD`, en la zona horaria del tenant). */
  readonly asOfDate: string;
  /**
   * Último mensaje que el cliente envió por `channelId` (ISO 8601); null si nunca escribió por ese
   * canal. Decide la ventana de atención de WhatsApp (`isFreeFormWindowOpen`).
   */
  readonly lastInboundAt: string | null;
}

/** Read model de cobranza: traduce cartera → objetivos de cobro a hoy (zona horaria del tenant). */
export interface DueCreditsReader {
  /** Todos los créditos con saldo vencido/vigente a hoy del tenant (para el cron). */
  listDue(tenantId: string): Promise<CollectionReminderTarget[]>;
  /** Un crédito concreto; null si no hay crédito activo o el cliente no tiene teléfono. */
  findDueCredit(input: {
    tenantId: string;
    creditId: string;
  }): Promise<CollectionReminderTarget | null>;
}

/** Resuelve qué tenants deben enviar AHORA según su hora local configurada (cron horario). */
export interface DueTenantsReader {
  listDueNow(): Promise<string[]>;
}

/**
 * Idempotencia del cobro diario: reserva el envío de un crédito para una fecha. Devuelve `false`
 * si ya estaba reservado (reintentos del cron o doble disparo manual no reenvían el mensaje).
 */
export interface ReminderIdempotencyStore {
  claimDailyReminder(input: {
    tenantId: string;
    creditId: string;
    date: string;
  }): Promise<boolean>;
}

/**
 * Origen del recordatorio: MANUAL (botón en Cartera, sale por el número oficial), CRON (automático)
 * o ASSISTED (la persona lo envía desde SU WhatsApp con el mensaje ya escrito).
 */
export type CollectionReminderTrigger = "MANUAL" | "CRON" | "ASSISTED";

/**
 * Cómo salió por el número oficial: texto libre (dentro de la ventana de 24 h; Telegram siempre)
 * o plantilla aprobada de WhatsApp (fuera de la ventana).
 */
export type ReminderDelivery = "FREE_FORM" | "TEMPLATE";

/** Bitácora append-only del envío de un recordatorio (auditabilidad, §3.7). */
export interface CollectionAuditLog {
  recordReminderSent(input: {
    tenantId: string;
    creditId: string;
    actorId: string | null;
    trigger: CollectionReminderTrigger;
    dueMinor: number;
    currency: string;
    /** Solo envíos por el número oficial. */
    delivery?: ReminderDelivery;
    /** Id del mensaje en el proveedor (plantillas): cruza el aviso de "no entregado" de Meta. */
    messageId?: string | null;
  }): Promise<void>;
}

/** Resultado de un intento de envío (manual o automático): qué pasó, para auditoría/UI. */
export interface SendReminderResult {
  readonly sent: boolean;
  readonly reason?:
    | "NO_ACTIVE_CREDIT"
    | "NOTHING_DUE"
    | "NO_PIX_KEY"
    | "NO_REACHABLE_CHANNEL"
    | "OUTSIDE_SERVICE_WINDOW"
    | "ALREADY_SENT_TODAY";
  readonly phone?: string;
  readonly dueMinor?: number;
  readonly currency?: string;
  /** Texto exacto enviado (para mostrarlo en la UI tras el envío manual). */
  readonly messagePreview?: string;
  /** Canal por el que salió (solo si se envió). */
  readonly channelId?: string;
  /** Texto libre o plantilla aprobada (solo si se envió). */
  readonly delivery?: ReminderDelivery;
}
