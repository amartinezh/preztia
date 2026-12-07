import { Injectable } from '@nestjs/common';
import { sql, type SQL } from 'drizzle-orm';
import type {
  CollectionReminderTarget,
  DueCreditsReader,
} from '@preztiaos/application';
import type { PixReceiver } from '@preztiaos/domain';
import type { CreditCollectionPanel } from '@preztiaos/contracts';
import {
  DEFAULT_TIME_ZONE,
  channelProviderOf,
  chooseProactiveChannel,
  DEFAULT_MESSAGING_CHANNELS,
  type MessagingChannelsSettings,
} from '@preztiaos/domain';
import { withTenantTxFor, type Tx } from '../tenancy/unit-of-work';
import { channelReachableSql } from '../messaging/channel-reachability.sql';
import { REMINDER_AUDIT_ACTION } from './collection-audit.log';
import { DELIVERY_FAILURE_ACTION } from '../messaging/delivery-failure.log';

// Datos de cobranza del tenant resueltos una vez por corrida: zona horaria (para "hoy"), llave PIX,
// número heredado del tenant (respaldo cuando la zona no tiene canal) y proveedores habilitados.
export interface TenantCollectionContext {
  asOf: string; // fecha de negocio (ISO YYYY-MM-DD) en la zona horaria del tenant
  timeZone: string;
  pixKey: string | null;
  // Titular y ciudad de la cuenta que recibe; null si falta alguno (sin Pix copia e cola).
  pixReceiver: PixReceiver | null;
  fallbackChannel: string | null;
  messaging: MessagingChannelsSettings;
}

// Fila cruda del agregado de cartera por crédito (cuota a cobrar a `asOf`).
export interface DueCreditRow {
  credit_id: string;
  first_name: string;
  last_name: string | null;
  phone: string | null;
  currency: string;
  due_minor: number | string;
  // Parte de due_minor que venció ANTES de hoy (atraso).
  arrears_minor: number | string;
  // Candidatos de canal (ADR #40): el último por el que el cliente escribió y los de la zona del
  // crédito, cada uno con su alcanzabilidad calculada en SQL (sin N+1 por cliente).
  last_inbound_channel: string | null;
  // Instante (epoch ms) de ese último mensaje entrante: decide la ventana de 24 h de WhatsApp.
  last_inbound_ms: number | string | null;
  last_inbound_reachable: boolean;
  zone_whatsapp: string | null;
  zone_telegram: string | null;
  zone_telegram_reachable: boolean;
  // ¿Ya quedó hoy (día de negocio del tenant) un recordatorio en la bitácora (oficial o asistido) que
  // Meta no haya reportado como no entregado?
  reminded_today: boolean;
  // Origen (`trigger`) de ese recordatorio: CRON / MANUAL (número oficial) o ASSISTED.
  reminded_trigger: string | null;
  // Motivo de Meta si el último recordatorio de hoy no se entregó.
  delivery_failure: string | null;
}

/**
 * Read model de COBRANZA: traduce la cartera (credit + installment + borrower + canal alcanzable)
 * a objetivos de cobro "a hoy" en la zona horaria del tenant. Solo lectura, bajo el rol `app` + RLS
 * (todo va dentro de `withTenantTxFor`, así que PostgreSQL aísla al tenant). La cuota del día se
 * calcula en SQL (rendimiento del lote) con la MISMA regla que el dominio `dailyDueMinor`:
 * suma del saldo (due − paid) de las cuotas vencidas/vigentes a la fecha y no saldadas.
 */
@Injectable()
export class DueCreditsRepository implements DueCreditsReader {
  async listDue(tenantId: string): Promise<CollectionReminderTarget[]> {
    return withTenantTxFor(tenantId, async (tx) => {
      const ctx = await loadCollectionContext(tx, tenantId);
      const rows = (await tx.execute(
        dueCreditsSql(ctx, sql``),
      )) as unknown as DueCreditRow[];
      return (
        rows
          .map((row) => toReminderTarget(row, ctx))
          // Sin teléfono no hay a quién escribir; sin saldo no hay nada que cobrar. Sin canal
          // alcanzable el objetivo se conserva: el caso de uso lo cuenta como omitido con motivo.
          .filter(
            (t): t is CollectionReminderTarget => t !== null && t.dueMinor > 0,
          )
      );
    });
  }

  async findDueCredit(input: {
    tenantId: string;
    creditId: string;
  }): Promise<CollectionReminderTarget | null> {
    return withTenantTxFor(input.tenantId, async (tx) => {
      const ctx = await loadCollectionContext(tx, input.tenantId);
      const [row] = await this.queryOne(tx, ctx, input.creditId);
      if (!row) return null;
      return toReminderTarget(row, ctx);
    });
  }

