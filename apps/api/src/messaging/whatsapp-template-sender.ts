import { Injectable } from '@nestjs/common';
import type {
  OutboundRecipient,
  OutboundTemplateSender,
} from '@preztiaos/application';
import {
  channelProviderOf,
  type WhatsappTemplateMessage,
} from '@preztiaos/domain';
import { resolveWhatsappCredentialsByPhone } from '../tenancy/unit-of-work';
import { DEFAULT_GRAPH_VERSION } from '../conversations/text/whatsapp-text-sender';
import { ConversationMessageLog } from '../conversations/conversation-message.log';

// Meta responde en milisegundos; pasado este tiempo el envío se da por fallido (el cron sigue).
const GRAPH_TIMEOUT_MS = 15_000;

/**
 * Adaptador del puerto `OutboundTemplateSender`: envía una plantilla APROBADA por la Graph API de
 * WhatsApp (`type: template`, parámetros posicionales del cuerpo). Falla cerrado: sin token del
 * canal, con un canal que no es de WhatsApp o con una respuesta no-2xx LANZA, para que el envío se
 * cuente como fallido y nunca como hecho. Devuelve el wamid para cruzar el aviso de "no entregado".
 */
@Injectable()
export class WhatsappTemplateSender implements OutboundTemplateSender {
  async sendTemplate(
    to: OutboundRecipient,
    template: WhatsappTemplateMessage,
  ): Promise<{ messageId: string | null }> {
    if (channelProviderOf(to.channelId) !== 'WHATSAPP') {
      throw new Error('Las plantillas solo existen en WhatsApp');
    }
    const creds = await resolveWhatsappCredentialsByPhone(to.channelId);
    if (!creds?.accessToken) {
      throw new Error(
        `Canal ${to.channelId} sin access token: la plantilla ${template.name} NO se envió`,
      );
    }
    const version = creds.graphVersion ?? DEFAULT_GRAPH_VERSION;
    const res = await fetch(
      `https://graph.facebook.com/${version}/${to.channelId}/messages`,
      {
        method: 'POST',
        headers: {
          authorization: `Bearer ${creds.accessToken}`,
          'content-type': 'application/json',
        },
        body: JSON.stringify(templatePayload(to.recipient, template)),
        signal: AbortSignal.timeout(GRAPH_TIMEOUT_MS),
      },
    );
    if (!res.ok) {
      throw new Error(
        `WhatsApp Send API respondió ${res.status} a la plantilla ${template.name}: ${await res.text()}`,
      );
    }
    const body = (await res.json()) as { messages?: Array<{ id?: string }> };
    return { messageId: body.messages?.[0]?.id ?? null };
  }
}

/** Cuerpo de la Graph API para una plantilla con parámetros de texto en el cuerpo. */
export function templatePayload(
  recipient: string,
  template: WhatsappTemplateMessage,
): Record<string, unknown> {
  return {
    messaging_product: 'whatsapp',
    to: recipient,
    type: 'template',
    template: {
      name: template.name,
      language: { code: template.languageCode },
      components: [
        {
          type: 'body',
          parameters: template.bodyParams.map((text) => ({
            type: 'text',
            text,
          })),
        },
      ],
    },
  };
}

/**
 * Decorador: envía la plantilla y registra en el transcript del hilo el texto que lee el cliente
 * (mismo criterio que `LoggingTextSender`; el registro es best-effort).
 */
export class LoggingTemplateSender implements OutboundTemplateSender {
  constructor(
    private readonly inner: OutboundTemplateSender,
    private readonly log: ConversationMessageLog,
  ) {}

  async sendTemplate(
    to: OutboundRecipient,
    template: WhatsappTemplateMessage,
  ): Promise<{ messageId: string | null }> {
    const result = await this.inner.sendTemplate(to, template);
    await this.log.recordOutbound(to, template.text);
    return result;
  }
}
