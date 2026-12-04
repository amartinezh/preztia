import { describe, it, expect } from "vitest";
import { addDays } from "../shared/business-time";
import {
  brazilNationalHolidays,
  easterSunday,
  EVERY_DAY_CALENDAR,
  isCollectionDay,
  nextCollectionDay,
  type CollectionCalendar,
} from "./collection-calendar";
import { scheduleDueDates } from "./schedule";

const BRAZIL_FIELD: CollectionCalendar = { skipSundays: true, holidays: "BR" };
const ONLY_SUNDAYS: CollectionCalendar = { skipSundays: true, holidays: "NONE" };
const isSunday = (iso: string): boolean => new Date(`${iso}T00:00:00Z`).getUTCDay() === 0;

describe("easterSunday", () => {
  it.each([
    [2024, "2024-03-31"],
    [2025, "2025-04-20"],
    [2026, "2026-04-05"],
    [2027, "2027-03-28"],
  ])("Pascua de %i es %s", (year, easter) => {
    expect(easterSunday(year)).toBe(easter);
  });
});

describe("brazilNationalHolidays", () => {
  it("incluye la Sexta-feira da Paixão (2 días antes de Pascua) y los fijos", () => {
    const h = brazilNationalHolidays(2026);
    expect(h).toContain("2026-04-03");
    expect(h).toContain("2026-11-15");
    expect(h).toContain("2026-12-25");
  });

  it("la Consciência Negra (20-nov) es feriado nacional solo desde 2024", () => {
    expect(brazilNationalHolidays(2023)).not.toContain("2023-11-20");
    expect(brazilNationalHolidays(2024)).toContain("2024-11-20");
    expect(brazilNationalHolidays(2026)).toContain("2026-11-20");
  });

  it("no incluye Carnaval ni Corpus Christi (ponto facultativo)", () => {
    const easter = easterSunday(2026);
    const h = brazilNationalHolidays(2026);
    expect(h).not.toContain(addDays(easter, -47)); // martes de Carnaval
    expect(h).not.toContain(addDays(easter, 60)); // Corpus Christi
  });

  it("devuelve las fechas ordenadas y sin repetir", () => {
    const h = brazilNationalHolidays(2026);
    expect([...h].sort()).toEqual(h);
    expect(new Set(h).size).toBe(h.length);
  });
});

describe("isCollectionDay / nextCollectionDay", () => {
  it("el calendario 'todos los días' cobra domingos y feriados", () => {
    expect(isCollectionDay("2026-11-08", EVERY_DAY_CALENDAR)).toBe(true); // domingo
    expect(isCollectionDay("2026-11-20", EVERY_DAY_CALENDAR)).toBe(true); // feriado
  });

  it("un domingo no es día de cobro si la empresa lo salta", () => {
    expect(isCollectionDay("2026-11-08", ONLY_SUNDAYS)).toBe(false);
    expect(isCollectionDay("2026-11-20", ONLY_SUNDAYS)).toBe(true);
  });

  it("un feriado nacional no es día de cobro con el catálogo BR", () => {
    expect(isCollectionDay("2026-11-20", BRAZIL_FIELD)).toBe(false);
    expect(isCollectionDay("2026-11-19", BRAZIL_FIELD)).toBe(true);
  });

  it("nextCollectionDay conserva un día de cobro y nunca retrocede", () => {
    expect(nextCollectionDay("2026-11-19", BRAZIL_FIELD)).toBe("2026-11-19");
    expect(nextCollectionDay("2026-11-20", BRAZIL_FIELD)).toBe("2026-11-21");
    expect(nextCollectionDay("2026-11-08", BRAZIL_FIELD)).toBe("2026-11-09");
  });

  it("salta un feriado pegado a un domingo (sábado 14 → domingo 15 feriado → lunes 16)", () => {
    // 2026-11-15 (Proclamação da República) cae en domingo: se cobra el lunes.
    expect(nextCollectionDay("2026-11-15", BRAZIL_FIELD)).toBe("2026-11-16");
  });
});

describe("scheduleDueDates con calendario de cobro", () => {
  it("sin calendario conserva los días corridos (comportamiento histórico)", () => {
    const dates = scheduleDueDates("2026-11-03", "DAILY", 20);
    expect(dates[0]).toBe("2026-11-04");
    expect(dates[19]).toBe("2026-11-23");
  });

  it("20 cuotas diarias desde el 3-nov saltan domingos y el 20-nov: la última vence el 27-nov", () => {
    const dates = scheduleDueDates("2026-11-03", "DAILY", 20, BRAZIL_FIELD);
    expect(dates).toHaveLength(20);
    expect(dates[0]).toBe("2026-11-04");
    expect(dates[19]).toBe("2026-11-27");
    expect(dates).not.toContain("2026-11-20");
  });

  it("invariante: ninguna cuota vence en un día sin cobro y las fechas son estrictamente crecientes", () => {
    const dates = scheduleDueDates("2026-12-20", "DAILY", 60, BRAZIL_FIELD); // cruza Navidad y Año Nuevo
    for (const d of dates) expect(isCollectionDay(d, BRAZIL_FIELD)).toBe(true);
    for (let i = 1; i < dates.length; i++) expect(dates[i]! > dates[i - 1]!).toBe(true);
    expect(dates.some(isSunday)).toBe(false);
    expect(dates).not.toContain("2026-12-25");
    expect(dates).not.toContain("2027-01-01");
  });

  it("la cuota semanal conserva su fecha nominal y solo se corre si cae en día sin cobro", () => {
    // Desembolso domingo 1-nov: las semanales caerían en domingo → pasan al lunes;
    // la del domingo 15-nov (también feriado) pasa al lunes 16.
    const dates = scheduleDueDates("2026-11-01", "WEEKLY", 3, BRAZIL_FIELD);
    expect(dates).toEqual(["2026-11-09", "2026-11-16", "2026-11-23"]);
  });
});
