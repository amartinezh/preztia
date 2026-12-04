import { describe, expect, it } from "vitest";
import { suggestRenewal } from "./renewal-suggestion";

// Crédito anterior típico de la cartera: R$ 600 en 20 cuotas diarias al 20 % (base-mil 200).
const previous = { principalMinor: 60_000, interestPct: 200, installmentsCount: 20, frequency: "DAILY" as const };

const plan = (id: string, overrides: Partial<{ interestPct: number; installmentsCount: number; isDefault: boolean }> = {}) => ({
  id,
  interestPct: 200,
  installmentsCount: 20,
  frequency: "DAILY" as const,
  isDefault: false,
  ...overrides,
});

describe("suggestRenewal", () => {
  it("elige el plan activo con exactamente los mismos términos y repite el capital", () => {
    const plans = [plan("otro", { installmentsCount: 30 }), plan("igual")];
    expect(suggestRenewal(previous, plans, false)).toEqual({ kind: "plan", principalMinor: 60_000, planId: "igual" });
  });

  it("entre varios planes idénticos prefiere el plan por defecto del tenant", () => {
    const plans = [plan("a"), plan("defecto", { isDefault: true }), plan("b")];
    expect(suggestRenewal(previous, plans, true)).toMatchObject({ kind: "plan", planId: "defecto" });
  });

  it("un plan con distinto interés NO coincide (nunca cambia el interés en silencio)", () => {
    const plans = [plan("caro", { interestPct: 250, isDefault: true })];
    expect(suggestRenewal(previous, plans, false)).toEqual({ kind: "principalOnly", principalMinor: 60_000 });
  });

  it("sin plan idéntico y con 'Personalizado' permitido copia los términos del anterior", () => {
    expect(suggestRenewal(previous, [plan("x", { installmentsCount: 24 })], true)).toEqual({
      kind: "custom",
      principalMinor: 60_000,
      interestPct: 200,
      installmentsCount: 20,
      frequency: "DAILY",
    });
  });

  it("sin planes activos ni 'Personalizado' solo sugiere el capital", () => {
    expect(suggestRenewal(previous, [], false)).toEqual({ kind: "principalOnly", principalMinor: 60_000 });
  });
});
