import {
  and,
  asc,
  desc,
  eq,
  gte,
  ilike,
  inArray,
  lt,
  sql,
  type SQL,
} from 'drizzle-orm';
import { schema } from '@preztiaos/db';
import {
  carriesDebt,
  daysOverdue,
  markOverdue,
  summarizeAccount,
  type PortfolioInstallment,
} from '@preztiaos/domain';
import type {
  AccountDetail,
  AccountRow,
  CreditStatus,
} from '@preztiaos/contracts';
import { withTenantTxFor, type Tx } from '../tenancy/unit-of-work';
import {
  businessDayBounds,
  tenantToday,
  type BusinessDayBounds,
} from '../tenant-config/tenant-timezone';
import {
  borrowerFullName,
  borrowerSearchPredicate,
  containsPattern,
} from '../borrowers/borrower-search';
import { creditCarriesDebt } from './credit-debt';

const MILLIS_PER_DAY = 86_400_000;

/**
 * Read model del "Listado de Cuentas" y del "Detalle de préstamo": deriva de la cartera
 * (cuotas) los agregados de cada crédito (deuda, cuotas pagas, días de atraso) y enriquece con
 * el cliente (`borrower`). Solo lectura; RLS aísla por tenant.
 */
export class AccountsQueryRepository {
  async listAccounts(input: {
    tenantId: string;
    page: number;
    pageSize: number;
    /** Búsqueda unificada: nombre, cédula o teléfono del cliente (OR). */
    q?: string;
    name?: string;
    nationalId?: string;
    phone?: string;
    onlyOverdue?: boolean;
    /** Estado del crédito, filtrado aquí y no sobre las páginas ya cargadas. */
    status?: CreditStatus;
  }): Promise<{ items: AccountRow[]; total: number }> {
    return withTenantTxFor(input.tenantId, async (tx) => {
      // "Hoy" (atraso, "Pago en Fecha", "Cobrado hoy") es el día de negocio de la EMPRESA (ADR #46).
      const day = await businessDayBounds(tx, input.tenantId);
      const today = day.date;
      const filters: SQL[] = [];
      if (input.q) filters.push(borrowerSearchPredicate(input.q));
      if (input.name) {
        filters.push(ilike(borrowerFullName, containsPattern(input.name)));
      }
      if (input.nationalId) {
        filters.push(
          ilike(schema.borrower.nationalId, containsPattern(input.nationalId)),
        );
      }
      if (input.phone) {
        filters.push(
          ilike(schema.borrower.phone, containsPattern(input.phone)),
        );
      }
      if (input.status) filters.push(eq(schema.credit.status, input.status));
      // "Solo en mora": un crédito anulado conserva cuotas sin pagar, pero no es deuda (A3).
      if (input.onlyOverdue) filters.push(creditCarriesDebt);
      const where = filters.length ? and(...filters) : undefined;

      const earliestOverdue = sql<
        string | null
      >`MIN(${schema.installment.dueDate}) FILTER (WHERE ${schema.installment.paidMinor} < ${schema.installment.amountDueMinor} AND ${schema.installment.dueDate} < ${today})`;
      const overdueClause = sql`${earliestOverdue} IS NOT NULL`;

      const rows = await tx
        .select({
          creditId: schema.credit.id,
          borrowerId: schema.credit.borrowerId,
          firstName: schema.borrower.firstName,
          lastName: schema.borrower.lastName,
          nationalId: schema.borrower.nationalId,
          zonePath: schema.zone.path,
          startDate: schema.credit.startDate,
          endDate: schema.credit.endDate,
          installmentsCount: schema.credit.installmentsCount,
          currency: schema.credit.currency,
          status: schema.credit.status,
          totalDue: sql<number>`COALESCE(SUM(${schema.installment.amountDueMinor}), 0)`,
          totalPaid: sql<number>`COALESCE(SUM(${schema.installment.paidMinor}), 0)`,
          paidCount: sql<number>`COUNT(*) FILTER (WHERE ${schema.installment.paidMinor} >= ${schema.installment.amountDueMinor})`,
          earliestOverdue,
          // "Pago en Fecha": saldo de la(s) cuota(s) que vencen hoy.
          dueToday: sql<number>`COALESCE(SUM(${schema.installment.amountDueMinor} - ${schema.installment.paidMinor}) FILTER (WHERE ${schema.installment.dueDate} = ${today}), 0)`,
        })
        .from(schema.credit)
        .leftJoin(
          schema.borrower,
          eq(schema.borrower.id, schema.credit.borrowerId),
        )
        .leftJoin(schema.zone, eq(schema.zone.id, schema.credit.zoneId))
        .leftJoin(
          schema.installment,
          eq(schema.installment.creditId, schema.credit.id),
        )
        .where(where)
        .groupBy(schema.credit.id, schema.borrower.id, schema.zone.id)
        .having(input.onlyOverdue ? overdueClause : undefined)
        .orderBy(desc(schema.credit.createdAt))
        .limit(input.pageSize)
        .offset((input.page - 1) * input.pageSize);

      // "Cobrado hoy": abonos aplicados hoy, por crédito.
      const collectedTodayByCredit = await this.collectedTodayByCredit(
        tx,
        rows.map((r) => r.creditId),
        day,
      );

      const items: AccountRow[] = rows.map((row) => {
        // Un crédito anulado no debe, no vence ni se atrasa (A3): su cronograma queda como registro.
        const isDebt = carriesDebt(row.status);
        return {
          creditId: row.creditId,
          borrowerId: row.borrowerId,
          borrowerName: fullName(row.firstName, row.lastName),
          nationalId: row.nationalId ?? null,
          zonePath: row.zonePath ?? null,
          startDate: row.startDate,
          endDate: row.endDate,
          totalDueMinor: Number(row.totalDue),
          installmentsCount: row.installmentsCount,
          paidCount: Number(row.paidCount),
          daysOverdue: isDebt ? daysSince(row.earliestOverdue, today) : 0,
          outstandingMinor: isDebt
            ? Number(row.totalDue) - Number(row.totalPaid)
            : 0,
          collectedTodayMinor: collectedTodayByCredit.get(row.creditId) ?? 0,
          dueTodayMinor: isDebt ? Number(row.dueToday) : 0,
          currency: row.currency,
          status: row.status,
        };
      });

      const total = await this.countAccounts(
        tx,
        where,
        input.onlyOverdue,
        today,
      );
      return { items, total };
    });
  }

