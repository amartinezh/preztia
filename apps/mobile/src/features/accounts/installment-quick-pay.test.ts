import { describe, expect, it } from "vitest";
import { amountToCoverThrough } from "./installment-quick-pay";

// Crédito de R$ 1.000 al 20 % en 20 cuotas de R$ 60 (unidades menores).
const QUOTA = 6_000;
const schedule = (paidQuotas: number, partialMinor = 0) =>
  Array.from({ length: 20 }, (_, idx) => {
    const seq = idx + 1;
    const paidMinor = seq <= paidQuotas ? QUOTA : seq === paidQuotas + 1 ? partialMinor : 0;
    return { seq, amountDueMinor: QUOTA, paidMinor };
  });

describe("amountToCoverThrough", () => {
  it("la siguiente cuota pendiente cuesta exactamente una cuota", () => {
    expect(amountToCoverThrough(schedule(3), 4)).toBe(QUOTA);
  });

  it("una cuota más adelante incluye las anteriores sin pagar (el abono cubre la más antigua primero)", () => {
    expect(amountToCoverThrough(schedule(3), 7)).toBe(4 * QUOTA);
  });

  it("descuenta lo ya abonado a una cuota parcial", () => {
    expect(amountToCoverThrough(schedule(11, 3_000), 12)).toBe(3_000);
    expect(amountToCoverThrough(schedule(11, 3_000), 13)).toBe(3_000 + QUOTA);
  });

  it("una cuota ya pagada o inexistente no pide dinero", () => {
    expect(amountToCoverThrough(schedule(3), 2)).toBe(0);
    expect(amountToCoverThrough(schedule(3), 21)).toBe(0);
    expect(amountToCoverThrough(schedule(3), 0)).toBe(0);
  });

  it("la última cuota equivale a todo lo pendiente del crédito (nunca más)", () => {
    const s = schedule(3, 1_000);
    const outstanding = s.reduce((sum, i) => sum + i.amountDueMinor - i.paidMinor, 0);
    expect(amountToCoverThrough(s, 20)).toBe(outstanding);
  });
});