  /** Panel de cobranza para la vista de Cartera (incluye créditos sin teléfono o sin saldo). */
  async getPanel(input: {
    tenantId: string;
    creditId: string;
  }): Promise<CreditCollectionPanel | null> {
    return withTenantTxFor(input.tenantId, async (tx) => {
      const ctx = await loadCollectionContext(tx, input.tenantId);
      const [row] = await this.queryOne(tx, ctx, input.creditId);
      if (!row) return null;
      return {
        creditId: row.credit_id,
        firstName: row.first_name,
        phone: row.phone,
        phoneMasked: row.phone ? maskPhone(row.phone) : null,
        dueMinor: Number(row.due_minor),
        currency: row.currency,
        pixConfigured: ctx.pixKey !== null && ctx.pixKey.length > 0,
        reachableChannel: reachableProvider(row, ctx),
      };
    });
  }

  private async queryOne(
    tx: Tx,
    ctx: TenantCollectionContext,
    creditId: string,
  ): Promise<DueCreditRow[]> {
    return (await tx.execute(
      dueCreditsSql(ctx, sql`AND c.id = ${creditId}`),
    )) as unknown as DueCreditRow[];
  }
}

/** Contexto de cobranza del tenant (hoy en su zona horaria, PIX, canal heredado, proveedores). */
export async function loadCollectionContext(
  tx: Tx,
  tenantId: string,
): Promise<TenantCollectionContext> {
  const rows = (await tx.execute(sql`
    SELECT
      (now() AT TIME ZONE coalesce(operational_settings->>'timeZone', ${DEFAULT_TIME_ZONE}))::date::text AS as_of,
      coalesce(operational_settings->>'timeZone', ${DEFAULT_TIME_ZONE}) AS time_zone,
      collection_reminder_settings->>'pixKey'  AS pix_key,
      collection_reminder_settings->>'pixReceiverName' AS pix_receiver_name,
      collection_reminder_settings->>'pixReceiverCity' AS pix_receiver_city,
      whatsapp_phone_number_id                 AS fallback_channel,
      messaging_channels                       AS messaging
    FROM tenant_config
    WHERE tenant_id = ${tenantId}
    LIMIT 1
  `)) as unknown as Array<{
    as_of: string;
    time_zone: string;
    pix_key: string | null;
    pix_receiver_name: string | null;
    pix_receiver_city: string | null;
    fallback_channel: string | null;
    messaging: Partial<MessagingChannelsSettings> | null;
  }>;
  const row = rows[0];
  return {
    // Sin fila de config aún: "hoy" en la zona horaria por defecto.
    asOf: row?.as_of ?? new Date().toISOString().slice(0, 10),
    timeZone: row?.time_zone ?? DEFAULT_TIME_ZONE,
    pixKey: row?.pix_key ?? null,
    pixReceiver:
      row?.pix_receiver_name && row.pix_receiver_city
        ? { name: row.pix_receiver_name, city: row.pix_receiver_city }
        : null,
    fallbackChannel: row?.fallback_channel ?? null,
    // Mezcla sobre los defaults: filas anteriores a la columna quedan en "solo WhatsApp".
    messaging: { ...DEFAULT_MESSAGING_CHANNELS, ...(row?.messaging ?? {}) },
  };
}

/**
 * Agregado por crédito activo: suma el saldo de las cuotas vencidas/vigentes a `asOf` y no
 * saldadas, con los candidatos de canal y si ya hubo recordatorio hoy. `filter` es un fragmento
 * `AND …` sobre `c` (credit), p. ej. un crédito concreto o el alcance del operador.
 */
