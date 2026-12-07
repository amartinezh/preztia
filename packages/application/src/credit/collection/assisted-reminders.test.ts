import { describe, expect, it } from "vitest";
import { NotFoundError, type ClientLanguage } from "@preztiaos/domain";
import type { ClientLanguageResolver, OutboundRecipient, OutboundTextSender } from "../../conversations/text/ports";
import {
  ListAssistedRemindersHandler,
  RecordAssistedReminderHandler,
  type AssistedReminderCandidate,
  type AssistedReminderReader,
  type ReminderOperator,
} from "./assisted-reminders";
import type { CollectionAuditLog, CollectionReminderTrigger, ReminderIdempotencyStore } from "./ports";
import { SendCollectionReminderHandler } from "./send-collection-reminder";

const TENANT = "11111111-1111-1111-1111-111111111111";
const NOW = new Date("2026-12-05T11:00:00.000Z");
const HOUR = 3_600_000;
const hoursAgo = (h: number) => new Date(NOW.getTime() - h * HOUR).toISOString();
const WHATSAPP = "1521221661076430";
const TELEGRAM = "tg:7012345678";
const OPERATOR: ReminderOperator = { userId: "u-collector", role: "COLLECTOR", zonePaths: ["brasil"] };

const candidate = (overrides: Partial<AssistedReminderCandidate> = {}): AssistedReminderCandidate => ({
  creditId: "c-1",
  firstName: "Amanda",
  borrowerName: "Amanda Souza",
  phone: "5531999990000",
  channelId: WHATSAPP,
  dueMinor: 4_000,
  arrearsMinor: 0,
  currency: "BRL",
  pixKey: "pix@empresa.com.br",
  pixReceiver: null,
  asOfDate: "2026-12-05",
  lastInboundAt: null,
  remindedToday: false,
  remindedVia: null,
  deliveryFailure: null,
  ...overrides,
});

const portugues: ClientLanguageResolver = {
  byTenant: async () => "pt-BR" as ClientLanguage,
  byChannel: async () => "pt-BR" as ClientLanguage,
};
// Español: la empresa no tiene plantillas aprobadas en ese idioma.
const espanol: ClientLanguageResolver = {
  byTenant: async () => "es" as ClientLanguage,
  byChannel: async () => "es" as ClientLanguage,
};

class MemoryIdempotency implements ReminderIdempotencyStore {
  claims = new Set<string>();
  async claimDailyReminder(input: { creditId: string; date: string }): Promise<boolean> {
    const key = `${input.creditId}:${input.date}`;
    if (this.claims.has(key)) return false;
    this.claims.add(key);
    return true;
  }
}

class SpyAudit implements CollectionAuditLog {
  entries: { creditId: string; actorId: string | null; trigger: CollectionReminderTrigger }[] = [];
  async recordReminderSent(input: {
    creditId: string;
    actorId: string | null;
    trigger: CollectionReminderTrigger;
  }): Promise<void> {
    this.entries.push({ creditId: input.creditId, actorId: input.actorId, trigger: input.trigger });
  }
}

class SpySender implements OutboundTextSender {
  sent: { to: OutboundRecipient; body: string }[] = [];
  async sendText(to: OutboundRecipient, body: string): Promise<void> {
    this.sent.push({ to, body });
  }
}

/** Lector en memoria: `inScope` es lo que el operador puede ver (la infraestructura lo acota). */
function readerOf(inScope: AssistedReminderCandidate[], pixConfigured = true): AssistedReminderReader {
  return {
    listInScope: async () => ({
      asOfDate: "2026-12-05",
      pixConfigured,
      items: inScope,
      total: inScope.length,
      pendingCount: inScope.filter((c) => !c.remindedToday).length,
    }),
    findInScope: async ({ creditId }) => inScope.find((c) => c.creditId === creditId) ?? null,
  };
}

