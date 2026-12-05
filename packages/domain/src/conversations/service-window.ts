// Ventana de atención de WhatsApp: cuándo se le puede escribir un mensaje LIBRE (no plantilla) a un
// cliente. Regla pura: no conoce I/O, NestJS, Drizzle ni HTTP.

import { channelProviderOf } from "./messaging-channel";

const HOURS_PER_WINDOW = 24;
const MILLIS_PER_HOUR = 3_600_000;

/** Duración de la ventana de atención de WhatsApp tras el último mensaje del cliente (24 h). */
export const WHATSAPP_SERVICE_WINDOW_MS = HOURS_PER_WINDOW * MILLIS_PER_HOUR;

/** Lo que la regla necesita saber del cliente y del canal elegido para escribirle. */
export interface FreeFormWindowInput {
  /** Canal por el que se le escribiría (phone_number_id de WhatsApp o `tg:<bot>`). */
  readonly channelId: string;
  /** Último mensaje que el cliente envió a ESE canal; null si nunca le escribió. */
  readonly lastInboundAt: Date | null;
  readonly now: Date;
}

/**
 * ¿Se le puede enviar ahora un mensaje libre al cliente por `channelId`?
 *
 * WhatsApp Cloud API solo entrega texto libre dentro de las 24 h siguientes al último mensaje que
 * el cliente envió a ese número; fuera de ella exige una plantilla aprobada. Meta acepta la
 * petición y reporta el rechazo DESPUÉS (error 131047 en el webhook de estados): sin esta regla el
 * envío parece exitoso y el cliente nunca lo recibe. Telegram no tiene ventana.
 *
 * Invariantes: Telegram → siempre abierta; WhatsApp sin mensaje previo → cerrada; abierta solo si
 * han pasado MENOS de 24 h (a las 24 h exactas ya cerró); un `lastInboundAt` posterior a `now`
 * (relojes desfasados) cuenta como reciente.
 */
export function isFreeFormWindowOpen(input: FreeFormWindowInput): boolean {
  if (channelProviderOf(input.channelId) === "TELEGRAM") return true;
  if (input.lastInboundAt === null) return false;
  return input.now.getTime() - input.lastInboundAt.getTime() < WHATSAPP_SERVICE_WINDOW_MS;
}
