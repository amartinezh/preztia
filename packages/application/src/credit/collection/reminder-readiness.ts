import { isFreeFormWindowOpen } from "@preztiaos/domain";
import type { CollectionReminderTarget } from "./ports";

/** Por qué el número oficial NO puede enviar hoy el recordatorio de un crédito. */
export type ReminderBlock =
  | "NOTHING_DUE"
  | "NO_PIX_KEY"
  | "NO_REACHABLE_CHANNEL"
  | "OUTSIDE_SERVICE_WINDOW";

/** Resultado de evaluar si el recordatorio puede salir por el número oficial (o por qué no). */
export type ReminderReadiness =
  | { readonly ready: true; readonly channelId: string; readonly pixKey: string }
  | { readonly ready: false; readonly reason: ReminderBlock };

/**
 * ¿Puede salir AHORA el recordatorio de `target` por el canal oficial? Evalúa, en orden, lo que
 * haría fallar el envío: nada por cobrar, sin llave PIX, sin canal alcanzable y, en WhatsApp,
 * fuera de la ventana de 24 h (`isFreeFormWindowOpen`). Es la ÚNICA definición de "enviable": la
 * usan el envío (manual y automático) y la lista del envío asistido, que muestra el mismo motivo.
 * Ningún bloqueo consume la idempotencia del día: se evalúa antes de reservarla.
 */
export function reminderReadiness(target: CollectionReminderTarget, now: Date): ReminderReadiness {
  if (target.dueMinor <= 0) return { ready: false, reason: "NOTHING_DUE" };
  if (!target.pixKey) return { ready: false, reason: "NO_PIX_KEY" };
  if (!target.channelId) return { ready: false, reason: "NO_REACHABLE_CHANNEL" };
  const lastInboundAt = target.lastInboundAt ? new Date(target.lastInboundAt) : null;
  if (!isFreeFormWindowOpen({ channelId: target.channelId, lastInboundAt, now })) {
    return { ready: false, reason: "OUTSIDE_SERVICE_WINDOW" };
  }
  return { ready: true, channelId: target.channelId, pixKey: target.pixKey };
}
