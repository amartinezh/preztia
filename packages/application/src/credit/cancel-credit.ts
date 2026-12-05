import { NotFoundError, normalizeCancelReason } from "@preztiaos/domain";

/** Anulación ya persistida. */
export interface CancelledCredit {
  readonly id: string;
  readonly cancelledAt: Date;
  /** Caja a la que volvió el desembolso; null si el crédito no tuvo desembolso (migrado). */
  readonly refundedCashBoxId: string | null;
  readonly refundedMinor: number;
  /** Paradas de ruta abiertas que se cancelaron con el crédito. */
  readonly cancelledStops: number;
}

export interface CreditCancellationRequest {
  readonly tenantId: string;
  readonly creditId: string;
  /** ADMIN que anula (queda en el crédito, en el asiento y en la auditoría). */
  readonly cancelledBy: string;
  /** Motivo ya normalizado por el dominio. */
  readonly reason: string;
  readonly cancelledAt: Date;
}

/**
 * Puerto: anula el crédito en UNA transacción. Bloquea su fila (serializa con cualquier abono, que
 * también la bloquea), verifica la regla del dominio con el estado leído bajo el bloqueo
 * (`assertCreditCancellable`), lo deja CANCELLED con quién/cuándo/por qué, postea el reverso de su
 * desembolso (`disbursementReversalOf`) en la caja de origen, cancela sus paradas de ruta abiertas
 * y deja la anulación en la auditoría append-only. Si algo falla, nada cambia.
 * `null` = el crédito no existe en el tenant.
 */
export interface CreditCancellationStore {
  cancel(request: CreditCancellationRequest): Promise<CancelledCredit | null>;
}

export interface CancelCreditCommand {
  readonly tenantId: string;
  readonly creditId: string;
  readonly cancelledBy: string;
  readonly reason: string;
}

/**
 * Caso de uso: anular un crédito mal otorgado para volver a otorgarlo bien. El motivo se valida
 * ANTES de abrir la transacción (falla rápido, sin bloquear nada); las reglas que dependen del
 * estado (A1, A2) se verifican dentro, bajo el bloqueo del crédito.
 */
export class CancelCreditHandler {
  constructor(
    private readonly store: CreditCancellationStore,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async execute(cmd: CancelCreditCommand): Promise<CancelledCredit> {
    const reason = normalizeCancelReason(cmd.reason);
    const cancelled = await this.store.cancel({
      tenantId: cmd.tenantId,
      creditId: cmd.creditId,
      cancelledBy: cmd.cancelledBy,
      reason,
      cancelledAt: this.now(),
    });
    if (!cancelled) throw new NotFoundError("El crédito no existe");
    return cancelled;
  }
}