export function dueCreditsSql(ctx: TenantCollectionContext, filter: SQL): SQL {
  return sql`
    WITH due AS (
      SELECT
        c.id              AS credit_id,
        c.zone_id         AS zone_id,
        b.first_name      AS first_name,
        b.last_name       AS last_name,
        b.phone           AS phone,
        c.currency        AS currency,
        coalesce(sum(
          CASE WHEN i.due_date <= ${ctx.asOf} AND i.status <> 'PAID'
               THEN i.amount_due_minor - i.paid_minor ELSE 0 END
        ), 0)::bigint     AS due_minor,
        coalesce(sum(
          CASE WHEN i.due_date < ${ctx.asOf} AND i.status <> 'PAID'
               THEN i.amount_due_minor - i.paid_minor ELSE 0 END
        ), 0)::bigint     AS arrears_minor
      FROM credit c
      JOIN borrower b ON b.id = c.borrower_id
      LEFT JOIN installment i ON i.credit_id = c.id
      WHERE c.status = 'ACTIVE' ${filter}
      GROUP BY c.id, c.zone_id, b.first_name, b.last_name, b.phone, c.currency
    ),
    reminded AS (
      -- El ÚLTIMO recordatorio de hoy por crédito, desde la medianoche del día de negocio del
      -- tenant (índice tenant_id + created_at).
      SELECT DISTINCT ON (a.entity_id)
        a.entity_id, a.payload->>'trigger' AS trigger, a.payload->>'messageId' AS message_id
      FROM audit_log a
      WHERE a.action = ${REMINDER_AUDIT_ACTION}
        AND a.created_at >= (${ctx.asOf}::date::timestamp AT TIME ZONE ${ctx.timeZone})
      ORDER BY a.entity_id, a.created_at DESC
    ),
    undelivered AS (
      -- Avisos de Meta de mensajes NO entregados hoy (webhook de estados), por id de mensaje.
      SELECT DISTINCT ON (f.entity_id) f.entity_id AS message_id, f.payload->>'title' AS title
      FROM audit_log f
      WHERE f.action = ${DELIVERY_FAILURE_ACTION}
        AND f.created_at >= (${ctx.asOf}::date::timestamp AT TIME ZONE ${ctx.timeZone})
      ORDER BY f.entity_id, f.created_at DESC
    )
    SELECT
      due.credit_id, due.first_name, due.last_name, due.phone, due.currency, due.due_minor,
      due.arrears_minor,
      li.channel_id AS last_inbound_channel,
      (extract(epoch FROM li.created_at) * 1000)::bigint AS last_inbound_ms,
      ${channelReachableSql(sql`li.channel_id`, sql`due.phone`)} AS last_inbound_reachable,
      (SELECT min(w.phone_number_id) FROM whatsapp_channel w
        WHERE w.zone_id = due.zone_id) AS zone_whatsapp,
      tc.channel_id AS zone_telegram,
      ${channelReachableSql(sql`tc.channel_id`, sql`due.phone`)} AS zone_telegram_reachable,
      (rt.entity_id IS NOT NULL AND ud.message_id IS NULL) AS reminded_today,
      CASE WHEN ud.message_id IS NULL THEN rt.trigger END AS reminded_trigger,
      ud.title AS delivery_failure
    FROM due
    LEFT JOIN LATERAL (
      SELECT cm.channel_id, cm.created_at FROM conversation_message cm
      WHERE cm.applicant_phone = due.phone AND cm.direction = 'INBOUND'
      ORDER BY cm.created_at DESC
      LIMIT 1
    ) li ON true
    LEFT JOIN telegram_channel tc ON tc.zone_id = due.zone_id
    LEFT JOIN reminded rt ON rt.entity_id = due.credit_id::text
    LEFT JOIN undelivered ud ON ud.message_id = rt.message_id
  `;
}

/**
 * Objetivo de envío de una fila; null si falta teléfono. Sin canal alcanzable el objetivo SÍ se
 * devuelve (channelId null): el caso de uso lo omite con motivo explícito y queda contado.
 */
export function toReminderTarget(
  row: DueCreditRow,
  ctx: TenantCollectionContext,
): CollectionReminderTarget | null {
  if (!row.phone) return null;
  const channelId = chooseChannel(row, ctx);
  return {
    creditId: row.credit_id,
    firstName: row.first_name,
    phone: row.phone,
    channelId,
    dueMinor: Number(row.due_minor),
    arrearsMinor: Number(row.arrears_minor),
    currency: row.currency,
    pixKey: ctx.pixKey,
    pixReceiver: ctx.pixReceiver,
    asOfDate: ctx.asOf,
    lastInboundAt: lastInboundOn(channelId, row),
  };
}

/**
 * Último mensaje del cliente por el canal ELEGIDO. Si escribió por última vez a otro canal, no hay
 * constancia de que la ventana de 24 h del elegido esté abierta: se trata como cerrada (null).
 */
function lastInboundOn(
  channelId: string | null,
  row: DueCreditRow,
): string | null {
  if (channelId === null || channelId !== row.last_inbound_channel) return null;
  if (row.last_inbound_ms === null) return null;
  return new Date(Number(row.last_inbound_ms)).toISOString();
}

/** Canal por el que se le puede escribir al cliente hoy (regla de dominio `chooseProactiveChannel`). */
function chooseChannel(
  row: DueCreditRow,
  ctx: TenantCollectionContext,
): string | null {
  const zone = [
    ...(row.zone_whatsapp
      ? [{ channelId: row.zone_whatsapp, reachable: true }]
      : []),
    ...(row.zone_telegram
      ? [
          {
            channelId: row.zone_telegram,
            reachable: row.zone_telegram_reachable,
          },
        ]
      : []),
  ];
  return chooseProactiveChannel({
    settings: ctx.messaging,
    lastInbound: row.last_inbound_channel
      ? {
          channelId: row.last_inbound_channel,
          reachable: row.last_inbound_reachable,
        }
      : null,
    stored: null,
    zone,
    legacyWhatsapp: ctx.fallbackChannel,
  });
}

function reachableProvider(
  row: DueCreditRow,
  ctx: TenantCollectionContext,
): 'WHATSAPP' | 'TELEGRAM' | null {
  const channelId = row.phone ? chooseChannel(row, ctx) : null;
  return channelId ? channelProviderOf(channelId) : null;
}

function maskPhone(phone: string): string {
  if (phone.length <= 4) return phone;
  return `••• ${phone.slice(-4)}`;
}
