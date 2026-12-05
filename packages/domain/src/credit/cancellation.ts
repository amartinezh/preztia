// Dominio puro de la ANULACIÓN de un crédito: corregir un otorgamiento capturado por error (monto,
// cliente, plan) antes de que el cliente abone. Anular no borra nada: el crédito queda CANCELLED con
// quién, cuándo y por qué; el dinero vuelve a la caja de origen con un asiento compensatorio
// (DISBURSEMENT_REVERSAL) y el libro conserva el desembolso y su reverso. Sin I/O.
//
// Invariantes (probados en cancellation.test.ts):
// - A1: solo se anula un crédito ACTIVE sin ningún abono ni pago en curso (verificado, en revisión
//       o cobrança emitida): anular no puede borrar dinero que el cliente ya entregó.
// - A2: el reverso devuelve EXACTAMENTE lo desembolsado a la misma caja: Σ(desembolso + reverso) = 0.
// - A3: un crédito anulado no es deuda: no se cobra, no vence, no entra en mora ni en la cartera.
// - A4: anular exige un motivo legible y acotado (queda en el crédito, el asiento y la auditoría).

import { ConflictError, DomainError } from "../shared/money";
import { type CashTxDirection, type CashTxKind, type PostingIntent } from "../cash/cash-box";

/** Ciclo de vida del crédito (espejo de `credit_status`). */
export type CreditLifecycleStatus = "PENDING" | "ACTIVE" | "SETTLED" | "DEFAULTED" | "CANCELLED";

/** Un motivo más corto no explica nada a quien audita la anulación. */
export const CANCEL_REASON_MIN_LENGTH = 10;
export const CANCEL_REASON_MAX_LENGTH = 500;

// Prefijo del motivo del asiento compensatorio: en el libro se lee por qué entró ese dinero.
const REVERSAL_REASON_PREFIX = "Anulación del crédito: ";

/** Estado del crédito leído BAJO BLOQUEO, justo antes de anularlo. */
export interface CancellationCandidate {
  readonly status: CreditLifecycleStatus;
  /** Σ lo abonado a sus cuotas. */
  readonly paidMinor: number;
  /** Pagos ligados al crédito que no fueron rechazados (verificados, en revisión o por cobrar). */
  readonly livePayments: number;
}

/** Asiento de desembolso original: lo que la anulación compensa. */
export interface DisbursementEntry {
  readonly direction: CashTxDirection;
  readonly kind: CashTxKind;
  readonly amountMinor: number;
}

/** A4: motivo normalizado (sin espacios sobrantes) y dentro de los límites. */
export function normalizeCancelReason(raw: string): string {
  const reason = raw.trim().replace(/\s+/g, " ");
  if (reason.length < CANCEL_REASON_MIN_LENGTH) {
    throw new DomainError(
      `Anular un crédito exige un motivo de al menos ${CANCEL_REASON_MIN_LENGTH} caracteres`,
    );
  }
  if (reason.length > CANCEL_REASON_MAX_LENGTH) {
    throw new DomainError(
      `El motivo de la anulación admite hasta ${CANCEL_REASON_MAX_LENGTH} caracteres`,
    );
  }
  return reason;
}

/** A1: falla rápido (409 con código estable) si el crédito ya no se puede anular. */
export function assertCreditCancellable(candidate: CancellationCandidate): void {
  if (candidate.status === "CANCELLED") {
    throw new ConflictError("El crédito ya está anulado", "CREDIT_ALREADY_CANCELLED");
  }
  if (candidate.status !== "ACTIVE") {
    throw new ConflictError("Solo se puede anular un crédito activo", "CREDIT_NOT_CANCELLABLE");
  }
  if (candidate.paidMinor > 0 || candidate.livePayments > 0) {
    throw new ConflictError(
      "El crédito ya tiene abonos o pagos en curso: no se puede anular",
      "CREDIT_HAS_PAYMENTS",
    );
  }
}

/** A2: asiento que devuelve a la caja de origen exactamente lo que salió al otorgar. */
export function disbursementReversalOf(disbursement: DisbursementEntry, reason: string): PostingIntent {
  if (disbursement.kind !== "DISBURSEMENT" || disbursement.direction !== "OUT") {
    throw new DomainError("Solo se revierte el asiento de desembolso de un crédito");
  }
  return {
    direction: "IN",
    kind: "DISBURSEMENT_REVERSAL",
    amountMinor: disbursement.amountMinor,
    reason: `${REVERSAL_REASON_PREFIX}${reason}`,
  };
}

/** A3: ¿el crédito sigue siendo deuda (se cobra, vence y cuenta en la cartera)? */
export function carriesDebt(status: CreditLifecycleStatus): boolean {
  return status !== "CANCELLED";
}