describe("ListAssistedRemindersHandler", () => {
  const list = (items: AssistedReminderCandidate[], pixConfigured = true, language = portugues) =>
    new ListAssistedRemindersHandler(readerOf(items, pixConfigured), language, () => NOW).execute({
      tenantId: TENANT,
      operator: OPERATOR,
      page: 1,
      pageSize: 50,
    });

  it("arma el MISMO recordatorio del número oficial, en el idioma de atención del tenant", async () => {
    const result = await list([candidate()]);

    const message = result.items[0]?.message ?? "";
    expect(message).toContain("Olá, Amanda!");
    expect(message).toContain("R$ 40,00");
    expect(message).toContain("pix@empresa.com.br");
  });

  it("con titular y ciudad: el texto único lleva el Pix copia e cola al final (wa.me es un solo mensaje)", async () => {
    const result = await list([candidate({ pixReceiver: { name: "Preztia", city: "Divinopolis" } })]);

    const message = result.items[0]?.message ?? "";
    expect(message).toContain("Pix copia e cola");
    expect(message).toMatch(/\n\n000201\S+$/);
  });

  it("explica por qué el número oficial no puede enviarlo (misma regla que el envío)", async () => {
    const candidates = [
      candidate({ creditId: "fuera", lastInboundAt: hoursAgo(30) }),
      candidate({ creditId: "dentro", lastInboundAt: hoursAgo(1) }),
      candidate({ creditId: "telegram", channelId: TELEGRAM }),
      candidate({ creditId: "sin-canal", channelId: null }),
    ];

    const sinPlantillas = await list(candidates, true, espanol);
    const conPlantillas = await list(candidates, true, portugues);

    expect(sinPlantillas.items.map((i) => [i.creditId, i.officialBlock])).toEqual([
      ["fuera", "OUTSIDE_SERVICE_WINDOW"],
      ["dentro", null],
      ["telegram", null],
      ["sin-canal", "NO_REACHABLE_CHANNEL"],
    ]);
    // Con plantillas aprobadas, el número oficial SÍ llega a quien está fuera de la ventana.
    expect(conPlantillas.items.map((i) => [i.creditId, i.officialBlock])).toEqual([
      ["fuera", null],
      ["dentro", null],
      ["telegram", null],
      ["sin-canal", "NO_REACHABLE_CHANNEL"],
    ]);
  });

  it("muestra por dónde salió el de hoy y si Meta no lo entregó", async () => {
    const result = await list([
      candidate({ creditId: "oficial", remindedToday: true, remindedVia: "OFFICIAL" }),
      candidate({ creditId: "fallo", deliveryFailure: "Message undeliverable" }),
    ]);

    expect(result.items.map((i) => [i.creditId, i.remindedToday, i.remindedVia, i.deliveryFailure])).toEqual([
      ["oficial", true, "OFFICIAL", null],
      ["fallo", false, null, "Message undeliverable"],
    ]);
  });

  it("sin llave PIX no inventa un mensaje: lo deja vacío y lo informa", async () => {
    const result = await list([candidate({ pixKey: null })], false);

    expect(result.pixConfigured).toBe(false);
    expect(result.items[0]).toMatchObject({ message: null, officialBlock: "NO_PIX_KEY" });
  });

  it("conserva paginación, total y pendientes del read model", async () => {
    const result = await list([candidate(), candidate({ creditId: "c-2", remindedToday: true })]);

    expect(result).toMatchObject({ page: 1, pageSize: 50, total: 2, pendingCount: 1, date: "2026-12-05" });
    expect(result.items.map((i) => i.remindedToday)).toEqual([false, true]);
  });
});

describe("RecordAssistedReminderHandler", () => {
  function setup(inScope: AssistedReminderCandidate[]) {
    const reader = readerOf(inScope);
    const idempotency = new MemoryIdempotency();
    const audit = new SpyAudit();
    const record = new RecordAssistedReminderHandler(reader, idempotency, audit);
    return { reader, idempotency, audit, record };
  }

  it("audita el envío asistido con el actor y reserva el día del crédito", async () => {
    const { record, idempotency, audit } = setup([candidate()]);

    await expect(record.execute({ tenantId: TENANT, operator: OPERATOR, creditId: "c-1" })).resolves.toEqual({
      recorded: true,
    });
    expect(audit.entries).toEqual([{ creditId: "c-1", actorId: "u-collector", trigger: "ASSISTED" }]);
    expect(idempotency.claims.has("c-1:2026-12-05")).toBe(true);
  });

  it("un recordatorio por crédito y día: tras el asistido, el número oficial ya no le escribe hoy", async () => {
    const target = candidate({ lastInboundAt: hoursAgo(1) }); // el oficial SÍ podría enviarlo
    const { record, idempotency, audit, reader } = setup([target]);
    const sender = new SpySender();
    const official = new SendCollectionReminderHandler(
      { listDue: async () => [target], findDueCredit: async () => target },
      sender,
      idempotency,
      audit,
      portugues,
      { sendTemplate: async () => ({ messageId: "wamid.1" }) },
      () => NOW,
    );

    await record.execute({ tenantId: TENANT, operator: OPERATOR, creditId: "c-1" });
    const automatic = await official.sendToTarget(TENANT, target);

    expect(automatic).toMatchObject({ sent: false, reason: "ALREADY_SENT_TODAY" });
    expect(sender.sent).toHaveLength(0);
    expect(await reader.findInScope({ tenantId: TENANT, operator: OPERATOR, creditId: "c-1" })).not.toBeNull();
  });

  it("un crédito fuera del alcance del operador falla rápido, sin reservar ni auditar", async () => {
    const { record, idempotency, audit } = setup([candidate()]);

    await expect(
      record.execute({ tenantId: TENANT, operator: OPERATOR, creditId: "ajeno" }),
    ).rejects.toThrow(NotFoundError);
    expect(idempotency.claims.size).toBe(0);
    expect(audit.entries).toHaveLength(0);
  });

  it("si el cliente ya no debe nada hoy, no registra nada", async () => {
    const { record, idempotency, audit } = setup([candidate({ dueMinor: 0 })]);

    await expect(record.execute({ tenantId: TENANT, operator: OPERATOR, creditId: "c-1" })).resolves.toEqual({
      recorded: false,
      reason: "NOTHING_DUE",
    });
    expect(idempotency.claims.size).toBe(0);
    expect(audit.entries).toHaveLength(0);
  });
});
