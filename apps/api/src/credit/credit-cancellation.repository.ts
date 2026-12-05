import { and, eq, inArray, sql } from 'drizzle-orm';
import { schema } from '@preztiaos/db';
import {
  ConflictError,
  assertCanPost,
  assertCreditCancellable,
  cancelStop,
  disbursementReversalOf,
  type DisbursementEntry,
} from '@preztiaos/domain';
import type {
  CancelledCredit,
  CreditCancellationRequest,
  CreditCancellationStore,
} from '@preztiaos/application';
import { withTenantTxFor, type Tx } from '../tenancy/unit-of-work';
import { balanceOfBox, lockCashBox } from '../cash/cash-ledger';

// Pagos que impiden anular: el dinero ya entró (VERIFIED) o puede estar entrando (en revisión o
// cobrança emitida). Los rechazados no cuentan: nunca movieron dinero.
const LIVE_PAYMENT_STATUSES = ['RECEIVED', 'VERIFIED', 'UNVERIFIED'] as const;
// Una parada abierta todavía puede despachar al cobrador a cobrar un crédito anulado.
const OPEN_STOP_STATUSES = ['ASSIGNED', 'SEEN'] as const;
const STOP_CANCEL_PREFIX = 'Crédito anulado: ';
const AUDIT_ACTION = 'CANCEL credit';
const AUDIT_ENTITY = 'credit';

interface Disbursement extends DisbursementEntry {
  readonly cashBoxId: string;
  readonly currency: string;
  readonly zoneId: string | null;
  readonly collectorId: string | null;
}

interface Refund {
  readonly cashBoxId: string;
  readonly amountMinor: number;
  readonly transactionId: string;
}

/**
 * Anulación de un crédito en UNA transacción (ver el puerto `CreditCancellationStore`). Orden de
 * bloqueos = el de un abono (caja → crédito), para que anular y abonar a la vez nunca se
 * interbloqueen: primero la caja de origen del desembolso (su asiento es inmutable, se lee sin
 * bloqueo), luego el crédito, que los abonos también bloquean en `applyAllocationsTx`. Así ningún
 * abono concurrente se cuela entre la verificación y la anulación.
 */
export class CreditCancellationDrizzleRepository implements CreditCancellationStore {
  async cancel(
    request: CreditCancellationRequest,
  ): Promise<CancelledCredit | null> {
    return withTenantTxFor(request.tenantId, async (tx) => {
      const disbursement = await disbursementOf(tx, request.creditId);
      if (disbursement) await lockCashBox(tx, disbursement.cashBoxId);
      const credit = await lockCredit(tx, request.creditId);
      if (!credit) return null;
      assertCreditCancellable({
        status: credit.status,
        paidMinor: await paidOf(tx, request.creditId),
        livePayments: await livePaymentsOf(tx, request.creditId),
      });
      const refund = disbursement
        ? await refundDisbursementTx(tx, request, disbursement)
        : null;
      const cancelledStops = await cancelOpenStopsTx(tx, request);
      await tx
        .update(schema.credit)
        .set({
          status: 'CANCELLED',
          cancelledAt: request.cancelledAt,
          cancelledBy: request.cancelledBy,
          cancelReason: request.reason,
        })
        .where(eq(schema.credit.id, request.creditId));
      await auditCancellationTx(tx, request, {
        principalMinor: credit.principalMinor,
        refund,
        cancelledStops,
      });
      return {
        id: request.creditId,
        cancelledAt: request.cancelledAt,
        refundedCashBoxId: refund?.cashBoxId ?? null,
        refundedMinor: refund?.amountMinor ?? 0,
        cancelledStops,
      };
    });
  }
}

async function lockCredit(tx: Tx, creditId: string) {
  const [credit] = await tx
    .select({
      status: schema.credit.status,
      principalMinor: schema.credit.principalMinor,
    })
    .from(schema.credit)
    .where(eq(schema.credit.id, creditId))
    .for('update');
  return credit ?? null;
}

async function paidOf(tx: Tx, creditId: string): Promise<number> {
  const [row] = await tx
    .select({
      value: sql<string>`COALESCE(SUM(${schema.installment.paidMinor}), 0)`,
    })
    .from(schema.installment)
    .where(eq(schema.installment.creditId, creditId));
  return Number(row?.value ?? 0);
}

async function livePaymentsOf(tx: Tx, creditId: string): Promise<number> {
  const [row] = await tx
    .select({ value: sql<number>`count(*)::int` })
    .from(schema.payment)
    .where(
      and(
        eq(schema.payment.creditId, creditId),
        inArray(schema.payment.status, [...LIVE_PAYMENT_STATUSES]),
      ),
    );
  return Number(row?.value ?? 0);
}

