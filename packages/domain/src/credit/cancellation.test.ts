import { describe, it, expect } from "vitest";
import { ConflictError, DomainError } from "../shared/money";
import { boxBalanceMinor } from "../cash/cash-box";
import {
  assertCreditCancellable,
  carriesDebt,
  CANCEL_REASON_MAX_LENGTH,
  CANCEL_REASON_MIN_LENGTH,
  disbursementReversalOf,
  normalizeCancelReason,
  type CancellationCandidate,
} from "./cancellation";

const untouched: CancellationCandidate = { status: "ACTIVE", paidMinor: 0, livePayments: 0 };
const REASON = "Error de digitación: era 800";

describe("normalizeCancelReason", () => {
  it("recorta y colapsa espacios", () => {
    expect(normalizeCancelReason("  Error   de digitación:\n era 800 ")).toBe(REASON);
  });

  it("A4: rechaza un motivo vacío o más corto que el mínimo", () => {
    expect(() => normalizeCancelReason("   ")).toThrow(DomainError);
    expect(() => normalizeCancelReason("x".repeat(CANCEL_REASON_MIN_LENGTH - 1))).toThrow(DomainError);
    expect(normalizeCancelReason("x".repeat(CANCEL_REASON_MIN_LENGTH))).toHaveLength(CANCEL_REASON_MIN_LENGTH);
  });

  it("A4: rechaza un motivo más largo que el máximo", () => {
    expect(() => normalizeCancelReason("x".repeat(CANCEL_REASON_MAX_LENGTH + 1))).toThrow(DomainError);
    expect(normalizeCancelReason("x".repeat(CANCEL_REASON_MAX_LENGTH))).toHaveLength(CANCEL_REASON_MAX_LENGTH);
  });
});

describe("assertCreditCancellable", () => {
  it("A1: un crédito activo sin abonos ni pagos en curso se puede anular", () => {
    expect(() => assertCreditCancellable(untouched)).not.toThrow();
  });

  it("A1: con un solo centavo abonado ya no se anula (409 CREDIT_HAS_PAYMENTS)", () => {
    const run = () => assertCreditCancellable({ ...untouched, paidMinor: 1 });
    expect(run).toThrow(ConflictError);
    expect(run).toThrow(expect.objectContaining({ code: "CREDIT_HAS_PAYMENTS" }));
  });

  it("A1: un pago en revisión o una cobrança en curso también lo impide", () => {
    expect(() => assertCreditCancellable({ ...untouched, livePayments: 1 })).toThrow(
      expect.objectContaining({ code: "CREDIT_HAS_PAYMENTS" }),
    );
  });

  it("anular dos veces es un conflicto explícito, no un éxito silencioso", () => {
    expect(() => assertCreditCancellable({ ...untouched, status: "CANCELLED" })).toThrow(
      expect.objectContaining({ code: "CREDIT_ALREADY_CANCELLED" }),
    );
  });

  it.each(["SETTLED", "DEFAULTED", "PENDING"] as const)("un crédito %s no se anula", (status) => {
    expect(() => assertCreditCancellable({ ...untouched, status })).toThrow(
      expect.objectContaining({ code: "CREDIT_NOT_CANCELLABLE" }),
    );
  });
});

describe("disbursementReversalOf", () => {
  const disbursement = { direction: "OUT", kind: "DISBURSEMENT", amountMinor: 60_000 } as const;

  it("A2: devuelve exactamente lo desembolsado, como entrada, con el motivo de la anulación", () => {
    const reversal = disbursementReversalOf(disbursement, REASON);
    expect(reversal).toEqual({
      direction: "IN",
      kind: "DISBURSEMENT_REVERSAL",
      amountMinor: 60_000,
      reason: `Anulación del crédito: ${REASON}`,
    });
  });

  it("A2: desembolso + reverso dejan la caja como estaba (Σ = 0)", () => {
    const reversal = disbursementReversalOf(disbursement, REASON);
    expect(boxBalanceMinor([disbursement, reversal])).toBe(0);
  });

  it("solo revierte el asiento de desembolso (nunca un abono, un gasto o una entrada)", () => {
    expect(() => disbursementReversalOf({ ...disbursement, kind: "EXPENSE" }, REASON)).toThrow(DomainError);
    expect(() => disbursementReversalOf({ ...disbursement, direction: "IN" }, REASON)).toThrow(DomainError);
  });
});

describe("carriesDebt", () => {
  it("A3: un crédito anulado no es deuda; los demás estados sí cuentan en su cartera", () => {
    expect(carriesDebt("CANCELLED")).toBe(false);
    expect(carriesDebt("ACTIVE")).toBe(true);
    expect(carriesDebt("DEFAULTED")).toBe(true);
    expect(carriesDebt("SETTLED")).toBe(true);
  });
});
