import type { AccountDetail } from "@preztiaos/contracts";

type ScheduleInstallment = Pick<AccountDetail["installments"][number], "seq" | "amountDueMinor" | "paidMinor">;

/**
 * Cuánto falta pagar para dejar cubierta la cuota `seq` (inclusive), en unidades menores.
 *
 * El servidor aplica cada abono a la cuota pendiente MÁS ANTIGUA primero: tocar la cuota 7 con la 5
 * y la 6 sin pagar exige cubrir también esas dos. Por eso es la suma de lo pendiente de todas las
 * cuotas hasta `seq`, no solo el valor de esa cuota.
 *
 * Invariantes: devuelve un entero ≥ 0; 0 si la cuota ya está cubierta o no existe; nunca supera
 * lo pendiente del crédito (Σ de lo que falta en todas las cuotas).
 */
export function amountToCoverThrough(installments: readonly ScheduleInstallment[], seq: number): number {
  if (!installments.some((i) => i.seq === seq)) return 0;
  return installments
    .filter((i) => i.seq <= seq)
    .reduce((sum, i) => sum + Math.max(0, i.amountDueMinor - i.paidMinor), 0);
}
