import { useEffect, useRef, useState } from "react";
import { Pressable, View } from "react-native";
import { useRouter, type Href } from "expo-router";
import type { AccountDetail } from "@preztiaos/contracts";
import {
  Banner,
  Button,
  Card,
  ErrorState,
  MoneyText,
  Row,
  Spinner,
  Stack,
  Text,
  formatDate,
  formatMoney,
  formatMoneyCompact,
  formatShortDate,
  useToast,
} from "@preztiaos/ui";

import { Screen } from "@/components/screen";
import { formatDateTime } from "@/core/locale/dates";
import { useT, type MessageKey } from "@/core/i18n";
import { useSession } from "@/core/auth/session";
import { can } from "@/core/auth/authorization";
import { PaymentsList } from "@/features/payments/components/payments-list";
import { CollectionSection } from "@/features/collections/components/collection-section";
import { CollectionLogSection } from "@/features/collections/components/collection-log-section";
import { useAccountDetail } from "../api/queries";
import { CancelCreditModal } from "../components/cancel-credit-modal";

type InstallmentStatus = AccountDetail["installments"][number]["status"];

// Color de la celda de cuota (espejo del cronograma con colores del legado).
const CELL_BG: Record<InstallmentStatus, string> = {
  PAID: "bg-emerald-200 dark:bg-emerald-900",
  OVERDUE: "bg-red-200 dark:bg-red-900",
  PARTIALLY_PAID: "bg-amber-200 dark:bg-amber-900",
  PENDING: "bg-zinc-100 dark:bg-zinc-800",
};
// Orden de la leyenda: como se lee un cronograma (pagado, parcial, vencido, lo que falta).
const LEGEND: readonly InstallmentStatus[] = ["PAID", "PARTIALLY_PAID", "OVERDUE", "PENDING"];
// El interés viaja en base mil (200 = 20 %).
const BASE_THOUSAND_TO_PERCENT = 10;

/**
 * ÚNICO detalle de crédito (rutas `/credit/:id` y `/account/:creditId`): cabecera (cliente, plan,
 * capital, cuota, abonos, deuda, atraso, fechas), cronograma por colores con leyenda, registrar
 * pago, gestión de cobro y bitácora (revisores) y abonos. `justGranted` llega tras otorgar/aprobar
 * y anuncia la cuota real que calculó el servidor.
 */
