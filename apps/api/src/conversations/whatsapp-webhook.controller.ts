import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  Headers,
  HttpCode,
  Logger,
  Post,
  Query,
  Req,
  Res,
} from '@nestjs/common';
import type { RawBodyRequest } from '@nestjs/common';
import type { Request, Response } from 'express';
import { createHash } from 'node:crypto';
import { ProcessInboundMessageHandler } from '@preztiaos/application';
import { whatsappWebhookEvent } from '@preztiaos/contracts';
import { isValidSignature } from './whatsapp-signature';
import {
  toDeliveryFailures,
  toInboundMessages,
} from './whatsapp-message.mapper';
import { ConversationFailureLog } from './conversation-failure.log';
import { DeliveryFailureLog } from '../messaging/delivery-failure.log';
import {
  resolveWhatsappCredentialsByPhone,
  whatsappVerifyTokenHashExists,
} from '../tenancy/unit-of-work';

/**
 * Adaptador de entrada del bounded context Conversations.
 *
 *  GET  /webhooks/whatsapp  → handshake de verificación de Meta (devuelve el challenge).
 *  POST /webhooks/whatsapp  → recibe mensajes, verifica firma, normaliza y enruta.
 */
@Controller('webhooks/whatsapp')
export class WhatsappWebhookController {
  private readonly logger = new Logger(WhatsappWebhookController.name);

  constructor(
    private readonly process: ProcessInboundMessageHandler,
    private readonly failures: ConversationFailureLog,
    private readonly deliveryFailures: DeliveryFailureLog,
  ) {}

  @Get()
  async verify(
    @Query() query: Record<string, string>,
    @Res() res: Response,
  ): Promise<void> {
    const mode = query['hub.mode'];
    const token = query['hub.verify_token'];
    const challenge = query['hub.challenge'];

    if (mode === 'subscribe' && token && (await this.tokenAccepted(token))) {
      res.status(200).send(challenge);
      return;
    }
    throw new ForbiddenException('Verificación de webhook fallida');
  }

  /**
   * El verify token del handshake se acepta si coincide con el de algún canal (comparado por hash
   * SHA-256). La única fuente es la BD (pantalla "WhatsApp de la zona"); el handshake no trae
   * phone_number_id, por eso se comprueba contra el conjunto de canales configurados.
   */
  private async tokenAccepted(token: string): Promise<boolean> {
    const hash = createHash('sha256').update(token).digest('hex');
    return whatsappVerifyTokenHashExists(hash);
  }

  @Post()
  @HttpCode(200)
  async receive(
    @Body() body: unknown,
    @Headers('x-hub-signature-256') signature: string | undefined,
    @Req() req: RawBodyRequest<Request>,
  ): Promise<{ received: boolean }> {
    await this.assertAuthentic(
      req.rawBody,
      signature,
      extractPhoneNumberId(body),
    );

    const parsed = whatsappWebhookEvent.safeParse(body);
    if (!parsed.success) {
      // No es un evento de mensajería que entendamos: respondemos 200 para que
      // Meta no reintente, pero lo dejamos trazado.
      this.logger.warn(
        'Evento de webhook ignorado (no coincide con el esquema)',
      );
      return { received: true };
    }

    const messages = toInboundMessages(parsed.data);
    // Traza de llegada (sin PII: solo el canal y el tipo). Hace visible en los logs que el
    // webhook SÍ llegó, aun cuando todo el procesamiento posterior sea exitoso y silencioso.
    if (messages.length > 0) {
      this.logger.log(
        `Webhook: ${messages.length} mensaje(s) [${messages.map((m) => m.kind).join(', ')}] en canal ${messages[0].channelId}`,
      );
    }
    for (const message of messages) {
      try {
        await this.process.execute(message);
      } catch (err) {
        // Resiliencia: un fallo al procesar un mensaje NO debe escalar a 500, porque Meta
        // reentregaría el webhook en bucle (amplificando el problema y el consumo de IA).
        // Lo registramos y seguimos; respondemos 200 para cortar la reentrega.
        this.logger.error(
          `Error procesando mensaje ${message.id} (canal ${message.channelId})`,
          err instanceof Error ? err.stack : String(err),
        );
        // El log del proceso se rota y nadie de la operación lo lee: el fallo se persiste
        // además en la bitácora del tenant para que la bandeja pueda mostrar QUIÉN se quedó
        // sin terminar la solicitud por un problema nuestro y no por abandono.
        await this.failures.record(message, err);
      }
    }
    await this.recordDeliveryFailures(parsed.data);
    return { received: true };
  }

