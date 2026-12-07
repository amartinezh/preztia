// Cobranza por WhatsApp: reglas PURAS para (1) calcular cuánto debe pagar HOY un cliente
// según su cartera y (2) redactar el recordatorio de cobro con tono amable + invitación PIX.
// No conoce I/O, NestJS, Drizzle ni HTTP: recibe datos ya cargados y devuelve valores.

import { DomainError } from "../../shared/money";
import { remainingMinor, type PortfolioInstallment } from "../portfolio/installment";
import { DEFAULT_CLIENT_LANGUAGE, type ClientLanguage } from "../../conversations/i18n/client-language";
import { clientMessagesFor } from "../../conversations/i18n/client-messages";
import { buildPixCopyPaste } from "../payment/pix-copy-paste";

/**
 * Monto exacto a pagar a una fecha (`asOf`, ISO `YYYY-MM-DD`): la suma del SALDO pendiente de
 * toda cuota cuyo vencimiento ya llegó (vigente de hoy + atrasos) y que no esté saldada. Reusa
 * el invariante `remainingMinor` (abonos ≤ valor), por lo que el resultado nunca es negativo.
 */
export function dailyDueMinor(
  installments: readonly PortfolioInstallment[],
  asOf: string,
): number {
  return installments
    .filter((i) => i.status !== "PAID" && i.dueDate <= asOf)
    .reduce((acc, i) => acc + remainingMinor(i), 0);
}

/** Datos que el caso de uso entrega al redactor del mensaje (ya resueltos por la infraestructura). */
export interface CollectionReminderData {
  /** Nombre de pila del cliente para el saludo. */
  readonly firstName: string;
  /** Cuota a pagar hoy, en unidades menores (entero). Debe ser > 0. */
  readonly dueMinor: number;
  /**
   * Parte de `dueMinor` que venció ANTES de hoy (atraso). 0 u omitido: el cliente va al día y el
   * mensaje habla de "la cuota de hoy"; > 0: dice el total pendiente y cuánto es atraso.
   */
  readonly arrearsMinor?: number;
  /** Moneda ISO 4217 del tenant (ej. "BRL", "COP"). */
  readonly currency: string;
  /** Llave PIX del tenant para recibir la transferencia. */
  readonly pixKey: string;
  /** Titular y ciudad de la cuenta que recibe; con ambos (y en BRL) va el Pix copia e cola. */
  readonly pixReceiver?: PixReceiver | null;
}

/** Titular y ciudad de la cuenta que recibe el PIX (campos obligatorios del BR Code). */
export interface PixReceiver {
  readonly name: string;
  readonly city: string;
}

/** Recordatorio listo para enviar: el texto y, aparte, el código para copiarlo sin nada más. */
export interface CollectionReminder {
  readonly text: string;
  readonly pixCopyPaste: string | null;
}

// El Pix solo cobra en reales: en otra moneda no hay código que ofrecer.
const PIX_CURRENCY = "BRL";

const CURRENCY_SYMBOL: Readonly<Record<string, string>> = {
  BRL: "R$",
  COP: "$",
  USD: "US$",
};

/**
 * Formatea unidades menores a un texto monetario estable (sin `Intl`, determinista para pruebas):
 * miles con punto y centavos con coma (estilo R$ del contexto PIX). Ej.: 123456 BRL → "R$ 1.234,56".
 */
export function formatMoneyMinor(amountMinor: number, currency: string): string {
  if (!Number.isInteger(amountMinor)) {
    throw new DomainError("El monto debe ser entero (unidades menores)");
  }
  const symbol = CURRENCY_SYMBOL[currency] ?? currency;
  const abs = Math.abs(amountMinor);
  const whole = Math.floor(abs / 100);
  const cents = (abs % 100).toString().padStart(2, "0");
  const grouped = whole.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  const sign = amountMinor < 0 ? "-" : "";
  return `${sign}${symbol} ${grouped},${cents}`;
}

/**
 * Redacta el recordatorio de cobro: saludo amable, cuota del día, invitación a pagar por PIX a la
 * llave del tenant y a responder con la FOTO del comprobante en este mismo chat, en el idioma del
 * tenant. Si hay titular y ciudad (y la moneda es BRL) suma el Pix copia e cola con la cuota, que
 * va APARTE para que el cliente lo copie de un toque; la llave sigue en el texto como respaldo.
 * Falla rápido si no hay nada que cobrar (la decisión de no enviar es del caso de uso).
 */
export function buildCollectionReminder(
  data: CollectionReminderData,
  language: ClientLanguage = DEFAULT_CLIENT_LANGUAGE,
): CollectionReminder {
  if (data.dueMinor <= 0) {
    throw new DomainError("No hay cuota por cobrar: no se debe construir un recordatorio");
  }
  const arrearsMinor = data.arrearsMinor ?? 0;
  if (arrearsMinor < 0 || arrearsMinor > data.dueMinor) {
    throw new DomainError("El atraso debe estar entre 0 y el total a cobrar");
  }
  const pixCopyPaste =
    data.pixReceiver && data.currency === PIX_CURRENCY
      ? buildPixCopyPaste({
          pixKey: data.pixKey,
          receiverName: data.pixReceiver.name,
          receiverCity: data.pixReceiver.city,
          amountMinor: data.dueMinor,
        })
      : null;
  const text = clientMessagesFor(language).reminder.collectionReminder({
    firstName: data.firstName,
    amount: formatMoneyMinor(data.dueMinor, data.currency),
    arrears: arrearsMinor > 0 ? formatMoneyMinor(arrearsMinor, data.currency) : null,
    pixKey: data.pixKey,
    withCopyPaste: pixCopyPaste !== null,
  });
  return { text, pixCopyPaste };
}

/**
 * El recordatorio en UN solo texto (envío asistido por wa.me, que no admite dos mensajes): el
 * código, si lo hay, va al final tras una línea en blanco.
 */
export function buildCollectionReminderMessage(
  data: CollectionReminderData,
  language: ClientLanguage = DEFAULT_CLIENT_LANGUAGE,
): string {
  return reminderAsSingleText(buildCollectionReminder(data, language));
}

/** Texto y código juntos, tal como los lee el cliente (vista previa y envío por wa.me). */
export function reminderAsSingleText(reminder: CollectionReminder): string {
  return reminder.pixCopyPaste ? `${reminder.text}\n\n${reminder.pixCopyPaste}` : reminder.text;
}
