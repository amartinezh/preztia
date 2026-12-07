import { z } from 'zod';
import { InboundMessage, MediaRef } from '@preztiaos/domain';
import { WhatsappMessage, WhatsappWebhookEvent } from '@preztiaos/contracts';
import type { DeliveryFailure } from '../messaging/delivery-failure.log';

// Aviso de estado `failed` de Meta (webhook de estados). Se valida APARTE y de forma tolerante: un
// aviso con otra forma (sent/delivered/read o un campo nuevo) se descarta sin afectar a los
// mensajes entrantes del mismo evento.
const failedStatus = z
  .object({
    id: z.string().min(1),
    status: z.literal('failed'),
    errors: z
      .array(
        z
          .object({ code: z.number().optional(), title: z.string().optional() })
          .passthrough(),
      )
      .optional(),
  })
  .passthrough();

/**
 * Avisos de mensajes NO entregados del evento, sin PII: el canal, el wamid y el motivo de Meta
 * (nunca el teléfono del cliente, que viene en `recipient_id`).
 */
export function toDeliveryFailures(
  event: WhatsappWebhookEvent,
): DeliveryFailure[] {
  const result: DeliveryFailure[] = [];
  for (const entry of event.entry) {
    for (const change of entry.changes) {
      const channelId = change.value.metadata.phone_number_id;
      for (const raw of change.value.statuses ?? []) {
        const parsed = failedStatus.safeParse(raw);
        if (!parsed.success) continue;
        const error = parsed.data.errors?.[0];
        result.push({
          channelId,
          messageId: parsed.data.id,
          code: error?.code ?? null,
          title: error?.title ?? null,
        });
      }
    }
  }
  return result;
}

/**
 * Adaptador de normalización: traduce el payload de WhatsApp Cloud API a la
 * unión discriminada del dominio. Los tipos de mensaje no soportados se omiten
 * (el webhook igualmente responde 200 para que Meta no reintente).
 */
export function toInboundMessages(
  event: WhatsappWebhookEvent,
): InboundMessage[] {
  const result: InboundMessage[] = [];

  for (const entry of event.entry) {
    for (const change of entry.changes) {
      const channelId = change.value.metadata.phone_number_id;
      for (const message of change.value.messages ?? []) {
        const normalized = normalize(message, channelId);
        if (normalized) result.push(normalized);
      }
    }
  }

  return result;
}

function normalize(
  message: WhatsappMessage,
  channelId: string,
): InboundMessage | null {
  const base = {
    id: message.id,
    from: message.from,
    channelId,
    receivedAt: new Date(Number(message.timestamp) * 1000),
  };

  switch (message.type) {
    case 'text':
      return message.text
        ? { ...base, kind: 'text', body: message.text.body }
        : null;

    case 'audio':
      return message.audio
        ? {
            ...base,
            kind: 'audio',
            media: toMediaRef(message.audio),
            voice: message.audio.voice ?? false,
          }
        : null;

    case 'image':
      return message.image
        ? {
            ...base,
            kind: 'image',
            media: toMediaRef(message.image),
            ...(message.image.caption !== undefined
              ? { caption: message.image.caption }
              : {}),
          }
        : null;

    case 'document':
      return message.document
        ? {
            ...base,
            kind: 'document',
            media: toMediaRef(message.document),
            ...(message.document.filename !== undefined
              ? { filename: message.document.filename }
              : {}),
          }
        : null;

    case 'location':
      return message.location
        ? {
            ...base,
            kind: 'location',
            latitude: message.location.latitude,
            longitude: message.location.longitude,
          }
        : null;

    default:
      return null; // stickers, contactos, etc.: aún no soportados
  }
}

function toMediaRef(media: {
  id: string;
  mime_type: string;
  sha256?: string;
}): MediaRef {
  return {
    mediaId: media.id,
    mimeType: media.mime_type,
    ...(media.sha256 !== undefined ? { sha256: media.sha256 } : {}),
  };
}
