import { Injectable, Logger } from '@nestjs/common';
import { schema } from '@preztiaos/db';
import {
  resolveTenantByWhatsappPhone,
  withTenantTxFor,
} from '../tenancy/unit-of-work';

/** Acción de `audit_log` de un mensaje que Meta reportó como NO entregado (webhook de estados). */
export const DELIVERY_FAILURE_ACTION = 'FAIL whatsapp-delivery';

/** Un aviso `failed` del webhook de estados, sin PII (no lleva el teléfono del cliente). */
export interface DeliveryFailure {
  /** phone_number_id del número que envió. */
  readonly channelId: string;
  /** wamid del mensaje que no se entregó. */
  readonly messageId: string;
  readonly code: number | null;
  readonly title: string | null;
}

/**
 * Bitácora de mensajes NO entregados: Meta acepta el envío y avisa DESPUÉS, por el webhook de
 * estados, que no llegó (número sin WhatsApp, plantilla pausada, ventana cerrada…). Se guarda en
 * `audit_log` (append-only) con el wamid como entidad: el read model de cobranza lo cruza con el
 * recordatorio enviado y lo devuelve a "pendiente" con el motivo, para que alguien lo cubra.
 */
@Injectable()
export class DeliveryFailureLog {
  private readonly logger = new Logger('WhatsApp:Status');

  async record(failure: DeliveryFailure): Promise<void> {
    const tenantId = await resolveTenantByWhatsappPhone(failure.channelId);
    if (!tenantId) {
      this.logger.warn(
        `Aviso de no entrega del canal ${failure.channelId} sin tenant: ignorado`,
      );
      return;
    }
    await withTenantTxFor(tenantId, async (tx) => {
      await tx.insert(schema.auditLog).values({
        tenantId,
        actorId: null,
        action: DELIVERY_FAILURE_ACTION,
        entity: 'whatsapp-message',
        entityId: failure.messageId,
        payload: {
          channelId: failure.channelId,
          code: failure.code,
          title: failure.title,
        },
      });
    });
    this.logger.warn(
      `Meta NO entregó el mensaje ${failure.messageId} (canal ${failure.channelId}): ${failure.code ?? '?'} ${failure.title ?? ''}`,
    );
  }
}
