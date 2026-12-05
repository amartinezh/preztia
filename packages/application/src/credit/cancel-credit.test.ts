import { describe, it, expect } from "vitest";
import { DomainError, NotFoundError } from "@preztiaos/domain";

import {
  CancelCreditHandler,
  type CancelledCredit,
  type CreditCancellationRequest,
  type CreditCancellationStore,
} from "./cancel-credit";

const NOW = new Date("2026-12-04T23:10:00.000Z");

class FakeStore implements CreditCancellationStore {
  requests: CreditCancellationRequest[] = [];
  constructor(private readonly exists = true) {}
  async cancel(request: CreditCancellationRequest): Promise<CancelledCredit | null> {
    this.requests.push(request);
    if (!this.exists) return null;
    return {
      id: request.creditId,
      cancelledAt: request.cancelledAt,
      refundedCashBoxId: "caja",
      refundedMinor: 60_000,
      cancelledStops: 0,
    };
  }
}

const cmd = { tenantId: "t", creditId: "c", cancelledBy: "admin", reason: "  Error de   digitación: era 800 " };

describe("CancelCreditHandler", () => {
  it("delega en el store con el motivo normalizado, quién anula y la hora del reloj", async () => {
    const store = new FakeStore();
    const result = await new CancelCreditHandler(store, () => NOW).execute(cmd);

    expect(store.requests).toEqual([
      { tenantId: "t", creditId: "c", cancelledBy: "admin", reason: "Error de digitación: era 800", cancelledAt: NOW },
    ]);
    expect(result).toMatchObject({ id: "c", refundedMinor: 60_000 });
  });

  it("un motivo insuficiente falla ANTES de tocar la persistencia", async () => {
    const store = new FakeStore();
    await expect(new CancelCreditHandler(store, () => NOW).execute({ ...cmd, reason: "error" })).rejects.toThrow(
      DomainError,
    );
    expect(store.requests).toHaveLength(0);
  });

  it("un crédito que no existe en el tenant es 404", async () => {
    await expect(new CancelCreditHandler(new FakeStore(false), () => NOW).execute(cmd)).rejects.toThrow(
      NotFoundError,
    );
  });
});
