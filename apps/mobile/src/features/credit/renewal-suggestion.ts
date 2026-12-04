import type { AccountDetail, PaymentPlanView, PlanFrequency } from "@preztiaos/contracts";

type PreviousCredit = Pick<AccountDetail, "principalMinor" | "interestPct" | "installmentsCount" | "frequency">;
type PlanTerms = Pick<PaymentPlanView, "id" | "interestPct" | "installmentsCount" | "frequency" | "isDefault">;

/** Lo que el formulario de un crédito nuevo prellena al renovar a partir del crédito anterior. */
export type RenewalSuggestion =
  /** Un plan activo tiene exactamente los términos del anterior: se elige ese plan. */
  | { readonly kind: "plan"; readonly principalMinor: number; readonly planId: string }
  /** Ningún plan coincide, pero quien otorga puede usar "Personalizado": se copian los términos. */
  | {
      readonly kind: "custom";
      readonly principalMinor: number;
      readonly interestPct: number;
      readonly installmentsCount: number;
      readonly frequency: PlanFrequency;
    }
  /** Ningún plan coincide y "Personalizado" no está permitido: solo se sugiere el capital. */
  | { readonly kind: "principalOnly"; readonly principalMinor: number };

/**
 * Sugerencia para renovar un crédito saldado: el mismo capital y, si se puede, los mismos términos.
 *
 * Invariante (antifraude, ADR #43): nunca propone un interés que el servidor rechazaría. Los términos
 * solo se copian a través de un plan ACTIVO idéntico (interés, cuotas y periodicidad) o, si no lo
 * hay, a "Personalizado" cuando quien otorga tiene permitido usarlo. Entre varios planes idénticos
 * prefiere el plan por defecto del tenant. Es solo una sugerencia: el usuario puede cambiar todo.
 */
export function suggestRenewal(
  previous: PreviousCredit,
  activePlans: readonly PlanTerms[],
  customAllowed: boolean,
): RenewalSuggestion {
  const principalMinor = previous.principalMinor;
  const sameTerms = activePlans.filter(
    (p) =>
      p.interestPct === previous.interestPct &&
      p.installmentsCount === previous.installmentsCount &&
      p.frequency === previous.frequency,
  );
  const plan = sameTerms.find((p) => p.isDefault) ?? sameTerms[0];
  if (plan) return { kind: "plan", principalMinor, planId: plan.id };
  if (customAllowed) {
    return {
      kind: "custom",
      principalMinor,
      interestPct: previous.interestPct,
      installmentsCount: previous.installmentsCount,
      frequency: previous.frequency,
    };
  }
  return { kind: "principalOnly", principalMinor };
}