  async getAccountDetail(input: {
    tenantId: string;
    creditId: string;
  }): Promise<AccountDetail | null> {
    return withTenantTxFor(input.tenantId, async (tx) => {
      const today = await tenantToday(tx, input.tenantId);
      const [credit] = await tx
        .select({
          id: schema.credit.id,
          borrowerId: schema.credit.borrowerId,
          zoneId: schema.credit.zoneId,
          principalMinor: schema.credit.principalMinor,
          interestPct: schema.credit.interestPct,
          installmentsCount: schema.credit.installmentsCount,
          frequency: schema.credit.frequency,
          currency: schema.credit.currency,
          startDate: schema.credit.startDate,
          endDate: schema.credit.endDate,
          status: schema.credit.status,
          firstName: schema.borrower.firstName,
          lastName: schema.borrower.lastName,
          nationalId: schema.borrower.nationalId,
          phone: schema.borrower.phone,
          planName: schema.paymentPlan.name,
          cancelledAt: schema.credit.cancelledAt,
          cancelReason: schema.credit.cancelReason,
          cancellerName: schema.appUser.displayName,
          cancellerEmail: schema.appUser.email,
        })
        .from(schema.credit)
        .leftJoin(
          schema.borrower,
          eq(schema.borrower.id, schema.credit.borrowerId),
        )
        .leftJoin(
          schema.paymentPlan,
          eq(schema.paymentPlan.id, schema.credit.paymentPlanId),
        )
        .leftJoin(
          schema.appUser,
          eq(schema.appUser.id, schema.credit.cancelledBy),
        )
        .where(eq(schema.credit.id, input.creditId))
        .limit(1);
      if (!credit) return null;

      const rows = await tx
        .select()
        .from(schema.installment)
        .where(eq(schema.installment.creditId, input.creditId))
        .orderBy(asc(schema.installment.seq));

      const installments: PortfolioInstallment[] = rows.map((row) => ({
        id: row.id,
        seq: row.seq,
        dueDate: row.dueDate,
        amountDueMinor: row.amountDueMinor,
        paidMinor: row.paidMinor,
        status: row.status,
      }));
      const summary = summarizeAccount(installments);
      // Un crédito anulado no debe ni se atrasa (A3); sus cuotas se muestran sin marcar vencidas.
      const isDebt = carriesDebt(credit.status);

      return {
        creditId: credit.id,
        borrowerId: credit.borrowerId,
        zoneId: credit.zoneId,
        borrowerName: fullName(credit.firstName, credit.lastName),
        nationalId: credit.nationalId ?? null,
        phone: credit.phone ?? null,
        planName: credit.planName ?? null,
        principalMinor: credit.principalMinor,
        interestPct: credit.interestPct,
        installmentsCount: credit.installmentsCount,
        frequency: credit.frequency,
        currency: credit.currency,
        startDate: credit.startDate,
        endDate: credit.endDate,
        status: credit.status,
        totalDueMinor: summary.totalDueMinor,
        totalPaidMinor: summary.totalPaidMinor,
        outstandingMinor: isDebt ? summary.outstandingMinor : 0,
        paidCount: summary.paidCount,
        daysOverdue: isDebt ? daysOverdue(installments, today) : 0,
        installmentValueMinor: installments[0]?.amountDueMinor ?? 0,
        // El estado de cada cuota refleja el vencimiento al día de hoy (OVERDUE derivado).
        installments: installments.map((i) => {
          const withOverdue = isDebt ? markOverdue(i, today) : i;
          return {
            seq: withOverdue.seq,
            dueDate: withOverdue.dueDate,
            amountDueMinor: withOverdue.amountDueMinor,
            paidMinor: withOverdue.paidMinor,
            status: withOverdue.status,
          };
        }),
        cancellation: cancellationOf(credit),
      };
    });
  }

