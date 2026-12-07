import { describe, it, expect } from "vitest";
import { DomainError } from "../../shared/money";
import type { PortfolioInstallment } from "../portfolio/installment";
import {
  buildCollectionReminder,
  buildCollectionReminderMessage,
  dailyDueMinor,
  formatMoneyMinor,
} from "./collection-reminder";

function inst(p: Partial<PortfolioInstallment>): PortfolioInstallment {
  return {
    id: p.id ?? "i",
    seq: p.seq ?? 1,
    dueDate: p.dueDate ?? "2026-06-20",
    amountDueMinor: p.amountDueMinor ?? 100000,
    paidMinor: p.paidMinor ?? 0,
    status: p.status ?? "PENDING",
  };
}

describe("dailyDueMinor", () => {
  it("suma el saldo de la cuota vigente de hoy más los atrasos no saldados", () => {
    const installments = [
      inst({ seq: 1, dueDate: "2026-06-18", amountDueMinor: 100000, paidMinor: 0 }), // atraso
      inst({ seq: 2, dueDate: "2026-06-19", amountDueMinor: 100000, paidMinor: 40000 }), // atraso parcial → 60000
      inst({ seq: 3, dueDate: "2026-06-20", amountDueMinor: 100000, paidMinor: 0 }), // hoy
      inst({ seq: 4, dueDate: "2026-06-21", amountDueMinor: 100000, paidMinor: 0 }), // futuro: no cuenta
    ];
    expect(dailyDueMinor(installments, "2026-06-20")).toBe(260000);
  });

  it("ignora las cuotas PAGADAS aunque venzan hoy o antes", () => {
    const installments = [
      inst({ seq: 1, dueDate: "2026-06-19", amountDueMinor: 100000, paidMinor: 100000, status: "PAID" }),
      inst({ seq: 2, dueDate: "2026-06-20", amountDueMinor: 100000, paidMinor: 0 }),
    ];
    expect(dailyDueMinor(installments, "2026-06-20")).toBe(100000);
  });

  it("es 0 cuando todo está al día o saldado", () => {
    const installments = [
      inst({ seq: 1, dueDate: "2026-06-19", amountDueMinor: 100000, paidMinor: 100000, status: "PAID" }),
      inst({ seq: 2, dueDate: "2026-06-25", amountDueMinor: 100000, paidMinor: 0 }),
    ];
    expect(dailyDueMinor(installments, "2026-06-20")).toBe(0);
  });
});

describe("formatMoneyMinor", () => {
  it("formatea BRL con miles y centavos al estilo R$", () => {
    expect(formatMoneyMinor(123456, "BRL")).toBe("R$ 1.234,56");
  });
  it("usa el código ISO cuando no hay símbolo conocido", () => {
    expect(formatMoneyMinor(5000, "ARS")).toBe("ARS 50,00");
  });
  it("rechaza montos no enteros (fallo rápido)", () => {
    expect(() => formatMoneyMinor(10.5, "BRL")).toThrow(DomainError);
  });
});

describe("buildCollectionReminderMessage", () => {
  it("incluye nombre, monto, PIX y la invitación a responder con el comprobante", () => {
    const msg = buildCollectionReminderMessage({
      firstName: "Ana",
      dueMinor: 260000,
      currency: "BRL",
      pixKey: "12345678900",
    });
    expect(msg).toContain("¡Hola Ana!");
    expect(msg).toContain("R$ 2.600,00");
    expect(msg).toContain("PIX");
    expect(msg).toContain("12345678900");
    expect(msg).toContain("comprobante");
  });

  it("falla rápido si no hay cuota por cobrar", () => {
    expect(() =>
      buildCollectionReminderMessage({ firstName: "Ana", dueMinor: 0, currency: "BRL", pixKey: "k" }),
    ).toThrow(DomainError);
  });
});

/**
 * Especificación (Gherkin):
 *   Dado que la empresa configuró el titular y la ciudad de la cuenta que recibe
 *   Cuando se arma el recordatorio en BRL
 *   Entonces el texto avisa que abajo va el Pix copia e cola y el código sale aparte, con la cuota
 *   Y la llave sigue en el texto como respaldo.
 */
describe("buildCollectionReminder", () => {
  const BASE = { firstName: "Ana", dueMinor: 4500, currency: "BRL", pixKey: "ana@pix.com" };
  const RECEIVER = { name: "Ana Souza", city: "Divinopolis" };

  it("con titular y ciudad: código aparte con la cuota y la llave como respaldo", () => {
    const reminder = buildCollectionReminder({ ...BASE, pixReceiver: RECEIVER });

    expect(reminder.text).toContain("Pix copia e cola");
    expect(reminder.text).toContain("ana@pix.com");
    expect(reminder.text).not.toContain("000201");
    expect(reminder.pixCopyPaste).toMatch(/^000201/);
    expect(reminder.pixCopyPaste).toContain("540545.00");
    expect(reminder.pixCopyPaste).toContain("ana@pix.com");
  });

  it("sin titular o ciudad: sin código y sin mencionarlo (como hasta ahora)", () => {
    const reminder = buildCollectionReminder({ ...BASE, pixReceiver: null });

    expect(reminder.pixCopyPaste).toBeNull();
    expect(reminder.text).not.toContain("copia e cola");
  });

  it("en otra moneda no hay Pix: sin código aunque haya titular", () => {
    const reminder = buildCollectionReminder({ ...BASE, currency: "COP", pixReceiver: RECEIVER });
    expect(reminder.pixCopyPaste).toBeNull();
  });

  it("el texto único (envío asistido) lleva el código al final, tras una línea en blanco", () => {
    const reminder = buildCollectionReminder({ ...BASE, pixReceiver: RECEIVER });
    const single = buildCollectionReminderMessage({ ...BASE, pixReceiver: RECEIVER });
    expect(single).toBe(`${reminder.text}\n\n${reminder.pixCopyPaste}`);
  });

  it("en portugués también anuncia el código", () => {
    const reminder = buildCollectionReminder({ ...BASE, pixReceiver: RECEIVER }, "pt-BR");
    expect(reminder.text).toContain("Pix copia e cola");
    expect(reminder.text).toContain("Olá, Ana!");
  });

  it("con atraso no lo llama 'cuota de hoy': da el total y, aparte, cuánto es atraso", () => {
    const pt = buildCollectionReminder({ ...BASE, dueMinor: 13_500, arrearsMinor: 9_000 }, "pt-BR");
    const es = buildCollectionReminder({ ...BASE, dueMinor: 13_500, arrearsMinor: 9_000 }, "es");

    expect(pt.text).toContain("é de R$ 135,00, que inclui R$ 90,00 de parcelas anteriores.");
    expect(pt.text).not.toContain("parcela de hoje");
    expect(es.text).toContain("es de R$ 135,00, que incluye R$ 90,00 de cuotas anteriores.");
  });

  it("al día (sin atraso) conserva 'la cuota de hoy'", () => {
    expect(buildCollectionReminder({ ...BASE, arrearsMinor: 0 }, "pt-BR").text).toContain(
      "Lembramos que sua parcela de hoje é de R$ 45,00.",
    );
  });

  it("falla rápido si el atraso supera el total o es negativo", () => {
    expect(() => buildCollectionReminder({ ...BASE, arrearsMinor: 4_501 })).toThrow();
    expect(() => buildCollectionReminder({ ...BASE, arrearsMinor: -1 })).toThrow();
  });
});

