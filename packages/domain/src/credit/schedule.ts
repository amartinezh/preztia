import { DomainError, Money } from "../shared/money";
import { addDays } from "../shared/business-time";
import { EVERY_DAY_CALENDAR, nextCollectionDay, type CollectionCalendar } from "./collection-calendar";

export interface Installment { seq: number; amountDueMinor: number; }

/** Periodicidad de cobro de las cuotas (espejo del enum `frequency` de BD). */
export type ScheduleFrequency = "DAILY" | "WEEKLY" | "BIWEEKLY" | "MONTHLY";

/** Periodicidad cuando no se indica: el gota a gota cobra a diario. Única fuente para otorgar y cotizar. */
export const DEFAULT_SCHEDULE_FREQUENCY: ScheduleFrequency = "DAILY";

export function buildSchedule(principal: Money, interestPctBaseThousand: number, n: number): Installment[] {
  const total = principal.applyInterest(interestPctBaseThousand);
  const base = Math.floor(total.amountMinor / n);
  const out: Installment[] = [];
  let acc = 0;
  for (let seq = 1; seq <= n; seq++) {
    const amount = seq === n ? total.amountMinor - acc : base; // ajuste de redondeo en la última
    acc += amount;
    out.push({ seq, amountDueMinor: amount });
  }
  return out; // suma exacta = total
}

const DAYS_PER_WEEK = 7;
const DAYS_PER_BIWEEK = 14;

/**
 * Fechas de vencimiento de las cuotas (ISO `YYYY-MM-DD`), una por cuota, a
 * partir del día siguiente al desembolso según la periodicidad. Aritmética en
 * UTC para que el resultado no dependa de la zona horaria del servidor.
 *
 * Calendario de cobro: ninguna cuota vence en un día sin cobro (domingo, feriado). La cuota DIARIA
 * vence el siguiente día de cobro tras la anterior; las demás periodicidades conservan su fecha
 * nominal y, si cae en un día sin cobro, pasan al siguiente día de cobro.
 */
export function scheduleDueDates(
  startDate: string,
  frequency: ScheduleFrequency,
  n: number,
  calendar: CollectionCalendar = EVERY_DAY_CALENDAR,
): string[] {
  if (n <= 0) throw new DomainError("El número de cuotas debe ser positivo");
  const start = new Date(`${startDate}T00:00:00Z`);
  if (Number.isNaN(start.getTime())) throw new DomainError("Fecha de inicio inválida");

  const out: string[] = [];
  let previous = startDate;
  for (let seq = 1; seq <= n; seq++) {
    const due = new Date(start);
    if (frequency === "MONTHLY") due.setUTCMonth(due.getUTCMonth() + seq);
    else if (frequency === "WEEKLY") due.setUTCDate(due.getUTCDate() + seq * DAYS_PER_WEEK);
    else if (frequency === "BIWEEKLY") due.setUTCDate(due.getUTCDate() + seq * DAYS_PER_BIWEEK);
    const nominal = frequency === "DAILY" ? addDays(previous, 1) : due.toISOString().slice(0, 10);
    previous = nextCollectionDay(nominal, calendar);
    out.push(previous);
  }
  return out;
}
