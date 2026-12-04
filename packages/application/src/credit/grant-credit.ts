import { randomUUID } from "node:crypto";
import {
  DEFAULT_SCHEDULE_FREQUENCY,
  Money,
  NotFoundError,
  assertCanReceiveCredit,
  buildSchedule,
  scheduleDueDates,
  type CollectionCalendar,
  type Installment,
  type Role,
  type ScheduleFrequency,
} from "@preztiaos/domain";

import { assertCreditInterestAllowed, type InterestGuardPorts } from "./interest-guard";

/** Cuota del cronograma lista para persistir (plan + fecha de vencimiento). */
export interface ScheduledInstallment extends Installment {
  dueDate: string;
}

// Puerto de salida (interface). La infraestructura lo implementa: persiste el
// crédito, su cartera de cuotas y el contacto del deudor en UNA transacción.
export interface CreditRepository {
  save(
    credit: {
      id: string;
      tenantId: string;
      borrowerId: string;
      zoneId: string;
      paymentPlanId?: string | null;
      principalMinor: number;
      interestPct: number;
      installmentsCount: number;
      frequency: ScheduleFrequency;
      currency: string;
      startDate: string;
      endDate: string;
    },
    schedule: readonly ScheduledInstallment[],
    funding: DisbursementFunding,
    contact?: { phone: string },
  ): Promise<void>;
}

/**
 * De dónde sale el dinero del crédito. Otorgar ES desembolsar: el repositorio debita la caja
 * en la MISMA transacción que crea el crédito (sin saldo, o si la zona del crédito no puede
 * usar esa caja, no queda crédito).
 */
export interface DisbursementFunding {
  cashBoxId: string;
  /** app_user que otorga (queda en el asiento del libro). */
  grantedBy: string;
}

// Puerto opcional: política de crédito del cliente (cupo + bloqueo) y su saldo vigente. Cuando
// se inyecta, el handler exige que el cliente esté registrado y respeta el cupo/bloqueo del
// legado. Si no se inyecta, el otorgamiento conserva el comportamiento previo (back-compat).
export interface BorrowerCreditPolicyPort {
  find(input: { tenantId: string; borrowerId: string }): Promise<{
    creditBlocked: boolean;
    creditLimitMinor: number;
    /** Saldo pendiente del cliente en créditos vigentes (unidades menores). */
    outstandingMinor: number;
  } | null>;
}

export interface GrantCreditCommand {
  tenantId: string; borrowerId: string; zoneId: string;
  principalMinor: number; interestPct: number; installmentsCount: number; currency: string;
  frequency?: ScheduleFrequency;
  /** Plan de pago del que salieron los términos (opcional): se registra en el crédito. */
  paymentPlanId?: string;
  /** Teléfono WhatsApp del deudor (E.164 sin '+'): habilita abonos por PIX. */
  borrowerPhone?: string;
  /** Caja/cuenta de la que sale el desembolso. */
  fundingCashBoxId: string;
  /** app_user que otorga el crédito. */
  grantedBy: string;
  /** Rol de quien otorga (del JWT): decide si puede usar un interés personalizado. */
  grantedByRole: Role;
  /**
   * Día de negocio de hoy (YYYY-MM-DD) en la zona horaria de la EMPRESA (ADR #46): fecha de inicio
   * del crédito y base del cronograma. Lo resuelve la frontera; sin él se cae al día UTC.
   */
  startDate?: string;
  /**
   * Calendario de cobro de la EMPRESA (domingos/feriados sin cuota). Lo resuelve la frontera desde
   * los ajustes; sin él se cobra todos los días.
   */
  collectionCalendar?: CollectionCalendar;
}

export class GrantCreditHandler {
  constructor(
    private readonly credits: CreditRepository,
    private readonly borrowerPolicy?: BorrowerCreditPolicyPort,
    /** Bloqueo del interés (antifraude): sin él, el interés es libre (back-compat). */
    private readonly interestGuard?: InterestGuardPorts,
  ) {}
  async execute(cmd: GrantCreditCommand): Promise<{ id: string; installments: number }> {
    if (this.interestGuard) {
      await assertCreditInterestAllowed(this.interestGuard, {
        tenantId: cmd.tenantId,
        actorRole: cmd.grantedByRole,
        interestPct: cmd.interestPct,
        paymentPlanId: cmd.paymentPlanId ?? null,
      });
    }
    await this.assertWithinCreditPolicy(cmd);
    const principal = Money.of(cmd.principalMinor, cmd.currency);
    const schedule = buildSchedule(principal, cmd.interestPct, cmd.installmentsCount);
    const frequency = cmd.frequency ?? DEFAULT_SCHEDULE_FREQUENCY;
    const startDate = cmd.startDate ?? new Date().toISOString().slice(0, 10);
    const dueDates = scheduleDueDates(startDate, frequency, cmd.installmentsCount, cmd.collectionCalendar);
    const scheduled: ScheduledInstallment[] = schedule.map((installment, idx) => ({
      ...installment,
      dueDate: dueDates[idx]!,
    }));

    const id = randomUUID();
    await this.credits.save(
      {
        id,
        tenantId: cmd.tenantId,
        borrowerId: cmd.borrowerId,
        zoneId: cmd.zoneId,
        paymentPlanId: cmd.paymentPlanId ?? null,
        principalMinor: cmd.principalMinor,
        interestPct: cmd.interestPct,
        installmentsCount: cmd.installmentsCount,
        frequency,
        currency: cmd.currency,
        startDate,
        endDate: dueDates[dueDates.length - 1]!,
      },
      scheduled,
      { cashBoxId: cmd.fundingCashBoxId, grantedBy: cmd.grantedBy },
      cmd.borrowerPhone ? { phone: cmd.borrowerPhone } : undefined,
    );
    return { id, installments: schedule.length };
  }

  /** Verifica cupo y bloqueo del cliente cuando hay puerto de política (regla del legado). */
  private async assertWithinCreditPolicy(cmd: GrantCreditCommand): Promise<void> {
    if (!this.borrowerPolicy) return;
    await assertBorrowerCanReceiveCredit(this.borrowerPolicy, {
      tenantId: cmd.tenantId,
      borrowerId: cmd.borrowerId,
      requestedMinor: cmd.principalMinor,
    });
  }
}

/**
 * Verificación previa de cupo/bloqueo compartida por TODA vía que crea un crédito (otorgamiento
 * directo y aprobación de solicitudes): rechaza pronto, antes de calcular el cronograma. La regla
 * es del dominio (`assertCanReceiveCredit`). No es la garantía final: dos otorgamientos
 * simultáneos al mismo cliente pasarían ambos; por eso el adaptador que persiste el crédito
 * re-verifica la misma regla dentro de su transacción, con la fila del cliente bloqueada.
 */
export async function assertBorrowerCanReceiveCredit(
  borrowerPolicy: BorrowerCreditPolicyPort,
  input: { tenantId: string; borrowerId: string; requestedMinor: number },
): Promise<void> {
  const policy = await borrowerPolicy.find({
    tenantId: input.tenantId,
    borrowerId: input.borrowerId,
  });
  if (!policy) throw new NotFoundError("El cliente no está registrado");
  assertCanReceiveCredit(
    { creditBlocked: policy.creditBlocked, creditLimitMinor: policy.creditLimitMinor },
    { requestedMinor: input.requestedMinor, outstandingMinor: policy.outstandingMinor },
  );
}