export function AccountDetailScreen({
  creditId,
  justGranted = false,
}: {
  creditId: string;
  justGranted?: boolean;
}) {
  const { t, tf, locale } = useT();
  const router = useRouter();
  const toast = useToast();
  const { role } = useSession();
  const query = useAccountDetail(creditId);
  const account = query.data;
  const [cancelling, setCancelling] = useState(false);

  // "Crédito otorgado · cuota $X" una sola vez por llegada, con el dato del servidor (no el tecleado).
  const grantedAnnounced = useRef(false);
  useEffect(() => {
    if (!justGranted || !account || grantedAnnounced.current) return;
    grantedAnnounced.current = true;
    toast.show({
      tone: "success",
      title: t("credit.detail.granted"),
      description: tf("credit.detail.grantedInstallment", {
        amount: formatMoney(account.installmentValueMinor, account.currency),
      }),
    });
  }, [justGranted, account, toast, t, tf]);

  if (query.isPending) return <Spinner label={t("common.loading")} />;
  if (query.isError || !account) {
    return (
      <ErrorState
        title={t("credit.detail.title")}
        description={t("errors.network")}
        retryLabel={t("common.retry")}
        onRetry={() => query.refetch()}
      />
    );
  }

  const a = account;
  const interest = `${(a.interestPct / BASE_THOUSAND_TO_PERCENT).toFixed(1)}%`;
  const reviewer = can(role, "application:review");
  // Saldado = el cliente pagó todo: no hay nada que cobrar y se le puede abrir otro crédito de inmediato.
  const settled = a.status === "SETTLED";
  // Anulado = el crédito se otorgó por error y su desembolso volvió a la caja: no se cobra.
  const cancelled = a.status === "CANCELLED";
  const canRegisterPayment = can(role, "payment:register") && !settled && !cancelled;
  // Solo se ofrece mientras no haya abonos (el servidor también lo exige, con pagos en revisión).
  const canCancel = can(role, "credit:cancel") && a.status === "ACTIVE" && a.totalPaidMinor === 0;
  // Atajo: tocar una cuota sin pagar abre "Registrar pago" con lo necesario para cubrirla.
  const payThrough = (seq: number) => router.push(`/payment/${creditId}?through=${seq}` as Href);

  return (
    <Screen>
      <Stack gap="lg">
        <Card>
          <Stack gap="xs">
            <Text variant="heading">{a.borrowerName ?? a.nationalId ?? a.creditId.slice(0, 8)}</Text>
            <KeyValue label={t("accounts.field.nationalId")} value={a.nationalId ?? "—"} />
            <KeyValue label={t("accounts.field.phone")} value={a.phone ?? "—"} />
            <KeyValue label={t("accounts.field.plan")} value={a.planName ?? "—"} />
            <KeyMoney label={t("accounts.field.principal")} amountMinor={a.principalMinor} currency={a.currency} />
            <KeyValue label={t("accounts.field.installments")} value={String(a.installmentsCount)} />
            <KeyValue label={t("accounts.field.interest")} value={interest} />
            <KeyMoney label={t("accounts.field.installmentValue")} amountMinor={a.installmentValueMinor} currency={a.currency} />
            <KeyMoney label={t("accounts.field.paidTotal")} amountMinor={a.totalPaidMinor} currency={a.currency} />
            <KeyMoney label={t("accounts.field.debt")} amountMinor={a.outstandingMinor} currency={a.currency} />
            <KeyValue label={t("accounts.field.daysOverdue")} value={String(a.daysOverdue)} />
            <KeyValue label={t("accounts.field.startDate")} value={formatDate(a.startDate, locale)} />
            <KeyValue label={t("accounts.field.endDate")} value={formatDate(a.endDate, locale)} />
          </Stack>
        </Card>

        {canRegisterPayment ? (
          <Button
            label={t("payments.register")}
            block
            onPress={() => router.push(`/payment/${creditId}` as Href)}
          />
        ) : null}

        {settled ? <Banner tone="success" title={t("accounts.detail.settled")} /> : null}
        {cancelled ? (
          <Banner
            tone="warning"
            title={t("credit.cancelled.title")}
            description={
              a.cancellation
                ? tf("credit.cancelled.detail", {
                    when: formatDateTime(a.cancellation.cancelledAt, locale),
                    who: a.cancellation.cancelledByName ?? "—",
                    reason: a.cancellation.reason,
                  })
                : t("credit.cancelled.legacy")
            }
          />
        ) : null}
        {(settled || cancelled) && can(role, "credit:create") ? (
          <Button
            label={t("accounts.detail.newCredit")}
            block
            // Mismo cliente y misma zona. `renewOf` sugiere el capital y los términos del crédito
            // saldado; del anulado NO: se anuló justamente porque esos términos estaban mal.
            onPress={() =>
              router.push(
                (settled
                  ? `/credit/new?borrowerId=${a.borrowerId}&zoneId=${a.zoneId}&renewOf=${creditId}`
                  : `/credit/new?borrowerId=${a.borrowerId}&zoneId=${a.zoneId}`) as Href,
              )
            }
          />
        ) : null}

        <Stack gap="sm">
          <Text variant="heading">{t("accounts.detail.schedule")}</Text>
          {canRegisterPayment && a.outstandingMinor > 0 ? (
            <Text variant="caption" tone="muted">
              {t("accounts.detail.tapToPay")}
            </Text>
          ) : null}
          <View className="flex-row flex-wrap gap-2">
            {a.installments.map((inst) => {
              const due = formatShortDate(inst.dueDate, locale);
              const statusLabel = t(`credit.installment.${inst.status}` as MessageKey);
              const amount = formatMoneyCompact(inst.amountDueMinor, a.currency);
              const payable = canRegisterPayment && inst.status !== "PAID";
              const cell = (
                <>
                  <Text variant="label">{inst.seq}</Text>
                  <Text variant="caption" tone="muted">
                    {due}
                  </Text>
                  <Text variant="caption" tone="muted" numberOfLines={1} className="text-[10px] font-medium">
                    {amount}
                  </Text>
                </>
              );
              const label = `${inst.seq} · ${due} · ${amount} · ${statusLabel}`;
              const cellClass = `w-[72px] items-center rounded-lg p-2 ${CELL_BG[inst.status]}`;
              return payable ? (
                <Pressable
                  key={inst.seq}
                  accessibilityRole="button"
                  accessibilityLabel={label}
                  accessibilityHint={t("accounts.detail.tapToPay")}
                  onPress={() => payThrough(inst.seq)}
                  className={`${cellClass} active:opacity-70`}
                >
                  {cell}
                </Pressable>
              ) : (
                <View key={inst.seq} accessibilityLabel={label} className={cellClass}>
                  {cell}
                </View>
              );
            })}
          </View>
          <View className="flex-row flex-wrap gap-3" accessibilityLabel={t("credit.detail.legend")}>
            {LEGEND.map((status) => (
              <Row key={status} gap="xs">
                <View className={`h-3 w-3 rounded-sm ${CELL_BG[status]}`} />
                <Text variant="caption" tone="muted">
                  {t(`credit.installment.${status}` as MessageKey)}
                </Text>
              </Row>
            ))}
          </View>
        </Stack>

        {/* La gestión de cobro (recordatorio por WhatsApp) solo existe mientras hay deuda viva. */}
        {reviewer && a.status === "ACTIVE" ? <CollectionSection creditId={creditId} /> : null}

        {/* Historial de visitas y observaciones del cobrador (revisor: admin/coordinador). */}
        {reviewer ? <CollectionLogSection creditId={creditId} /> : null}

        <Stack gap="sm">
          <Text variant="heading">{t("accounts.detail.payments")}</Text>
          <PaymentsList creditId={creditId} />
        </Stack>

        {/* Al final y discreto: corregir un otorgamiento mal capturado no es una acción del día a día. */}
        {canCancel ? (
          <Stack gap="xs">
            <Button label={t("credit.cancel.open")} variant="danger" block onPress={() => setCancelling(true)} />
            <Text variant="caption" tone="muted" className="text-center">
              {t("credit.cancel.hint")}
            </Text>
          </Stack>
        ) : null}
      </Stack>
      <CancelCreditModal account={a} visible={cancelling} onClose={() => setCancelling(false)} />
    </Screen>
  );
}

function KeyValue({ label, value }: { label: string; value: string }) {
  return (
    <Row className="justify-between">
      <Text tone="muted">{label}</Text>
      <Text variant="label">{value}</Text>
    </Row>
  );
}

function KeyMoney({
  label,
  amountMinor,
  currency,
}: {
  label: string;
  amountMinor: number;
  currency: string;
}) {
  return (
    <Row className="justify-between">
      <Text tone="muted">{label}</Text>
      <MoneyText variant="label" amountMinor={amountMinor} currency={currency} />
    </Row>
  );
}
