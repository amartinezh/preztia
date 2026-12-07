import type { DueCreditsReader, ReminderDelivery, SendReminderResult } from "./ports";
import type { SendCollectionReminderHandler } from "./send-collection-reminder";

/** Motivo de un omitido en la corrida: el del caso de uso, o ERROR si el envío lanzó. */
export type ReminderSkipReason = NonNullable<SendReminderResult["reason"]> | "ERROR";

/** Conteo del resultado de una corrida de cobranza de un tenant (para logs/observabilidad). */
export interface TenantReminderRunResult {
  readonly total: number;
  readonly sent: number;
  readonly skipped: number;
  /** Omitidos por motivo (p. ej. cuántos clientes no escribieron en las últimas 24 h). */
  readonly skippedByReason: Readonly<Partial<Record<ReminderSkipReason, number>>>;
  /** Enviados por vía: texto libre (ventana abierta) o plantilla aprobada (fuera de ella). */
  readonly sentByDelivery: Readonly<Partial<Record<ReminderDelivery, number>>>;
}

/**
 * Caso de uso: corre la cobranza automática de UN tenant. Lista los créditos con cuota a hoy y
 * despacha un recordatorio por cada uno reutilizando el envío individual. Es RESILIENTE: el fallo
 * de un cliente (sin teléfono, error de red) no aborta el lote; se cuenta como omitido y continúa.
 * Cada omitido queda contado con su motivo: ningún cliente se pierde en silencio.
 * El cron de infraestructura decide QUÉ tenants corren y CUÁNDO; aquí solo está el QUÉ se hace.
 *
 * Invariantes: total = sent + skipped; skipped = Σ skippedByReason; sent = Σ sentByDelivery.
 */
export class RunTenantCollectionRemindersHandler {
  constructor(
    private readonly dueCredits: DueCreditsReader,
    private readonly reminder: SendCollectionReminderHandler,
  ) {}

  async run(tenantId: string): Promise<TenantReminderRunResult> {
    const targets = await this.dueCredits.listDue(tenantId);
    let sent = 0;
    const skippedByReason: Partial<Record<ReminderSkipReason, number>> = {};
    const sentByDelivery: Partial<Record<ReminderDelivery, number>> = {};
    const skip = (reason: ReminderSkipReason) => {
      skippedByReason[reason] = (skippedByReason[reason] ?? 0) + 1;
    };
    for (const target of targets) {
      try {
        const result = await this.reminder.sendToTarget(tenantId, target);
        if (result.sent) {
          sent += 1;
          const delivery = result.delivery ?? "FREE_FORM";
          sentByDelivery[delivery] = (sentByDelivery[delivery] ?? 0) + 1;
        } else skip(result.reason ?? "ERROR");
      } catch {
        skip("ERROR"); // resiliencia: un fallo individual no detiene el cobro del resto
      }
    }
    return {
      total: targets.length,
      sent,
      skipped: targets.length - sent,
      skippedByReason,
      sentByDelivery,
    };
  }
}
