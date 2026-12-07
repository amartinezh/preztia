import { useMemo, useState } from "react";
import { FlatList, Linking, Pressable, View } from "react-native";
import type { AssistedReminderItem, OfficialReminderBlock } from "@preztiaos/contracts";
import {
  Banner,
  Button,
  EmptyState,
  ErrorState,
  formatMoney,
  Row,
  Skeleton,
  Stack,
  Text,
  useToast,
} from "@preztiaos/ui";

import { useT, type MessageKey } from "@/core/i18n";
import { useAssistedReminders, useRecordAssistedReminder } from "../api/assisted-queries";
import { WhatsappLogo } from "../components/whatsapp-logo";
import { whatsappChatUrl } from "../whatsapp-chat-link";

const WHATSAPP_GREEN = "bg-[#25D366]";
const ICON_SIZE = 18;

/** Estado del recordatorio de hoy de un cliente, en palabras de quien opera. */
function rowStatus(
  item: AssistedReminderItem,
  done: boolean,
  { t, tf }: ReturnType<typeof useT>,
): { text: string; tone: "success" | "danger" | "muted" } {
  if (done) {
    const key = item.remindedVia === "OFFICIAL" ? "assisted.row.sentOfficial" : "assisted.row.sent";
    return { text: t(key), tone: "success" };
  }
  // Meta avisó que el de hoy no llegó: vuelve a estar pendiente y se dice por qué.
  if (item.deliveryFailure) {
    return { text: tf("assisted.row.undelivered", { reason: item.deliveryFailure }), tone: "danger" };
  }
  return { text: item.officialBlock ? t(BLOCK_KEY[item.officialBlock]) : t("assisted.row.official"), tone: "muted" };
}

// Por qué el número de la empresa no puede escribirle a ese cliente hoy (le toca a la persona).
const BLOCK_KEY: Record<OfficialReminderBlock, MessageKey> = {
  OUTSIDE_SERVICE_WINDOW: "assisted.block.OUTSIDE_SERVICE_WINDOW",
  NO_REACHABLE_CHANNEL: "assisted.block.NO_REACHABLE_CHANNEL",
  NO_PIX_KEY: "assisted.block.NO_PIX_KEY",
};

/**
 * ENVÍO ASISTIDO de recordatorios: abre el WhatsApp de la persona con el chat de cada cliente y el
 * mensaje ya escrito; ella solo pulsa "Enviar" y vuelve por el siguiente. Lo envía una persona
 * desde su número a clientes que la conocen: sin automatizar WhatsApp ni depender de plantillas.
 * El servidor registra cada apertura (auditoría) y reserva el día, así el automático no repite.
 */
