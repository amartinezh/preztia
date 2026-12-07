import { Injectable } from '@nestjs/common';
import { sql, type SQL } from 'drizzle-orm';
import type {
  AssistedReminderCandidate,
  AssistedReminderPage,
  AssistedReminderReader,
  ReminderOperator,
  ReminderVia,
} from '@preztiaos/application';
import { withTenantTxFor } from '../tenancy/unit-of-work';
import { zoneScopePredicate } from '../iam/zone-scope';
import {
  dueCreditsSql,
  loadCollectionContext,
  toReminderTarget,
  type DueCreditRow,
  type TenantCollectionContext,
} from './due-credits.repository';

// Fila de la lista paginada: el agregado de cobranza más los conteos de toda la lista.
interface PagedRow extends DueCreditRow {
  total: number | string;
  pending_count: number | string;
}

/**
 * Read model del ENVÍO ASISTIDO: los créditos con cuota a hoy (y teléfono) del ALCANCE del operador,
 * con el mismo agregado y la misma elección de canal que el envío oficial (`dueCreditsSql`). El
 * alcance es authZ de datos: el cobrador ve solo su cartera (`collector_client`), el coordinador
 * su(s) subárbol(es) de zona y el ADMIN todo el tenant; RLS aísla al tenant. Pendientes primero.
 */
@Injectable()
export class AssistedRemindersRepository implements AssistedReminderReader {
  async listInScope(input: {
    tenantId: string;
    operator: ReminderOperator;
    page: number;
    pageSize: number;
  }): Promise<AssistedReminderPage> {
    return withTenantTxFor(input.tenantId, async (tx) => {
      const ctx = await loadCollectionContext(tx, input.tenantId);
      const scope = scopeFilter(input.operator, input.tenantId);
      const offset = (input.page - 1) * input.pageSize;
      const rows = (await tx.execute(sql`
        WITH targets AS (${dueCreditsSql(ctx, scope)})
        SELECT *,
          count(*) OVER ()                                    AS total,
          count(*) FILTER (WHERE NOT reminded_today) OVER ()  AS pending_count
        FROM targets
        WHERE due_minor > 0 AND phone IS NOT NULL
        ORDER BY reminded_today, first_name, last_name, credit_id
        LIMIT ${input.pageSize} OFFSET ${offset}
      `)) as unknown as PagedRow[];
      return {
        asOfDate: ctx.asOf,
        pixConfigured: ctx.pixKey !== null && ctx.pixKey.length > 0,
        items: rows
          .map((row) => toCandidate(row, ctx))
          .filter((c): c is AssistedReminderCandidate => c !== null),
        total: Number(rows[0]?.total ?? 0),
        pendingCount: Number(rows[0]?.pending_count ?? 0),
      };
    });
  }

  async findInScope(input: {
    tenantId: string;
    operator: ReminderOperator;
    creditId: string;
  }): Promise<AssistedReminderCandidate | null> {
    return withTenantTxFor(input.tenantId, async (tx) => {
      const ctx = await loadCollectionContext(tx, input.tenantId);
      const scope = scopeFilter(input.operator, input.tenantId);
      const [row] = (await tx.execute(
        dueCreditsSql(ctx, sql`AND c.id = ${input.creditId} ${scope}`),
      )) as unknown as DueCreditRow[];
      return row ? toCandidate(row, ctx) : null;
    });
  }
}

/**
 * Alcance del operador como fragmento `AND …` sobre `c` (credit). El cobrador opera su CARTERA
 * asignada (no toda su zona); coordinador y ADMIN, el subárbol de zonas (`zoneScopePredicate`).
 */
export function scopeFilter(operator: ReminderOperator, tenantId: string): SQL {
  if (operator.role === 'COLLECTOR') {
    return sql`AND EXISTS (
      SELECT 1 FROM collector_client cc
      WHERE cc.borrower_id = c.borrower_id AND cc.collector_id = ${operator.userId})`;
  }
  const zones = zoneScopePredicate({ ...operator, tenantId }, sql`z.path`);
  if (!zones) return sql``;
  return sql`AND EXISTS (SELECT 1 FROM zone z WHERE z.id = c.zone_id AND ${zones})`;
}

function toCandidate(
  row: DueCreditRow,
  ctx: TenantCollectionContext,
): AssistedReminderCandidate | null {
  const target = toReminderTarget(row, ctx);
  if (!target) return null;
  return {
    ...target,
    borrowerName: `${row.first_name ?? ''} ${row.last_name ?? ''}`.trim(),
    remindedToday: row.reminded_today,
    remindedVia: reminderVia(row),
    deliveryFailure: row.delivery_failure,
  };
}

/** Por dónde salió el recordatorio de hoy (solo si salió y Meta no avisó que fallara). */
function reminderVia(row: DueCreditRow): ReminderVia | null {
  if (!row.reminded_today || row.reminded_trigger === null) return null;
  return row.reminded_trigger === 'ASSISTED' ? 'ASSISTED' : 'OFFICIAL';
}
