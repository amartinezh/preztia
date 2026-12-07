import { isFreeFormWindowOpen } from "@preztiaos/domain";
import type { CollectionReminderTarget, ReminderDelivery } from "./ports";

/** Por qué el número oficial NO puede enviar hoy el recordatorio de un crédito. */
export type ReminderBlock =
  | "NOTHING_DUE"
  | "NO_PIX_KEY"
  | "NO_REACHABLE_CHANNEL"
  | "OUTSIDE_SERVICE_WINDOW";

/** Resultado de evaluar si el recordatorio puede salir por el número oficial, y cómo (o por qué no). */
export type ReminderReadiness =
  | {
      readonly ready: true;
      readonly channelId: string;
      readonly pixKey: string;
      readonly delivery: ReminderDelivery;
    }
  | { readonly ready: false; readonly reason: ReminderBlock };

/**
 * ¿Puede salir AHORA el recordatorio de `target` por el canal oficial, y cómo? Evalúa, en orden, lo
 * que haría fallar el envío: nada por cobrar, sin llave PIX y sin canal alcanzable. Después, la
 * ventana de 24 h de WhatsApp (`isFreeFormWindowOpen`): abierta (o Telegram) → texto libre;
 * cerrada → plantilla aprobada si la empresa la tiene en su idioma de atención; si no, se omite.
 *
 * Es la ÚNICA definición de "enviable": la usan el envío (manual y automático) y la lista del envío
 * asistido, que muestra el mismo motivo. Ningún bloqueo consume la idempotencia del día: se evalúa
 * antes de reservarla.
 */
export function reminderReadiness(
  target: CollectionReminderTarget,
  now: Date,
  options: { readonly templateAvailable: boolean },
): ReminderReadiness {
  if (target.dueMinor <= 0) return { ready: false, reason: "NOTHING_DUE" };
  if (!target.pixKey) return { ready: false, reason: "NO_PIX_KEY" };
  if (!target.channelId) return { ready: false, reason: "NO_REACHABLE_CHANNEL" };
  const ready = { ready: true as const, channelId: target.channelId, pixKey: target.pixKey };
  const lastInboundAt = target.lastInboundAt ? new Date(target.lastInboundAt) : null;
  if (isFreeFormWindowOpen({ channelId: target.channelId, lastInboundAt, now })) {
    return { ...ready, delivery: "FREE_FORM" };
  }
  if (options.templateAvailable) return { ...ready, delivery: "TEMPLATE" };
  return { ready: false, reason: "OUTSIDE_SERVICE_WINDOW" };
}
