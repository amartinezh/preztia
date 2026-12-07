import { randomUUID } from 'node:crypto';
import {
  ListAssistedRemindersHandler,
  RecordAssistedReminderHandler,
  reminderReadiness,
  type ReminderOperator,
} from '@preztiaos/application';
import type { ClientLanguage } from '@preztiaos/domain';
import { CashBoxDrizzleRepository } from '../cash/cash-box.repository';
import { CreditDrizzleRepository } from '../credit/credit.repository';
import { tenantStorage } from '../tenancy/tenant-context';
import { AssistedRemindersRepository } from './assisted-reminders.repository';
import { CollectionAuditLogAdapter } from './collection-audit.log';
import { DueCreditsRepository } from './due-credits.repository';
import { ReminderIdempotencyRepository } from './reminder-idempotency.repository';
import { DeliveryFailureLog } from '../messaging/delivery-failure.log';
import { owner, cleanupTenant, closeOwner, hasDb } from '../../test/db-helpers';

// Envío asistido + ventana de 24 h contra Postgres real con RLS: alcance por rol (cartera del
// cobrador, subárbol del coordinador, todo para el ADMIN), instante del último mensaje del cliente
// por el canal elegido y "ya enviado hoy" leído de la bitácora del día de negocio del tenant.
const describeDb = hasDb() ? describe : describe.skip;

const boxes = new CashBoxDrizzleRepository();
const credits = new CreditDrizzleRepository();
const reader = new AssistedRemindersRepository();
const dueCredits = new DueCreditsRepository();
const idempotency = new ReminderIdempotencyRepository();
const audit = new CollectionAuditLogAdapter();
const portugues = {
  byTenant: () => Promise.resolve<ClientLanguage>('pt-BR'),
  byChannel: () => Promise.resolve<ClientLanguage>('pt-BR'),
};

const CURRENCY = 'BRL';
const INSTALLMENT = 4_000;
const HOUR = 3_600_000;
const PAST_DUE = ['2026-01-05', '2026-01-06'];
const FUTURE = ['2099-01-05'];

interface Fixture {
  tenant: string;
  admin: string;
  collector: string;
  channel: string;
  creditA: string; // norte, cartera del cobrador, escribió hace 2 h
  creditB: string; // norte, escribió hace 30 h
  creditC: string; // sur, nunca escribió
  creditD: string; // norte, sin cuota vencida (no aparece)
}

const randomDigits = (n: number) =>
  Array.from({ length: n }, () => Math.floor(Math.random() * 10)).join('');

async function seedCredit(
  f: { tenant: string; admin: string; office: string },
  zoneId: string,
  firstName: string,
  dueDates: string[],
) {
  const borrowerId = randomUUID();
  const phone = `55319${randomDigits(8)}`;
  await owner()`INSERT INTO borrower (id, tenant_id, national_id, first_name, last_name, address, phone)
    VALUES (${borrowerId}, ${f.tenant}, ${borrowerId.slice(0, 8)}, ${firstName}, 'Prueba', 'Rua 1', ${phone})`;
  const id = randomUUID();
  await tenantStorage.run({ tenantId: f.tenant }, () =>
    credits.save(
      {
        id,
        tenantId: f.tenant,
        borrowerId,
        zoneId,
        principalMinor: INSTALLMENT * dueDates.length,
        interestPct: 0,
        installmentsCount: dueDates.length,
        frequency: 'DAILY',
        currency: CURRENCY,
        startDate: '2026-01-04',
        endDate: dueDates[dueDates.length - 1],
      },
      dueDates.map((dueDate, i) => ({
        seq: i + 1,
        amountDueMinor: INSTALLMENT,
        dueDate,
      })),
      { cashBoxId: f.office, grantedBy: f.admin },
    ),
  );
  return { id, borrowerId, phone };
}

