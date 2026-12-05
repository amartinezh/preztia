const WHATSAPP_CHAT_BASE = "https://wa.me";

/**
 * Enlace universal de WhatsApp al chat de `phone` con `message` ya escrito. Abre la app en el
 * teléfono y WhatsApp Web/Escritorio en el computador; la persona solo pulsa "Enviar".
 *
 * Invariantes: el número viaja solo con dígitos (wa.me no acepta '+', espacios ni guiones) y el
 * texto va codificado completo (saltos de línea, emojis y el *negrita* de WhatsApp intactos).
 * Falla rápido sin dígitos: un enlace a un chat vacío abriría WhatsApp sin destinatario.
 */
export function whatsappChatUrl(phone: string, message: string): string {
  const digits = phone.replace(/\D/g, "");
  if (digits.length === 0) throw new Error("El teléfono del cliente no tiene dígitos");
  return `${WHATSAPP_CHAT_BASE}/${digits}?text=${encodeURIComponent(message)}`;
}