  /**
   * Avisos de Meta de mensajes NO entregados (p. ej. una plantilla de recordatorio a un número sin
   * WhatsApp): quedan en la bitácora para que el cliente vuelva a "pendiente" con el motivo. Mismo
   * criterio de resiliencia que los mensajes: un fallo se registra y no escala a 500.
   */
  private async recordDeliveryFailures(
    event: Parameters<typeof toDeliveryFailures>[0],
  ): Promise<void> {
    for (const failure of toDeliveryFailures(event)) {
      try {
        await this.deliveryFailures.record(failure);
      } catch (err) {
        this.logger.error(
          `No se pudo registrar el aviso de no entrega ${failure.messageId}`,
          err instanceof Error ? err.stack : String(err),
        );
      }
    }
  }

  /**
   * Rechaza el evento si la firma HMAC no coincide con el App Secret. El secreto se resuelve por el
   * `phone_number_id` del canal (BD, cifrado; se configura en la pantalla "WhatsApp de la zona").
   * Extraer el número del cuerpo aún-no-verificado solo sirve para ELEGIR el secreto: no
   * se actúa sobre el contenido hasta validar la firma.
   *
   * FALLA CERRADO en los tres casos en que no se puede probar la autenticidad: sin
   * `phone_number_id`, sin canal que lo reconozca, o con el canal sin App Secret. Antes se
   * aceptaba el evento "para no perder mensajes durante la configuración inicial", lo que
   * convertía el endpoint en una puerta abierta: cualquiera podía suplantar el teléfono de un
   * deudor, empujar el flujo de originación, inyectar comprobantes de pago falsos y hacer que
   * el número verificado del tenant enviara mensajes a destinos arbitrarios. Es el mismo
   * criterio que ya aplicaban los webhooks de PicPay y Mercado Pago (401 sin secreto).
   */
  private async assertAuthentic(
    rawBody: Buffer | undefined,
    signature: string | undefined,
    phoneNumberId: string | undefined,
  ): Promise<void> {
    const creds = phoneNumberId
      ? await resolveWhatsappCredentialsByPhone(phoneNumberId)
      : null;
    const appSecret = creds?.appSecret;
    if (!appSecret) {
      // Aviso accionable: el canal existe pero le falta el App Secret, o el número no está
      // mapeado. Hasta configurarlo en "WhatsApp de la zona", el canal NO recibe mensajes.
      this.logger.error(
        `Canal ${phoneNumberId ?? 'desconocido'} sin App Secret: no se puede verificar la firma; evento RECHAZADO`,
      );
      throw new ForbiddenException('Canal sin App Secret configurado');
    }
    if (!rawBody || !isValidSignature(rawBody, signature, appSecret)) {
      throw new ForbiddenException('Firma de webhook inválida');
    }
  }
}

/**
 * Extrae el `phone_number_id` del cuerpo del webhook (aún no verificado) para elegir el App Secret
 * del canal. Defensivo: cualquier forma inesperada devuelve `undefined` (cae al secreto de entorno).
 */
function extractPhoneNumberId(body: unknown): string | undefined {
  const firstItem = (v: unknown): unknown =>
    Array.isArray(v) ? (v as unknown[])[0] : undefined;
  const entry = firstItem((body as { entry?: unknown })?.entry);
  const change = firstItem((entry as { changes?: unknown })?.changes);
  const id = (
    change as { value?: { metadata?: { phone_number_id?: unknown } } }
  )?.value?.metadata?.phone_number_id;
  return typeof id === 'string' ? id : undefined;
}
