import { randomUUID } from 'node:crypto';
import {
  CancelCreditHandler,
  GrantCreditHandler,
} from '@preztiaos/application';
import { ConflictError } from '@preztiaos/domain';
import { CashBoxDrizzleRepository } from '../cash/cash-box.repository';
import { CashPaymentDrizzleRepository } from '../payments/cash-payment.repository';
import { tenantStorage } from '../tenancy/tenant-context';
import { AccountsQueryRepository } from './accounts-query.repository';
import { BorrowerPolicyRepository } from './borrower-policy.repository';
import { CreditCancellationDrizzleRepository } from './credit-cancellation.repository';
import { CreditDrizzleRepository } from './credit.repository';
import {
  owner,
  cleanupTenant,
  closeOwner,
  hasDb,
  seedBorrower,
} from '../../test/db-helpers';

// Anulación de un crédito mal otorgado contra Postgres real con RLS (rol `app`, que NO puede
// editar ni borrar el libro): el crédito queda CANCELLED con quién/cuándo/por qué, su desembolso
// vuelve a la caja de origen con un asiento compensatorio y nada más cambia si la regla no se cumple.
const describeDb = hasDb() ? describe : describe.skip;

const boxes = new CashBoxDrizzleRepository();
const cashPayments = new CashPaymentDrizzleRepository();
const accounts = new AccountsQueryRepository();
const grant = new GrantCreditHandler(
  new CreditDrizzleRepository(),
  new BorrowerPolicyRepository(),
);
const cancel = new CancelCreditHandler(
  new CreditCancellationDrizzleRepository(),
);

const CURRENCY = 'COP';
const OFFICE_FUNDS = 300_000;
const WRONG_PRINCIPAL = 60_000;
const RIGHT_PRINCIPAL = 80_000;
// Cupo que admite un crédito vigente pero no dos a la vez (60.000 al 20 % = 72.000 de saldo).
const CREDIT_LIMIT = 150_000;
const REASON = 'Error de digitación: era 800, no 600';

interface Fixture {
  tenant: string;
  zone: string;
  admin: string;
  collector: string;
  borrower: string;
  office: string;
}

async function seed(): Promise<Fixture> {
  const db = owner();
  const f = {
    tenant: randomUUID(),
    zone: randomUUID(),
    admin: randomUUID(),
    collector: randomUUID(),
  };
  await db`INSERT INTO zone (id, tenant_id, parent_zone_id, path, name) VALUES (${f.zone}, ${f.tenant}, NULL, 'brasil', 'Brasil')`;
  await db`INSERT INTO app_user (id, tenant_id, email, password_hash, role, zone_paths, display_name) VALUES
    (${f.admin}, ${f.tenant}, ${`a-${f.admin}@t.test`}, 'x', 'ADMIN', ${['brasil']}, 'Dueña'),
    (${f.collector}, ${f.tenant}, ${`c-${f.collector}@t.test`}, 'x', 'COLLECTOR', ${['brasil']}, NULL)`;
  const office = await boxes.create(f.tenant, {
    type: 'CASH',
    name: 'Oficina',
    zoneId: f.zone,
  });
  await boxes.create(f.tenant, {
    type: 'CASH',
    name: 'Ruta',
    assignedTo: f.collector,
    zoneId: f.zone,
  });
  await db`INSERT INTO cash_transaction (tenant_id, cash_box_id, zone_id, direction, kind, amount_minor, currency, reason)
    VALUES (${f.tenant}, ${office.id}, ${f.zone}, 'IN', 'ADJUSTMENT', ${OFFICE_FUNDS}, ${CURRENCY}, 'fondeo')`;
  const borrower = await seedBorrower(f.tenant, {
    creditLimitMinor: CREDIT_LIMIT,
  });
  return { ...f, borrower, office: office.id };
}

const grantCredit = (f: Fixture, principalMinor: number) =>
  tenantStorage.run({ tenantId: f.tenant }, () =>
    grant.execute({
      tenantId: f.tenant,
      borrowerId: f.borrower,
      zoneId: f.zone,
      principalMinor,
      interestPct: 200,
      installmentsCount: 20,
      currency: CURRENCY,
      fundingCashBoxId: f.office,
      grantedBy: f.admin,
      grantedByRole: 'ADMIN',
    }),
  );

