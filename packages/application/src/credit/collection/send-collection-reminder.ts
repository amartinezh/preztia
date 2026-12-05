import { buildCollectionReminder, ConflictError, reminderAsSingleText } from "@preztiaos/domain";
import type { ClientLanguageResolver, OutboundTextSender } from "../../conversations/text/ports";
import type {
  CollectionAuditLog,
  CollectionReminderTarget,
  CollectionReminderTrigger,
  DueCreditsReader,
  ReminderIdempotencyStore,
  SendReminderResult,
} from "./ports";
import { reminderReadiness } from "./reminder-readiness";

/**
 * Caso de uso: envía UN recordatorio de cobro por el canal alcanzable del cliente (WhatsApp o
 * Telegram). Orquesta el read model de cartera, la idempotencia del día, el redactor de dominio,
 * el envío saliente (que además registra el mensaje en el transcript) y la auditoría. No calcula
 * reglas ni arma SQL: delega en cada puerto.
 *
 * Es el corazón común del envío MANUAL (un crédito, desde la UI de Cartera) y del AUTOMÁTICO
 * (cada objetivo del cron). La idempotencia garantiza un solo recordatorio por crédito y día.
 */
export class SendCollectionReminderHandler {
  constructor(
    private readonly dueCredits: DueCreditsReader,
    private readonly sender: OutboundTextSender,
    private readonly idempotency: ReminderIdempotencyStore,
    private readonly audit: CollectionAuditLog,
    private readonly languages: ClientLanguageResolver,
    // Reloj inyectable: la ventana de 24 h de WhatsApp depende de "ahora" (pruebas deterministas).
    private readonly now: () => Date = () => new Date(),
  ) {}

  /** Envío MANUAL desde la vista de Cartera: resuelve el crédito y despacha. */
  async sendForCredit(input: {
    tenantId: string;
    creditId: string;
    actorId: string | null;
  }): Promise<SendReminderResult> {
    const target = await this.dueCredits.findDueCredit({
      tenantId: input.tenantId,
      creditId: input.creditId,
    });
    if (!target) return { sent: false, reason: "NO_ACTIVE_CREDIT" };
    return this.dispatch(input.tenantId, target, "MANUAL", input.actorId);
  }

  /** Envío AUTOMÁTICO: el objetivo ya viene resuelto por el read model del cron. */
  async sendToTarget(
    tenantId: string,
    target: CollectionReminderTarget,
  ): Promise<SendReminderResult> {
    return this.dispatch(tenantId, target, "CRON", null);
  }

  private async dispatch(
    tenantId: string,
    target: CollectionReminderTarget,
    trigger: CollectionReminderTrigger,
    actorId: string | null,
  ): Promise<SendReminderResult> {
    const summary = {
      phone: target.phone,
      dueMinor: target.dueMinor,
      currency: target.currency,
    };
    // Antes de reservar el día: un envío imposible (sin PIX, sin canal o fuera de la ventana de
    // 24 h de WhatsApp, que Meta rechazaría después en silencio) no consume la idempotencia.
    const readiness = reminderReadiness(target, this.now());
    if (!readiness.ready) {
      // El envío manual reporta la falta de PIX (409); el cron solo lo omite y sigue con el resto.
      if (readiness.reason === "NO_PIX_KEY" && trigger === "MANUAL") {
        throw new ConflictError("El tenant no tiene configurada una llave PIX para cobrar");
      }
      return { sent: false, reason: readiness.reason, ...summary };
    }

    const claimed = await this.idempotency.claimDailyReminder({
      tenantId,
      creditId: target.creditId,
      date: target.asOfDate,
    });
    if (!claimed) return { sent: false, reason: "ALREADY_SENT_TODAY", ...summary };

    const reminder = buildCollectionReminder(
      {
        firstName: target.firstName,
        dueMinor: target.dueMinor,
        currency: target.currency,
        pixKey: readiness.pixKey,
        pixReceiver: target.pixReceiver,
      },
      await this.languages.byTenant(tenantId),
    );
    const recipient = { channelId: readiness.channelId, recipient: target.phone };
    await this.sender.sendText(recipient, reminder.text);
    // El código va SOLO en su propio mensaje: así el cliente lo copia de un toque y lo pega en su
    // banco, que rechaza el código si arrastra el resto del texto.
    if (reminder.pixCopyPaste) await this.sender.sendText(recipient, reminder.pixCopyPaste);
    await this.audit.recordReminderSent({
      tenantId,
      creditId: target.creditId,
      actorId,
      trigger,
      dueMinor: target.dueMinor,
      currency: target.currency,
    });
    return { sent: true, messagePreview: reminderAsSingleText(reminder), channelId: readiness.channelId, ...summary };
  }
}
