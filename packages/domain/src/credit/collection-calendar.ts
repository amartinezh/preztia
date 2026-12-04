import { DomainError } from "../shared/money";
import { addDays } from "../shared/business-time";

// CALENDARIO DE COBRO de la empresa: qué días se cobra cuota (regla pura, sin I/O).
//
// En el cobro diario de campo no se cobra el domingo ni los feriados nacionales: ese día no vence
// ninguna cuota. El cronograma salta esos días; un pago recibido en un día sin cobro se registra
// igual (es dinero real), solo que ninguna cuota vence ese día.
//
// Invariantes (probadas):
// - un día sin cobro nunca es vencimiento de una cuota;
// - `nextCollectionDay` devuelve el mismo día si ya es de cobro y nunca retrocede;
// - el calendario "todos los días" conserva el comportamiento histórico (días corridos).

/** Catálogos de feriados nacionales soportados. */
export const HOLIDAY_CALENDARS = ["NONE", "BR"] as const;
export type HolidayCalendar = (typeof HOLIDAY_CALENDARS)[number];

export interface CollectionCalendar {
  /** ¿El domingo es día sin cobro? */
  readonly skipSundays: boolean;
  /** Feriados nacionales que no son día de cobro (`NONE` = ninguno). */
  readonly holidays: HolidayCalendar;
}

/** Se cobra todos los días (comportamiento histórico del cronograma diario). */
export const EVERY_DAY_CALENDAR: CollectionCalendar = { skipSundays: false, holidays: "NONE" };

const SUNDAY = 0;

/**
 * Feriados nacionales FIJOS de Brasil (MM-DD): Confraternização Universal, Tiradentes, Dia do
 * Trabalho, Independência, Nossa Senhora Aparecida, Finados, Proclamação da República y Natal. El
 * Carnaval y Corpus Christi son "ponto facultativo", no feriado nacional: no se incluyen.
 */
const BRAZIL_FIXED_HOLIDAYS = ["01-01", "04-21", "05-01", "09-07", "10-12", "11-02", "11-15", "12-25"] as const;
/** Dia Nacional de Zumbi e da Consciência Negra: feriado nacional desde 2024 (Lei 14.759/2023). */
const BRAZIL_BLACK_CONSCIOUSNESS_DAY = "11-20";
const BRAZIL_BLACK_CONSCIOUSNESS_SINCE_YEAR = 2024;
/** Sexta-feira da Paixão: dos días antes del domingo de Pascua. */
const GOOD_FRIDAY_DAYS_FROM_EASTER = -2;

/**
 * Búsqueda máxima de un día de cobro. Con domingo + feriados nunca hay más de 2 días seguidos sin
 * cobro; superar este tope indica un calendario mal construido y se falla rápido.
 */
const MAX_DAYS_WITHOUT_COLLECTION = 7;

/** Domingo de Pascua (YYYY-MM-DD) del calendario gregoriano (algoritmo anónimo de Meeus). */
export function easterSunday(year: number): string {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

/** Feriados nacionales de Brasil del año (YYYY-MM-DD, ordenados). */
export function brazilNationalHolidays(year: number): string[] {
  const fixed = BRAZIL_FIXED_HOLIDAYS.map((md) => `${year}-${md}`);
  if (year >= BRAZIL_BLACK_CONSCIOUSNESS_SINCE_YEAR) fixed.push(`${year}-${BRAZIL_BLACK_CONSCIOUSNESS_DAY}`);
  const goodFriday = addDays(easterSunday(year), GOOD_FRIDAY_DAYS_FROM_EASTER);
  return [...fixed, goodFriday].sort();
}

function isNationalHoliday(isoDate: string, holidays: HolidayCalendar): boolean {
  if (holidays === "NONE") return false;
  return brazilNationalHolidays(Number(isoDate.slice(0, 4))).includes(isoDate);
}

/** ¿Ese día vence cuota según el calendario de la empresa? */
export function isCollectionDay(isoDate: string, calendar: CollectionCalendar): boolean {
  if (calendar.skipSundays && new Date(`${isoDate}T00:00:00Z`).getUTCDay() === SUNDAY) return false;
  return !isNationalHoliday(isoDate, calendar.holidays);
}

/** El mismo día si es de cobro; si no, el siguiente día de cobro. */
export function nextCollectionDay(isoDate: string, calendar: CollectionCalendar): string {
  let day = isoDate;
  for (let skipped = 0; skipped <= MAX_DAYS_WITHOUT_COLLECTION; skipped++) {
    if (isCollectionDay(day, calendar)) return day;
    day = addDays(day, 1);
  }
  throw new DomainError("El calendario de cobro no tiene días de cobro");
}
