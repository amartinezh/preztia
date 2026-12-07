// El módulo real abre una conexión a Postgres al cargarse: aquí solo se prueba la regla pura.
jest.mock('../platform/platform-uow', () => ({ withPlatformTx: jest.fn() }));

import { isReminderDay } from './due-tenants.repository';

const SUNDAY = '2026-12-06';
const MONDAY = '2026-12-07';
const CHRISTMAS = '2026-12-25'; // viernes, feriado nacional en Brasil

describe('isReminderDay · calendario de cobro de la empresa', () => {
  it('sin ajustes (o sin calendario) se envía todos los días, como antes', () => {
    expect(isReminderDay(SUNDAY, null)).toBe(true);
    expect(isReminderDay(CHRISTMAS, {})).toBe(true);
  });

  it('con domingos sin cobro, el domingo no se envía y el lunes sí', () => {
    const settings = { collectionSkipSundays: true };
    expect(isReminderDay(SUNDAY, settings)).toBe(false);
    expect(isReminderDay(MONDAY, settings)).toBe(true);
  });

  it('con feriados de Brasil, un feriado nacional no se envía', () => {
    const settings = { collectionHolidays: 'BR' as const };
    expect(isReminderDay(CHRISTMAS, settings)).toBe(false);
    expect(isReminderDay(MONDAY, settings)).toBe(true);
  });
});