/** Asiento de desembolso del crédito; `null` si no tuvo (un migrado no sacó dinero de ninguna caja). */
async function disbursementOf(
  tx: Tx,
  creditId: string,
): Promise<Disbursement | null> {
  const [disbursement] = await tx
    .select({
      cashBoxId: schema.cashTransaction.cashBoxId,
      direction: schema.cashTransaction.direction,
      kind: schema.cashTransaction.kind,
      amountMinor: schema.cashTransaction.amountMinor,
      currency: schema.cashTransaction.currency,
      zoneId: schema.cashTransaction.zoneId,
      collectorId: schema.cashTransaction.collectorId,
    })
    .from(schema.cashTransaction)
    .where(
      and(
        eq(schema.cashTransaction.creditId, creditId),
        eq(schema.cashTransaction.kind, 'DISBURSEMENT'),
      ),
    );
  return disbursement ?? null;
}

/**
 * Devuelve el desembolso a SU caja de origen (ya bloqueada) con un asiento IN
 * DISBURSEMENT_REVERSAL (A2) y la misma atribución sellada (zona/cobrador) del desembolso. El
 * índice único (credit_id, kind) impide un segundo reverso.
 */
async function refundDisbursementTx(
  tx: Tx,
  request: CreditCancellationRequest,
  disbursement: Disbursement,
): Promise<Refund> {
  const reversal = disbursementReversalOf(disbursement, request.reason);
  await assertBoxCanReceive(tx, disbursement.cashBoxId, reversal);
  const [posted] = await tx
    .insert(schema.cashTransaction)
    .values({
      tenantId: request.tenantId,
      cashBoxId: disbursement.cashBoxId,
      direction: reversal.direction,
      kind: reversal.kind,
      amountMinor: reversal.amountMinor,
      currency: disbursement.currency,
      reason: reversal.reason,
      creditId: request.creditId,
      zoneId: disbursement.zoneId,
      collectorId: disbursement.collectorId,
      createdBy: request.cancelledBy,
    })
    .returning({ id: schema.cashTransaction.id });
  return {
    cashBoxId: disbursement.cashBoxId,
    amountMinor: reversal.amountMinor,
    transactionId: posted.id,
  };
}

/** La caja de origen debe seguir activa y aceptar el asiento (reglas del libro en el dominio). */
async function assertBoxCanReceive(
  tx: Tx,
  cashBoxId: string,
  reversal: ReturnType<typeof disbursementReversalOf>,
): Promise<void> {
  const [box] = await tx
    .select({ type: schema.cashBox.type, active: schema.cashBox.active })
    .from(schema.cashBox)
    .where(eq(schema.cashBox.id, cashBoxId));
  if (!box?.active) {
    throw new ConflictError(
      'La caja de la que salió el préstamo está inactiva: reactívala para anular el crédito',
      'REFUND_BOX_INACTIVE',
    );
  }
  assertCanPost({
    type: box.type,
    currentBalanceMinor: await balanceOfBox(tx, cashBoxId),
    intent: reversal,
  });
}

/** Cierra como CANCELLED las paradas de ruta abiertas del crédito (regla de la parada). */
async function cancelOpenStopsTx(
  tx: Tx,
  request: CreditCancellationRequest,
): Promise<number> {
  const open = await tx
    .select({ id: schema.routeStop.id, status: schema.routeStop.status })
    .from(schema.routeStop)
    .where(
      and(
        eq(schema.routeStop.creditId, request.creditId),
        inArray(schema.routeStop.status, [...OPEN_STOP_STATUSES]),
      ),
    )
    .for('update');
  const reason = `${STOP_CANCEL_PREFIX}${request.reason}`;
  for (const stop of open) {
    await tx
      .update(schema.routeStop)
      .set({
        status: cancelStop(stop.status, reason),
        cancelledBy: request.cancelledBy,
        cancelReason: reason,
        updatedAt: request.cancelledAt,
      })
      .where(eq(schema.routeStop.id, stop.id));
  }
  return open.length;
}

/** Auditoría append-only DENTRO de la transacción: sin anulación sin rastro (ni rastro sin anulación). */
async function auditCancellationTx(
  tx: Tx,
  request: CreditCancellationRequest,
  facts: {
    principalMinor: number;
    refund: Refund | null;
    cancelledStops: number;
  },
): Promise<void> {
  await tx.insert(schema.auditLog).values({
    tenantId: request.tenantId,
    actorId: request.cancelledBy,
    action: AUDIT_ACTION,
    entity: AUDIT_ENTITY,
    entityId: request.creditId,
    payload: {
      reason: request.reason,
      principalMinor: facts.principalMinor,
      refundedCashBoxId: facts.refund?.cashBoxId ?? null,
      refundedMinor: facts.refund?.amountMinor ?? 0,
      reversalTransactionId: facts.refund?.transactionId ?? null,
      cancelledStops: facts.cancelledStops,
    },
  });
}
