import { describe, expect, it } from "vitest";
import type { ClientLanguage } from "@preztiaos/domain";
import type { ClientLanguageResolver, OutboundTextSender } from "../../conversations/text/ports";
import type { CollectionReminderTarget, ReminderIdempotencyStore } from "./ports";
import { RunTenantCollectionRemindersHandler } from "./run-tenant-collection-reminders";
import { SendCollectionReminderHandler } from "./send-collection-reminder";

const TENANT = "11111111-1111-1111-1111-111111111111";
const NOW = new Date("2026-12-05T11:00:00.000Z");
const WHATSAPP = "1521221661076430";
const recent = new Date(NOW.getTime() - 3_600_000).toISOString();

const target = (creditId: string, overrides: Partial<CollectionReminderTarget> = {}): CollectionReminderTarget => ({
  creditId,
  firstName: "Cliente",
  phone: `55319999${creditId.padStart(5, "0")}`,
  channelId: WHATSAPP,
  dueMinor: 4_000,
  arrearsMinor: 0,
  currency: "BRL",
  pixKey: "pix@empresa.com.br",
  pixReceiver: null,
  asOfDate: "2026-12-05",
  lastInboundAt: recent,
  ...overrides,
});

const languageOf = (language: ClientLanguage): ClientLanguageResolver => ({
  byTenant: async () => language,
  byChannel: async () => language,
});
const noTemplates = { sendTemplate: async () => ({ messageId: null }) };

const alwaysClaims: ReminderIdempotencyStore = { claimDailyReminder: async () => true };

describe("RunTenantCollectionRemindersHandler", () => {
  it("cuenta cada omitido con su motivo: total = enviados + Σ omitidos por motivo", async () => {
    // Español: idioma sin plantillas aprobadas → fuera de la ventana se omite.
    const targets = [
      target("1"),
      target("2", { lastInboundAt: null }),
      target("3", { lastInboundAt: null }),
      target("4", { channelId: null }),
      target("5", { phone: "falla" }),
    ];
    const sender: OutboundTextSender = {
      sendText: async (to) => {
        if (to.recipient === "falla") throw new Error("Graph API caída");
      },
    };
    const reminder = new SendCollectionReminderHandler(
      { listDue: async () => targets, findDueCredit: async () => null },
      sender,
      alwaysClaims,
      { recordReminderSent: async () => undefined },
      languageOf("es"),
      noTemplates,
      () => NOW,
    );
    const run = new RunTenantCollectionRemindersHandler(
      { listDue: async () => targets, findDueCredit: async () => null },
      reminder,
    );

    const result = await run.run(TENANT);

    expect(result).toEqual({
      total: 5,
      sent: 1,
      skipped: 4,
      skippedByReason: { OUTSIDE_SERVICE_WINDOW: 2, NO_REACHABLE_CHANNEL: 1, ERROR: 1 },
      sentByDelivery: { FREE_FORM: 1 },
    });
    const sumByReason = Object.values(result.skippedByReason).reduce((a, n) => a + n, 0);
    expect(result.sent + sumByReason).toBe(result.total);
  });

  it("con plantillas aprobadas, quien está fuera de la ventana recibe la plantilla", async () => {
    const targets = [target("1"), target("2", { lastInboundAt: null }), target("3", { lastInboundAt: null })];
    const reminder = new SendCollectionReminderHandler(
      { listDue: async () => targets, findDueCredit: async () => null },
      { sendText: async () => undefined },
      alwaysClaims,
      { recordReminderSent: async () => undefined },
      languageOf("pt-BR"),
      { sendTemplate: async () => ({ messageId: "wamid.x" }) },
      () => NOW,
    );
    const run = new RunTenantCollectionRemindersHandler(
      { listDue: async () => targets, findDueCredit: async () => null },
      reminder,
    );

    const result = await run.run(TENANT);

    expect(result).toMatchObject({ total: 3, sent: 3, skipped: 0, sentByDelivery: { FREE_FORM: 1, TEMPLATE: 2 } });
  });
});
