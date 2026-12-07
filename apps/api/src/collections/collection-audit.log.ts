import { Injectable } from '@nestjs/common';
import { schema } from '@preztiaos/db';
import type {
  CollectionAuditLog,
  CollectionReminderTrigger,
  ReminderDelivery,
} from '@preztiaos/application';
import { withTenantTxFor } from '../tenancy/unit-of-work';

/** Acción de `audit_log` de un recordatorio enviado (oficial o asistido); la lee el read model. */
export const REMINDER_AUDIT_ACTION = 'SEND collection-reminder';

/**
 * Adaptador del puerto CollectionAuditLog: registra el envío de cada recordatorio en `audit_log`
 * (append-only; la migración revoca UPDATE/DELETE al rol `app`). Deja trazabilidad de quién/qué/
 * cuándo: el actor (manual o asistido) o `null` (cron), el origen (`trigger`), el crédito afectado
 * y el monto cobrado, sin PII.
 */
@Injectable()
export class CollectionAuditLogAdapter implements CollectionAuditLog {
  async recordReminderSent(input: {
    tenantId: string;
    creditId: string;
    actorId: string | null;
    trigger: CollectionReminderTrigger;
    dueMinor: number;
    currency: string;
    delivery?: ReminderDelivery;
    messageId?: string | null;
  }): Promise<void> {
    await withTenantTxFor(input.tenantId, async (tx) => {
      await tx.insert(schema.auditLog).values({
        tenantId: input.tenantId,
        actorId: input.actorId,
        action: REMINDER_AUDIT_ACTION,
        entity: 'collection-reminder',
        entityId: input.creditId,
        payload: {
          trigger: input.trigger,
          dueMinor: input.dueMinor,
          currency: input.currency,
          // Vía y wamid: el read model cruza el wamid con los avisos de "no entregado" de Meta.
          ...(input.delivery ? { delivery: input.delivery } : {}),
          ...(input.messageId ? { messageId: input.messageId } : {}),
        },
      });
    });
  }
}
