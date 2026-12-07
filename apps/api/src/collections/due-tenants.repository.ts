import {
  collectionCalendarOf,
  DEFAULT_OPERATIONAL_SETTINGS,
  DEFAULT_TIME_ZONE,
  isCollectionDay,
  type OperationalSettings,
} from '@preztiaos/domain';
import { Injectable, Logger } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import type { DueTenantsReader } from '@preztiaos/application';
import { withPlatformTx } from '../platform/platform-uow';

/**
 * Resuelve qué tenants deben enviar la cobranza AHORA. Es una consulta CROSS-TENANT (el cron no
 * tiene contexto de un tenant), por lo que usa la conexión de control-plane (`withPlatformTx`,
 * rol `platform` con BYPASSRLS) — la única puerta autorizada a datos de todos los tenants.
 *
 * Un tenant entra si su recordatorio está habilitado, su hora local configurada coincide con la
 * hora actual EN SU zona horaria y hoy (en esa zona) es día de cobro según el calendario de la
 * empresa (ADR #55: sin domingos y/o feriados si así lo configuró). El cron corre cada hora; así
 * cada tenant recibe su envío una vez al día, a la hora que definió (default 7:00 AM).
 */
@Injectable()
export class DueTenantsRepository implements DueTenantsReader {
  private readonly logger = new Logger('Collections:Cron');

  async listDueNow(): Promise<string[]> {
    const rows = await withPlatformTx(
      async (tx) =>
        (await tx.execute(sql`
          SELECT
            tenant_id,
            (now() AT TIME ZONE coalesce(operational_settings->>'timeZone', ${DEFAULT_TIME_ZONE}))::date::text AS local_date,
            operational_settings AS settings
          FROM tenant_config
          WHERE (collection_reminder_settings->>'enabled')::boolean IS TRUE
            AND (collection_reminder_settings->>'sendHourLocal')::int
                = EXTRACT(HOUR FROM (
                    now() AT TIME ZONE coalesce(operational_settings->>'timeZone', ${DEFAULT_TIME_ZONE})
                  ))::int
        `)) as unknown as Array<{
          tenant_id: string;
          local_date: string;
          settings: Partial<OperationalSettings> | null;
        }>,
    );
    const due = rows.filter((r) => isReminderDay(r.local_date, r.settings));
    if (due.length < rows.length) {
      this.logger.log(
        `Cobranza automática: ${rows.length - due.length} tenant(s) en su hora, pero hoy no es día de cobro (calendario de la empresa)`,
      );
    }
    return due.map((r) => r.tenant_id);
  }
}

/**
 * ¿Hoy (`localDate`, en la zona horaria de la empresa) se envían recordatorios? Solo en días de
 * cobro del calendario de la empresa: un domingo o feriado sin cobro no vence cuota y el
 * recordatorio solo hablaría de atrasos. Ajustes ausentes → los valores por defecto (todos los días).
 */
export function isReminderDay(
  localDate: string,
  settings: Partial<OperationalSettings> | null,
): boolean {
  const calendar = collectionCalendarOf({
    ...DEFAULT_OPERATIONAL_SETTINGS,
    ...(settings ?? {}),
  });
  return isCollectionDay(localDate, calendar);
}