const cancelCredit = (f: Fixture, creditId: string) =>
  cancel.execute({
    tenantId: f.tenant,
    creditId,
    cancelledBy: f.admin,
    reason: REASON,
  });

async function balanceOf(boxId: string): Promise<number> {
  const [row] = await owner()<{ v: string }[]>`
    SELECT COALESCE(SUM(CASE WHEN direction = 'IN' THEN amount_minor ELSE -amount_minor END), 0) AS v
    FROM cash_transaction WHERE cash_box_id = ${boxId}`;
  return Number(row.v);
}

describeDb('Anulación de un crédito (integración)', () => {
  const fixtures: Fixture[] = [];
  async function setup(): Promise<Fixture> {
    const f = await seed();
    fixtures.push(f);
    return f;
  }

  afterAll(async () => {
    const db = owner();
    for (const f of fixtures) {
      await cleanupTenant(f.tenant);
      await db`DELETE FROM borrower WHERE tenant_id = ${f.tenant}`;
      await db`DELETE FROM audit_log WHERE tenant_id = ${f.tenant}`;
      await db`DELETE FROM app_user WHERE tenant_id = ${f.tenant}`;
      await db`DELETE FROM zone WHERE tenant_id = ${f.tenant}`;
    }
    await closeOwner();
  });

  it('anula el crédito, devuelve el desembolso a su caja y conserva el cronograma y el libro', async () => {
    const f = await setup();
    const { id } = await grantCredit(f, WRONG_PRINCIPAL);
    expect(await balanceOf(f.office)).toBe(OFFICE_FUNDS - WRONG_PRINCIPAL);

    const result = await cancelCredit(f, id);

    expect(result).toMatchObject({
      id,
      refundedCashBoxId: f.office,
      refundedMinor: WRONG_PRINCIPAL,
      cancelledStops: 0,
    });
    expect(await balanceOf(f.office)).toBe(OFFICE_FUNDS);
    const db = owner();
    const [credit] = await db<
      { status: string; cancelled_by: string; cancel_reason: string }[]
    >`SELECT status, cancelled_by, cancel_reason FROM credit WHERE id = ${id}`;
    expect(credit).toEqual({
      status: 'CANCELLED',
      cancelled_by: f.admin,
      cancel_reason: REASON,
    });
    // El libro conserva el desembolso y suma su reverso, con la misma zona (A2).
    const ledger = await db<
      {
        kind: string;
        direction: string;
        amount_minor: string;
        zone_id: string;
      }[]
    >`SELECT kind, direction, amount_minor, zone_id FROM cash_transaction
      WHERE credit_id = ${id} ORDER BY created_at`;
    expect(ledger).toEqual([
      {
        kind: 'DISBURSEMENT',
        direction: 'OUT',
        amount_minor: String(WRONG_PRINCIPAL),
        zone_id: f.zone,
      },
      {
        kind: 'DISBURSEMENT_REVERSAL',
        direction: 'IN',
        amount_minor: String(WRONG_PRINCIPAL),
        zone_id: f.zone,
      },
    ]);
    const [{ n }] = await db<{ n: number }[]>`
      SELECT count(*)::int AS n FROM installment WHERE credit_id = ${id}`;
    expect(n).toBe(20);
    const [audit] = await db<
      { actor_id: string; payload: { refundedMinor: number } }[]
    >`
      SELECT actor_id, payload FROM audit_log WHERE tenant_id = ${f.tenant} AND action = 'CANCEL credit'`;
    expect(audit).toMatchObject({
      actor_id: f.admin,
      payload: { refundedMinor: WRONG_PRINCIPAL },
    });
  });

  it('el detalle del crédito anulado no muestra deuda ni atraso, y dice quién, cuándo y por qué', async () => {
    const f = await setup();
    const { id } = await grantCredit(f, WRONG_PRINCIPAL);
    await cancelCredit(f, id);

    const detail = await accounts.getAccountDetail({
      tenantId: f.tenant,
      creditId: id,
    });

    expect(detail).toMatchObject({
      status: 'CANCELLED',
      outstandingMinor: 0,
      daysOverdue: 0,
      cancellation: { cancelledByName: 'Dueña', reason: REASON },
    });
    expect(detail!.installments.every((i) => i.status !== 'OVERDUE')).toBe(
      true,
    );
  });

  it('anular libera el cupo: el crédito correcto se otorga enseguida', async () => {
    const f = await setup();
    const wrong = await grantCredit(f, WRONG_PRINCIPAL);
    // Sin anular, el saldo del primero (72.000) + 80.000 supera el cupo de 150.000.
    await expect(grantCredit(f, RIGHT_PRINCIPAL)).rejects.toBeInstanceOf(
      ConflictError,
    );

    await cancelCredit(f, wrong.id);
    const right = await grantCredit(f, RIGHT_PRINCIPAL);

    expect(right.installments).toBe(20);
    expect(await balanceOf(f.office)).toBe(OFFICE_FUNDS - RIGHT_PRINCIPAL);
  });

  it('anular dos veces es 409 y no devuelve el dinero dos veces', async () => {
    const f = await setup();
    const { id } = await grantCredit(f, WRONG_PRINCIPAL);
    await cancelCredit(f, id);

    await expect(cancelCredit(f, id)).rejects.toMatchObject({
      code: 'CREDIT_ALREADY_CANCELLED',
    });
    expect(await balanceOf(f.office)).toBe(OFFICE_FUNDS);
  });

  it('con un abono ya no se anula (409) y nada cambia', async () => {
    const f = await setup();
    const { id } = await grantCredit(f, WRONG_PRINCIPAL);
    await cashPayments.register({
      tenantId: f.tenant,
      creditId: id,
      amountMinor: 3_600,
      idempotencyKey: null,
      receivedBy: f.collector,
    });

    await expect(cancelCredit(f, id)).rejects.toMatchObject({
      code: 'CREDIT_HAS_PAYMENTS',
    });
    const [credit] = await owner()<
      { status: string; cancelled_at: Date | null }[]
    >`
      SELECT status, cancelled_at FROM credit WHERE id = ${id}`;
    expect(credit).toEqual({ status: 'ACTIVE', cancelled_at: null });
    expect(await balanceOf(f.office)).toBe(OFFICE_FUNDS - WRONG_PRINCIPAL);
  });

  it('un crédito anulado no recibe abonos (409 CREDIT_CANCELLED, sin pago ni asiento)', async () => {
    const f = await setup();
    const { id } = await grantCredit(f, WRONG_PRINCIPAL);
    await cancelCredit(f, id);

    await expect(
      cashPayments.register({
        tenantId: f.tenant,
        creditId: id,
        amountMinor: 3_600,
        idempotencyKey: null,
        receivedBy: f.collector,
      }),
    ).rejects.toMatchObject({ code: 'CREDIT_CANCELLED' });
    const [{ n }] = await owner()<{ n: number }[]>`
      SELECT count(*)::int AS n FROM payment WHERE credit_id = ${id}`;
    expect(n).toBe(0);
  });

  it('cierra la parada de ruta abierta del crédito: el cobrador no va a cobrarlo', async () => {
    const f = await setup();
    const { id } = await grantCredit(f, WRONG_PRINCIPAL);
    const db = owner();
    const route = randomUUID();
    await db`INSERT INTO collection_route (id, tenant_id, zone_id, service_date, created_by)
      VALUES (${route}, ${f.tenant}, ${f.zone}, CURRENT_DATE, ${f.admin})`;
    await db`INSERT INTO route_stop (tenant_id, route_id, credit_id, borrower_id, collector_id, sequence, client_name, amount_to_collect_minor, currency)
      VALUES (${f.tenant}, ${route}, ${id}, ${f.borrower}, ${f.collector}, 1, 'Cliente', 3600, ${CURRENCY})`;

    const result = await cancelCredit(f, id);

    expect(result.cancelledStops).toBe(1);
    const [stop] = await db<{ status: string; cancel_reason: string }[]>`
      SELECT status, cancel_reason FROM route_stop WHERE credit_id = ${id}`;
    expect(stop.status).toBe('CANCELLED');
    expect(stop.cancel_reason).toContain(REASON);
  });
});
