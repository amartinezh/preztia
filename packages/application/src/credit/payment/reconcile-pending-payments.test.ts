import { describe, it, expect } from "vitest";
import type { PixReceiptData } from "@preztiaos/domain";
import type { OutboundTextSender } from "../../conversations/text/ports";
import type { ActiveCreditPortfolio, ActiveTenantBankAccount, BankVerificationResult } from "./ports";
import {
  ReconcilePendingPaymentsHandler,
  type PendingPayment,
  type ReconciliationRepository,
} from "./reconcile-pending-payments";

const PIX: PixReceiptData = {
  amountMinor: 24000,
  currency: "BRL",
  paidAt: null,
  payerName: null,
  payerTaxId: null,
  payerBankName: null,
  receiverName: null,
  receiverPixKey: "pix@preztia.co",
  endToEndId: "E1",
  txid: null,
  raw: {},
};

const PENDING: PendingPayment = {
  id: "pay-1",
  creditId: "credit-1",
  channelId: null,
  payerPhone: "5537900000001",
  pix: PIX,
  reconciliationAttempts: 1,
};

const PORTFOLIO: ActiveCreditPortfolio = {
  creditId: "credit-1",
  currency: "BRL",
  installments: [{ id: "i1", seq: 1, dueDate: "2026-06-10", amountDueMinor: 30000, paidMinor: 0, status: "PENDING" }],
};

type Verification = Parameters<ReconciliationRepository["applyVerification"]>[0];

class FakeReconciliation implements ReconciliationRepository {
  verified: Verification[] = [];
  async listUnverified() {
    return { items: [PENDING], nextCursor: null };
  }
  async loadPortfolio() {
    return PORTFOLIO;
  }
  async applyVerification(input: Verification) {
    this.verified.push(input);
  }
  async keepPending() {}
  async flagSuspectedFraud() {}
}

const INTER_ACCOUNT: ActiveTenantBankAccount = { countryCode: "BR", bankCode: "INTER", unverifiedPolicy: "HOLD" };

function handler(
  repo: FakeReconciliation,
  bank: BankVerificationResult,
  accounts: readonly ActiveTenantBankAccount[] = [INTER_ACCOUNT],
) {
  return new ReconcilePendingPaymentsHandler(
    repo,
    { listForVerification: async () => accounts },
    { verify: async () => bank },
    { sendText: async () => {} } as OutboundTextSender,
    3,
    { byTenant: async () => "es", byChannel: async () => "es" },
  );
}

const CONFIRMED_24000: BankVerificationResult = {
  verification: { status: "confirmed", bankAmountMinor: 24000, bankPaidAt: null },
};

describe("ReconcilePendingPaymentsHandler", () => {
  it("el banco confirma otro monto: se acredita el del banco y lo leído queda como evidencia", async () => {
    const repo = new FakeReconciliation();
    await handler(repo, { verification: { status: "confirmed", bankAmountMinor: 25000, bankPaidAt: null } }).execute({
      tenantId: "t1",
    });

    const verification = repo.verified[0]!;
    expect(verification.creditedAmountMinor).toBe(25000);
    expect(verification.allocation.allocations.reduce((a, x) => a + x.amountMinor, 0)).toBe(25000);
    expect(verification.events[0]?.payload).toMatchObject({ extractedAmountMinor: 24000, bankAmountMinor: 25000 });
  });

  it("montos iguales: sin evidencia de diferencia", async () => {
    const repo = new FakeReconciliation();
    await handler(repo, { verification: { status: "confirmed", bankAmountMinor: 24000, bankPaidAt: null } }).execute({
      tenantId: "t1",
    });

    expect(repo.verified[0]!.creditedAmountMinor).toBe(24000);
    expect(repo.verified[0]!.events[0]?.payload).not.toHaveProperty("extractedAmountMinor");
  });

  /**
   * Especificación (Gherkin):
   *   Dado que ninguna cuenta bancaria del tenant tiene la verificación de pagos activa
   *   Cuando el operador concilia los pagos pendientes
   *   Entonces no se consulta ni se toca ningún pago
   *   Y el resumen informa 0 cuentas consultadas (la pantalla lo distingue de "nada pendiente").
   */
  it("sin cuentas con verificación activa: no procesa pagos e informa 0 cuentas", async () => {
    const repo = new FakeReconciliation();
    const summary = await handler(repo, CONFIRMED_24000, []).execute({ tenantId: "t1" });

    expect(summary).toEqual({ verificationAccounts: 0, processed: 0, verified: 0, stillPending: 0, flagged: 0 });
    expect(repo.verified).toEqual([]);
  });

  it("con cuentas activas: informa cuántas consultó junto al conteo de pagos", async () => {
    const repo = new FakeReconciliation();
    const summary = await handler(repo, CONFIRMED_24000, [INTER_ACCOUNT, { ...INTER_ACCOUNT, bankCode: "PICPAY" }]).execute({
      tenantId: "t1",
    });

    expect(summary).toEqual({ verificationAccounts: 2, processed: 1, verified: 1, stillPending: 0, flagged: 0 });
  });
});
