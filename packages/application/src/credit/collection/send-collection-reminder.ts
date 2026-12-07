import {
  buildCollectionReminder,
  collectionReminderTemplate,
  ConflictError,
  hasCollectionReminderTemplate,
  reminderAsSingleText,
  type ClientLanguage,
} from "@preztiaos/domain";
import type {
  ClientLanguageResolver,
  OutboundRecipient,
  OutboundTemplateSender,
  OutboundTextSender,
} from "../../conversations/text/ports";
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
 *
 * Dentro de la ventana de 24 h de WhatsApp (o por Telegram) sale el texto libre con el Pix copia
 * e cola aparte; fuera de ella, la plantilla aprobada (sin el código: Meta no deja agregar un
 * mensaje libre hasta que el cliente responda). La regla la decide `reminderReadiness`.
 */
export class SendCollectionReminderHandler {
  constructor(
    private readonly dueCredits: DueCreditsReader,
    private readonly sender: OutboundTextSender,
    private readonly idempotency: ReminderIdempotencyStore,
    private readonly audit: CollectionAuditLog,
    private readonly languages: ClientLanguageResolver,
    private readonly templates: OutboundTemplateSender,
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
    // 24 h de WhatsApp sin plantilla, que Meta rechazaría después en silencio) no consume la
    // idempotencia.
    const language = await this.languages.byTenant(tenantId);
    const readiness = reminderReadiness(target, this.now(), {
      templateAvailable: hasCollectionReminderTemplate(language),
    });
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

    const recipient = { channelId: readiness.channelId, recipient: target.phone };
    const sent =
      readiness.delivery === "TEMPLATE"
        ? await this.sendTemplate(recipient, target, readiness.pixKey, language)
        : await this.sendFreeForm(recipient, target, readiness.pixKey, language);
    await this.audit.recordReminderSent({
      tenantId,
      creditId: target.creditId,
      actorId,
      trigger,
      dueMinor: target.dueMinor,
      currency: target.currency,
      delivery: readiness.delivery,
      messageId: sent.messageId,
    });
    return {
      sent: true,
      messagePreview: sent.preview,
      channelId: readiness.channelId,
      delivery: readiness.delivery,
      ...summary,
    };
  }

  /** Texto libre (ventana abierta o Telegram): el recordatorio y, aparte, el Pix copia e cola. */
  private async sendFreeForm(
    recipient: OutboundRecipient,
    target: CollectionReminderTarget,
    pixKey: string,
    language: ClientLanguage,
  ): Promise<{ preview: string; messageId: null }> {
    const reminder = buildCollectionReminder(
      {
        firstName: target.firstName,
        dueMinor: target.dueMinor,
        arrearsMinor: target.arrearsMinor,
        currency: target.currency,
        pixKey,
        pixReceiver: target.pixReceiver,
      },
      language,
    );
    await this.sender.sendText(recipient, reminder.text);
    // El código va SOLO en su propio mensaje: así el cliente lo copia de un toque y lo pega en su
    // banco, que rechaza el código si arrastra el resto del texto.
    if (reminder.pixCopyPaste) await this.sender.sendText(recipient, reminder.pixCopyPaste);
    return { preview: reminderAsSingleText(reminder), messageId: null };
  }

  /** Plantilla aprobada (WhatsApp fuera de la ventana de 24 h). */
  private async sendTemplate(
    recipient: OutboundRecipient,
    target: CollectionReminderTarget,
    pixKey: string,
    language: ClientLanguage,
  ): Promise<{ preview: string; messageId: string | null }> {
    const template = collectionReminderTemplate(
      {
        firstName: target.firstName,
        dueMinor: target.dueMinor,
        arrearsMinor: target.arrearsMinor,
        currency: target.currency,
        pixKey,
      },
      language,
    );
    const { messageId } = await this.templates.sendTemplate(recipient, template);
    return { preview: template.text, messageId };
  }
}