async function inboundFrom(
  tenant: string,
  channel: string,
  phone: string,
  hoursAgo: number,
) {
  const at = new Date(Date.now() - hoursAgo * HOUR).toISOString();
  await owner()`INSERT INTO conversation_message (tenant_id, channel_id, applicant_phone, direction, kind, body, created_at)
    VALUES (${tenant}, ${channel}, ${phone}, 'INBOUND', 'text', 'Olá', ${at}::timestamptz)`;
}

async function seed(): Promise<Fixture> {
  const db = owner();
  const tenant = randomUUID();
  const [root, norte, sur, admin, collector] = [
    randomUUID(),
    randomUUID(),
    randomUUID(),
    randomUUID(),
    randomUUID(),
  ];
  // Número oficial heredado del tenant: el canal elegido cuando la zona no tiene uno propio.
  const channel = `9${randomDigits(14)}`;
  await db`INSERT INTO tenant_config (tenant_id, whatsapp_phone_number_id, currency, operational_settings, collection_reminder_settings)
    VALUES (${tenant}, ${channel}, ${CURRENCY}, ${db.json({ timeZone: 'America/Sao_Paulo' })},
            ${db.json({ pixKey: 'pix@empresa.com.br', enabled: false, sendHourLocal: 8 })})`;
  // La caja de la oficina vive en la raíz: la pueden usar ambas zonas hijas.
  await db`INSERT INTO zone (id, tenant_id, parent_zone_id, path, name) VALUES (${root}, ${tenant}, NULL, 'brasil', 'Brasil')`;
  await db`INSERT INTO zone (id, tenant_id, parent_zone_id, path, name) VALUES (${norte}, ${tenant}, ${root}, 'brasil.norte', 'Norte')`;
  await db`INSERT INTO zone (id, tenant_id, parent_zone_id, path, name) VALUES (${sur}, ${tenant}, ${root}, 'brasil.sur', 'Sur')`;
  for (const [id, role, label] of [
    [admin, 'ADMIN', 'admin'],
    [collector, 'COLLECTOR', 'ana'],
  ] as const) {
    await db`INSERT INTO app_user (id, tenant_id, email, password_hash, role, zone_paths)
      VALUES (${id}, ${tenant}, ${`${label}-${id}@t.test`}, 'x', ${role}, ${['brasil.norte']})`;
  }
  const office = await boxes.create(tenant, {
    type: 'CASH',
    name: 'Oficina',
    zoneId: root,
  });
  await db`INSERT INTO cash_transaction (tenant_id, cash_box_id, direction, kind, amount_minor, currency, reason)
    VALUES (${tenant}, ${office.id}, 'IN', 'ADJUSTMENT', 10000000, ${CURRENCY}, 'saldo inicial de prueba')`;
  const base = { tenant, admin, office: office.id };
  const a = await seedCredit(base, norte, 'Amanda', PAST_DUE);
  const b = await seedCredit(base, norte, 'Beatriz', PAST_DUE);
  const c = await seedCredit(base, sur, 'Carla', PAST_DUE);
  const d = await seedCredit(base, norte, 'Daniela', FUTURE);
  await db`INSERT INTO collector_client (tenant_id, collector_id, borrower_id, assigned_by)
    VALUES (${tenant}, ${collector}, ${a.borrowerId}, ${admin})`;
  await inboundFrom(tenant, channel, a.phone, 2);
  await inboundFrom(tenant, channel, b.phone, 30);
  return {
    tenant,
    admin,
    collector,
    channel,
    creditA: a.id,
    creditB: b.id,
    creditC: c.id,
    creditD: d.id,
  };
}

const operator = (
  f: Fixture,
  role: ReminderOperator['role'],
  zonePaths: string[],
): ReminderOperator => ({
  userId: role === 'COLLECTOR' ? f.collector : f.admin,
  role,
  zonePaths,
});

const listFor = (f: Fixture, op: ReminderOperator) =>
  new ListAssistedRemindersHandler(reader, portugues).execute({
    tenantId: f.tenant,
    operator: op,
    page: 1,
    pageSize: 50,
  });

