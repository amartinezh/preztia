import { describe, expect, it } from "vitest";
import { collectionReminderTemplate, hasCollectionReminderTemplate } from "./collection-reminder-template";

const base = { firstName: "Amanda", dueMinor: 4_000, arrearsMinor: 0, currency: "BRL", pixKey: "pix@empresa.com.br" };
const placeholders = (text: string) => new Set(text.match(/\{\{\d+\}\}/g) ?? []).size;

describe("collectionReminderTemplate", () => {
  it("al día: lembrete_parcela con nombre, cuota de hoy y llave (3 parámetros)", () => {
    const message = collectionReminderTemplate(base, "pt-BR");

    expect(message).toMatchObject({
      name: "lembrete_parcela",
      languageCode: "pt_BR",
      bodyParams: ["Amanda", "R$ 40,00", "pix@empresa.com.br"],
    });
    expect(message.text).toBe(
      [
        "Olá, Amanda!",
        "Lembramos que sua parcela de hoje é de R$ 40,00.",
        "Você pode pagar por PIX na chave: pix@empresa.com.br",
        "Depois de pagar, envie a foto do comprovante aqui neste chat. Obrigado!",
      ].join("\n"),
    );
  });

  it("con atraso: lembrete_parcela_atraso con el total y, aparte, lo atrasado (4 parámetros)", () => {
    const message = collectionReminderTemplate({ ...base, dueMinor: 18_000, arrearsMinor: 12_000 }, "pt-BR");

    expect(message.name).toBe("lembrete_parcela_atraso");
    expect(message.bodyParams).toEqual(["Amanda", "R$ 180,00", "R$ 120,00", "pix@empresa.com.br"]);
    expect(message.text).toContain("é de R$ 180,00, que inclui R$ 120,00 de parcelas anteriores.");
  });

  it("solo atraso (día sin cuota nueva) sigue siendo la plantilla de atraso", () => {
    const message = collectionReminderTemplate({ ...base, dueMinor: 8_000, arrearsMinor: 8_000 }, "pt-BR");

    expect(message.name).toBe("lembrete_parcela_atraso");
  });

  it("el texto renderizado no deja marcadores sin reemplazar", () => {
    for (const arrearsMinor of [0, 1_000]) {
      const message = collectionReminderTemplate({ ...base, arrearsMinor }, "pt-BR");
      expect(placeholders(message.text)).toBe(0);
    }
  });

  it("limpia los parámetros: Meta rechaza saltos de línea y espacios repetidos", () => {
    const message = collectionReminderTemplate({ ...base, firstName: "  Maria\n da   Penha " }, "pt-BR");

    expect(message.bodyParams[0]).toBe("Maria da Penha");
  });

  it("falla rápido ante datos imposibles (nada que cobrar, atraso mayor al total, nombre vacío)", () => {
    expect(() => collectionReminderTemplate({ ...base, dueMinor: 0 }, "pt-BR")).toThrow();
    expect(() => collectionReminderTemplate({ ...base, arrearsMinor: 5_000 }, "pt-BR")).toThrow();
    expect(() => collectionReminderTemplate({ ...base, arrearsMinor: -1 }, "pt-BR")).toThrow();
    expect(() => collectionReminderTemplate({ ...base, firstName: " \n " }, "pt-BR")).toThrow();
  });

  it("sin plantillas aprobadas en el idioma: lo informa y falla si se pide igual", () => {
    expect(hasCollectionReminderTemplate("pt-BR")).toBe(true);
    expect(hasCollectionReminderTemplate("es")).toBe(false);
    expect(() => collectionReminderTemplate(base, "es")).toThrow();
  });
});
