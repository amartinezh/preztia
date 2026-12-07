// Recordatorio de cobro como PLANTILLA APROBADA de WhatsApp: la única forma de escribirle a un
// cliente fuera de la ventana de 24 h (`isFreeFormWindowOpen`). Regla pura: elige la plantilla y
// arma sus parámetros; no conoce I/O, NestJS ni la Graph API.

import { DomainError } from "../../shared/money";
import type { ClientLanguage } from "../../conversations/i18n/client-language";
import { formatMoneyMinor } from "./collection-reminder";

/** Mensaje de plantilla listo para enviar: nombre, idioma de Meta y parámetros posicionales. */
export interface WhatsappTemplateMessage {
  readonly name: string;
  /** Código de idioma con el que se aprobó en Meta (p. ej. "pt_BR"). */
  readonly languageCode: string;
  /** Parámetros del cuerpo en orden: {{1}}, {{2}}… */
  readonly bodyParams: readonly string[];
  /** El cuerpo tal como lo lee el cliente (transcript del hilo y vista previa). */
  readonly text: string;
}

interface TemplateDefinition {
  readonly name: string;
  readonly languageCode: string;
  readonly body: string;
}

/**
 * Copia EXACTA del cuerpo de las plantillas aprobadas en la WABA de la empresa (categoría Utilidad,
 * aprobadas el 2026-12-04). Meta compone el mensaje con SU copia; esta sirve para el transcript. Si
 * una plantilla se edita en Meta, se actualiza aquí. Un idioma sin plantillas no tiene entrada: el
 * recordatorio fuera de la ventana se omite con motivo (`OUTSIDE_SERVICE_WINDOW`).
 */
const REMINDER_TEMPLATES: Readonly<
  Partial<Record<ClientLanguage, { readonly current: TemplateDefinition; readonly withArrears: TemplateDefinition }>>
> = {
  "pt-BR": {
    current: {
      name: "lembrete_parcela",
      languageCode: "pt_BR",
      body: [
        "Olá, {{1}}!",
        "Lembramos que sua parcela de hoje é de {{2}}.",
        "Você pode pagar por PIX na chave: {{3}}",
        "Depois de pagar, envie a foto do comprovante aqui neste chat. Obrigado!",
      ].join("\n"),
    },
    withArrears: {
      name: "lembrete_parcela_atraso",
      languageCode: "pt_BR",
      body: [
        "Olá, {{1}}! 👋",
        "O valor pendente do seu crédito até hoje é de {{2}}, que inclui {{3}} de parcelas anteriores.",
        "Você pode pagar por PIX na chave: {{4}}",
        "Depois de pagar, envie a foto do comprovante aqui neste chat. Obrigado!",
      ].join("\n"),
    },
  },
};

/** Datos del recordatorio por plantilla (ya resueltos por la infraestructura). */
export interface CollectionReminderTemplateData {
  readonly firstName: string;
  /** Todo lo vencido a hoy y no pagado (cuota de hoy + atrasos), en unidades menores. > 0. */
  readonly dueMinor: number;
  /** La parte de `dueMinor` que venció ANTES de hoy (0 si va al día). */
  readonly arrearsMinor: number;
  readonly currency: string;
  readonly pixKey: string;
}

/** ¿La empresa tiene plantillas de recordatorio aprobadas en el idioma de atención? */
export function hasCollectionReminderTemplate(language: ClientLanguage): boolean {
  return REMINDER_TEMPLATES[language] !== undefined;
}

/**
 * Recordatorio por plantilla: `lembrete_parcela` si va al día (solo la cuota de hoy) o
 * `lembrete_parcela_atraso` si arrastra cuotas anteriores (total y, aparte, cuánto es atraso).
 *
 * Invariantes: 0 ≤ atraso ≤ total y total > 0; tantos parámetros como marcadores tiene el cuerpo;
 * ningún parámetro vacío ni con saltos de línea (Meta rechaza el envío en ambos casos).
 */
export function collectionReminderTemplate(
  data: CollectionReminderTemplateData,
  language: ClientLanguage,
): WhatsappTemplateMessage {
  const templates = REMINDER_TEMPLATES[language];
  if (!templates) {
    throw new DomainError(`No hay plantilla de recordatorio aprobada en ${language}`, "NO_REMINDER_TEMPLATE");
  }
  if (data.dueMinor <= 0) {
    throw new DomainError("No hay cuota por cobrar: no se debe construir un recordatorio");
  }
  if (data.arrearsMinor < 0 || data.arrearsMinor > data.dueMinor) {
    throw new DomainError("El atraso debe estar entre 0 y el total a cobrar");
  }
  const money = (minor: number) => formatMoneyMinor(minor, data.currency);
  const [definition, params] =
    data.arrearsMinor > 0
      ? [templates.withArrears, [data.firstName, money(data.dueMinor), money(data.arrearsMinor), data.pixKey]]
      : [templates.current, [data.firstName, money(data.dueMinor), data.pixKey]];
  const bodyParams = params.map(templateParam);
  return {
    name: definition.name,
    languageCode: definition.languageCode,
    bodyParams,
    text: renderTemplate(definition.body, bodyParams),
  };
}

// Meta no admite parámetros vacíos, con saltos de línea/tabulaciones ni con más de 4 espacios
// seguidos: se colapsa todo espacio a uno solo. Un parámetro que queda vacío falla rápido.
function templateParam(value: string): string {
  const clean = value.replace(/\s+/g, " ").trim();
  if (clean === "") throw new DomainError("Parámetro de plantilla vacío", "EMPTY_TEMPLATE_PARAM");
  return clean;
}

/** Sustituye {{n}} por el parámetro n (base 1); falla si el cuerpo pide uno que no se dio. */
function renderTemplate(body: string, params: readonly string[]): string {
  return body.replace(/\{\{(\d+)\}\}/g, (_, index: string) => {
    const value = params[Number(index) - 1];
    if (value === undefined) throw new DomainError(`Falta el parámetro {{${index}}} de la plantilla`);
    return value;
  });
}