describeDb('Envío asistido de recordatorios (integración)', () => {
  const fixtures: Fixture[] = [];
  async function setup(): Promise<Fixture> {
    const f = await seed();
    fixtures.push(f);
    return f;
  }

  afterAll(async () => {
    const db = owner();
    for (const f of fixtures) {
      await db`DELETE FROM conversation_message WHERE tenant_id = ${f.tenant}`;
      await db`DELETE FROM collector_client WHERE tenant_id = ${f.tenant}`;
      await db`DELETE FROM idempotency_key WHERE tenant_id = ${f.tenant}`;
      await cleanupTenant(f.tenant);
      await db`DELETE FROM audit_log WHERE tenant_id = ${f.tenant}`;
      await db`DELETE FROM borrower WHERE tenant_id = ${f.tenant}`;
      await db`DELETE FROM app_user WHERE tenant_id = ${f.tenant}`;
      await db`DELETE FROM zone WHERE tenant_id = ${f.tenant}`;
    }
    await closeOwner();
  });

  it('cada rol ve SU alcance; sin cuota a hoy no aparece', async () => {
    const f = await setup();

    const admin = await listFor(f, operator(f, 'ADMIN', []));
    const collector = await listFor(
      f,
      operator(f, 'COLLECTOR', ['brasil.norte']),
    );
    const coordinatorSur = await listFor(
      f,
      operator(f, 'COORDINATOR', ['brasil.sur']),
    );

    expect(admin.items.map((i) => i.creditId).sort()).toEqual(
      [f.creditA, f.creditB, f.creditC].sort(),
    );
    expect(admin).toMatchObject({
      total: 3,
      pendingCount: 3,
      pixConfigured: true,
    });
    expect(collector.items.map((i) => i.creditId)).toEqual([f.creditA]);
    expect(coordinatorSur.items.map((i) => i.creditId)).toEqual([f.creditC]);
    expect(admin.items[0]?.message).toContain('pix@empresa.com.br');
  });

  it('con titular y ciudad en la config: el mensaje lleva el Pix copia e cola al final', async () => {
    const f = await setup();
    await owner()`UPDATE tenant_config
      SET collection_reminder_settings = collection_reminder_settings
        || ${owner().json({ pixReceiverName: 'Preztia Cobranças', pixReceiverCity: 'Divinópolis' })}
      WHERE tenant_id = ${f.tenant}`;

    const admin = await listFor(f, operator(f, 'ADMIN', []));

    const message = admin.items[0]?.message ?? '';
    expect(message).toContain('Pix copia e cola');
    expect(message).toMatch(
      /\n\n000201\S*5917Preztia Cobrancas6011Divinopolis\S+$/,
    );
  });

  it('un crédito fuera del alcance no se encuentra (ni se puede registrar)', async () => {
    const f = await setup();
    const record = new RecordAssistedReminderHandler(
      reader,
      idempotency,
      audit,
    );

    await expect(
      reader.findInScope({
        tenantId: f.tenant,
        operator: operator(f, 'COORDINATOR', ['brasil.sur']),
        creditId: f.creditA,
      }),
    ).resolves.toBeNull();
    await expect(
      record.execute({
        tenantId: f.tenant,
        operator: operator(f, 'COLLECTOR', ['brasil.norte']),
        creditId: f.creditB,
      }),
    ).rejects.toThrow('Crédito no encontrado');
  });

  it('la ventana de 24 h sale del último mensaje del cliente por el canal elegido', async () => {
    const f = await setup();

    const targets = await dueCredits.listDue(f.tenant);
    const byCredit = new Map(targets.map((t) => [t.creditId, t]));
    const now = new Date();

    const noTemplates = { templateAvailable: false };
    const withTemplates = { templateAvailable: true };

    expect(byCredit.get(f.creditA)).toMatchObject({ channelId: f.channel });
    expect(byCredit.get(f.creditA)?.lastInboundAt).not.toBeNull();
    expect(
      reminderReadiness(byCredit.get(f.creditA)!, now, noTemplates),
    ).toMatchObject({ ready: true, delivery: 'FREE_FORM' });
    expect(
      reminderReadiness(byCredit.get(f.creditB)!, now, noTemplates),
    ).toEqual({ ready: false, reason: 'OUTSIDE_SERVICE_WINDOW' });
    expect(
      reminderReadiness(byCredit.get(f.creditB)!, now, withTemplates),
    ).toMatchObject({ ready: true, delivery: 'TEMPLATE' });
    expect(byCredit.get(f.creditC)?.lastInboundAt).toBeNull();
    expect(byCredit.has(f.creditD)).toBe(false);

    // pt-BR tiene plantillas aprobadas: el número oficial llega también a quien está fuera.
    const admin = await listFor(f, operator(f, 'ADMIN', []));
    const blockOf = (id: string) =>
      admin.items.find((i) => i.creditId === id)?.officialBlock;
    expect(blockOf(f.creditA)).toBeNull();
    expect(blockOf(f.creditB)).toBeNull();
    expect(blockOf(f.creditC)).toBeNull();
  });

  it('separa el atraso: lo vencido antes de hoy es atraso; sin cuota de hoy, todo es atraso', async () => {
    const f = await setup();

    const targets = await dueCredits.listDue(f.tenant);
    const a = targets.find((t) => t.creditId === f.creditA);

    // Las dos cuotas del fixture vencieron en enero: todo lo debido es atraso.
    expect(a).toMatchObject({
      dueMinor: INSTALLMENT * PAST_DUE.length,
      arrearsMinor: INSTALLMENT * PAST_DUE.length,
    });
  });

  it('un recordatorio por plantilla que Meta NO entrega vuelve a pendiente con el motivo', async () => {
    const f = await setup();
    await audit.recordReminderSent({
      tenantId: f.tenant,
      creditId: f.creditB,
      actorId: null,
      trigger: 'CRON',
      dueMinor: INSTALLMENT,
      currency: CURRENCY,
      delivery: 'TEMPLATE',
      messageId: `wamid.${f.creditB}`,
    });

    const sent = await listFor(f, operator(f, 'ADMIN', []));
    const itemB = () => sent.items.find((i) => i.creditId === f.creditB);
    expect(itemB()).toMatchObject({
      remindedToday: true,
      remindedVia: 'OFFICIAL',
      deliveryFailure: null,
    });
    expect(sent.pendingCount).toBe(2);

    await new DeliveryFailureLog().record({
      channelId: f.channel,
      messageId: `wamid.${f.creditB}`,
      code: 131026,
      title: 'Message undeliverable',
    });

    const after = await listFor(f, operator(f, 'ADMIN', []));
    expect(after.items.find((i) => i.creditId === f.creditB)).toMatchObject({
      remindedToday: false,
      remindedVia: null,
      deliveryFailure: 'Message undeliverable',
    });
    expect(after.pendingCount).toBe(3);
  });

  it('tras el envío asistido: queda auditado, pasa al final como enviado y reserva el día', async () => {
    const f = await setup();
    const record = new RecordAssistedReminderHandler(
      reader,
      idempotency,
      audit,
    );

    await expect(
      record.execute({
        tenantId: f.tenant,
        operator: operator(f, 'COLLECTOR', ['brasil.norte']),
        creditId: f.creditA,
      }),
    ).resolves.toEqual({ recorded: true });

    const admin = await listFor(f, operator(f, 'ADMIN', []));
    expect(admin.pendingCount).toBe(2);
    expect(admin.items[admin.items.length - 1]).toMatchObject({
      creditId: f.creditA,
      remindedToday: true,
    });
    const [entry] = await owner()`SELECT actor_id, payload FROM audit_log
      WHERE tenant_id = ${f.tenant} AND entity_id = ${f.creditA}`;
    expect(entry).toMatchObject({
      actor_id: f.collector,
      payload: { trigger: 'ASSISTED' },
    });
    // El automático ya no puede reservar ese día para el mismo crédito.
    const today = admin.date;
    await expect(
      idempotency.claimDailyReminder({
        tenantId: f.tenant,
        creditId: f.creditA,
        date: today,
      }),
    ).resolves.toBe(false);
  });
});