export function AssistedRemindersScreen() {
  const { t, tf } = useT();
  const toast = useToast();
  const query = useAssistedReminders();
  const record = useRecordAssistedReminder();
  // Abiertos en esta visita: pasan a "enviado" al instante, sin esperar la respuesta del servidor.
  const [opened, setOpened] = useState<ReadonlySet<string>>(new Set());

  const items = useMemo<AssistedReminderItem[]>(
    () => query.data?.pages.flatMap((p) => p.items) ?? [],
    [query.data],
  );
  const first = query.data?.pages[0];
  const isDone = (item: AssistedReminderItem) => item.remindedToday || opened.has(item.creditId);
  const next = items.find((item) => !isDone(item) && item.message !== null);
  // Lo abierto aquí que el servidor aún no refleja se descuenta de sus pendientes.
  const openedNotReflected = items.filter((i) => opened.has(i.creditId) && !i.remindedToday).length;
  const pending = Math.max(0, (first?.pendingCount ?? 0) - openedNotReflected);

  const open = (item: AssistedReminderItem) => {
    if (item.message === null) return;
    let url: string;
    try {
      url = whatsappChatUrl(item.phone, item.message);
    } catch {
      toast.show({ tone: "danger", title: t("assisted.openFailed") });
      return;
    }
    // Se abre en el MISMO gesto del toque: los navegadores bloquean ventanas abiertas tras un await.
    Linking.openURL(url).catch(() => toast.show({ tone: "danger", title: t("assisted.openFailed") }));
    setOpened((prev) => new Set(prev).add(item.creditId));
    record
      .mutateAsync(item.creditId)
      .catch(() => toast.show({ tone: "warning", title: t("assisted.recordFailed") }));
  };

  if (query.isError) {
    return (
      <ErrorState
        title={t("common.loadFailed")}
        description={t("common.loadFailedHint")}
        retryLabel={t("common.retry")}
        onRetry={() => void query.refetch()}
      />
    );
  }

  return (
    <View className="flex-1 bg-white dark:bg-zinc-950">
      <FlatList
        data={items}
        keyExtractor={(item) => item.creditId}
        className="flex-1"
        contentContainerClassName="mx-auto w-full max-w-app gap-2 p-4"
        onEndReachedThreshold={0.5}
        onEndReached={() => {
          if (query.hasNextPage && !query.isFetchingNextPage) void query.fetchNextPage();
        }}
        ListHeaderComponent={
          <Stack gap="md" className="pb-2">
            <Text variant="caption" tone="muted">
              {t("assisted.hint")}
            </Text>
            {first && first.total > 0 ? (
              <Text variant="label">{tf("assisted.progress", { pending, total: first.total })}</Text>
            ) : null}
            {first && !first.pixConfigured ? <Banner tone="warning" title={t("assisted.noPix")} /> : null}
            {next ? (
              <Button
                label={tf("assisted.next", { name: next.borrowerName })}
                block
                icon={(color) => <WhatsappLogo size={ICON_SIZE} color={color} />}
                onPress={() => open(next)}
              />
            ) : first && first.total > 0 && first.pixConfigured ? (
              <Banner tone="success" title={t("assisted.allDone")} />
            ) : null}
          </Stack>
        }
        ListEmptyComponent={
          query.isPending ? (
            <Stack gap="sm">
              <Skeleton className="h-20 w-full rounded-2xl" />
              <Skeleton className="h-20 w-full rounded-2xl" />
            </Stack>
          ) : (
            <View className="py-10">
              <EmptyState title={t("assisted.empty")} />
            </View>
          )
        }
        renderItem={({ item }) => <ReminderRow item={item} done={isDone(item)} onOpen={() => open(item)} />}
        ListFooterComponent={query.isFetchingNextPage ? <Skeleton className="h-16 w-full rounded-2xl" /> : null}
      />
    </View>
  );
}

/** Cliente con lo que debe hoy, por qué le toca a la persona (o si ya salió) y su botón de WhatsApp. */
function ReminderRow({ item, done, onOpen }: { item: AssistedReminderItem; done: boolean; onOpen: () => void }) {
  const i18n = useT();
  const { t, tf } = i18n;
  const status = rowStatus(item, done, i18n);
  const label = done ? t("assisted.row.again") : t("assisted.row.open");
  const disabled = item.message === null;
  return (
    <Row className="items-center gap-3 rounded-xl border border-zinc-200 bg-white p-3 dark:border-zinc-800 dark:bg-zinc-900">
      <Stack gap="xs" className="min-w-0 flex-1">
        <Text variant="label" className="text-base" numberOfLines={1}>
          {item.borrowerName}
        </Text>
        <Text variant="caption">{tf("assisted.row.due", { amount: formatMoney(item.dueMinor, item.currency) })}</Text>
        <Text variant="caption" tone={status.tone}>
          {status.text}
        </Text>
      </Stack>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${label}: ${item.borrowerName}`}
        accessibilityState={{ disabled }}
        disabled={disabled}
        onPress={onOpen}
        className={`min-h-[44px] flex-row items-center gap-2 rounded-xl px-3 ${
          done ? "border border-zinc-200 dark:border-zinc-700" : WHATSAPP_GREEN
        } active:opacity-80 disabled:opacity-50 web:transition-opacity`}
      >
        <WhatsappLogo size={ICON_SIZE} color={done ? "#16a34a" : "#ffffff"} />
        <Text variant="label" tone={done ? "default" : "inverse"}>
          {label}
        </Text>
      </Pressable>
    </Row>
  );
}