  /**
   * Suma, por crédito, los abonos (payment_allocation) aplicados HOY ("Cobrado hoy"). Ventana =
   * el día de negocio de la empresa `[start, end)` (operación diaria; ya no hay liquidación que
   * cierre el período).
   */
  private async collectedTodayByCredit(
    tx: Tx,
    creditIds: string[],
    day: BusinessDayBounds,
  ): Promise<Map<string, number>> {
    const result = new Map<string, number>();
    if (creditIds.length === 0) return result;

    const rows = await tx
      .select({
        creditId: schema.installment.creditId,
        amount: sql<number>`COALESCE(SUM(${schema.paymentAllocation.amountMinor}), 0)`,
      })
      .from(schema.paymentAllocation)
      .innerJoin(
        schema.installment,
        eq(schema.installment.id, schema.paymentAllocation.installmentId),
      )
      // Los abonos históricos de un crédito migrado no son cobro de hoy (ADR #45).
      .innerJoin(
        schema.payment,
        eq(schema.payment.id, schema.paymentAllocation.paymentId),
      )
      .where(
        and(
          inArray(schema.installment.creditId, creditIds),
          gte(schema.paymentAllocation.createdAt, day.start),
          lt(schema.paymentAllocation.createdAt, day.end),
          eq(schema.payment.historical, false),
        ),
      )
      .groupBy(schema.installment.creditId);

    for (const row of rows) result.set(row.creditId, Number(row.amount));
    return result;
  }

  private async countAccounts(
    tx: Parameters<Parameters<typeof withTenantTxFor>[1]>[0],
    where: SQL | undefined,
    onlyOverdue: boolean | undefined,
    today: string,
  ): Promise<number> {
    const having = onlyOverdue
      ? sql`HAVING MIN(${schema.installment.dueDate}) FILTER (WHERE ${schema.installment.paidMinor} < ${schema.installment.amountDueMinor} AND ${schema.installment.dueDate} < ${today}) IS NOT NULL`
      : sql``;
    const result = await tx.execute(sql`
      SELECT count(*)::int AS value FROM (
        SELECT ${schema.credit.id}
        FROM ${schema.credit}
        LEFT JOIN ${schema.borrower} ON ${schema.borrower.id} = ${schema.credit.borrowerId}
        LEFT JOIN ${schema.installment} ON ${schema.installment.creditId} = ${schema.credit.id}
        ${where ? sql`WHERE ${where}` : sql``}
        GROUP BY ${schema.credit.id}
        ${having}
      ) t
    `);
    const first = (result as unknown as Array<{ value: number }>)[0];
    return Number(first?.value ?? 0);
  }
}

/** Quién, cuándo y por qué se anuló; null si no hay datos de anulación (o no está anulado). */
function cancellationOf(credit: {
  cancelledAt: Date | null;
  cancelReason: string | null;
  cancellerName: string | null;
  cancellerEmail: string | null;
}): AccountDetail['cancellation'] {
  if (!credit.cancelledAt || !credit.cancelReason) return null;
  return {
    cancelledAt: credit.cancelledAt.toISOString(),
    cancelledByName: credit.cancellerName ?? credit.cancellerEmail ?? null,
    reason: credit.cancelReason,
  };
}

function fullName(first: string | null, last: string | null): string | null {
  const name = `${first ?? ''} ${last ?? ''}`.trim();
  return name.length ? name : null;
}

function daysSince(dateIso: string | null, today: string): number {
  if (!dateIso) return 0;
  const diff = Math.floor(
    (Date.parse(`${today}T00:00:00Z`) - Date.parse(`${dateIso}T00:00:00Z`)) /
      MILLIS_PER_DAY,
  );
  return diff > 0 ? diff : 0;
}
