import { useState } from "react";
import { FlatList, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useRouter, type Href } from "expo-router";
import type { BorrowerColor, BorrowerSummary } from "@preztiaos/contracts";
import { createBorrowerInput, updateBorrowerInput } from "@preztiaos/contracts";
import {
  Badge,
  Banner,
  Button,
  Field,
  Input,
  ListItem,
  minorToMajor,
  majorToMinor,
  Modal,
  MoneyText,
  Row,
  Select,
  Spinner,
  Stack,
  Switch,
  Text,
  type BadgeTone,
  type SelectOption,
} from "@preztiaos/ui";

import { can } from "@/core/auth/authorization";
import { useSession } from "@/core/auth/session";
import { isApiError } from "@/core/errors";
import { useDebouncedValue } from "@/core/hooks/use-debounced-value";
import { t, useT } from "@/core/i18n";
import type { MessageKey } from "@/core/i18n";
import {
  useBorrowersInfinite,
  useCreateBorrower,
  useUpdateBorrower,
} from "../api/queries";
import { useAddListMembers, useBorrowerLists } from "@/features/lists/api/queries";
import { useBorrowerReport } from "@/features/reporting/api/queries";

const COLORS: BorrowerColor[] = ["NONE", "YELLOW", "BLUE", "RED", "GREEN", "ORANGE"];

const COLOR_TONE: Record<BorrowerColor, BadgeTone> = {
  NONE: "neutral",
  YELLOW: "warning",
  BLUE: "info",
  RED: "danger",
  GREEN: "success",
  ORANGE: "warning",
};

/**
 * Registro de CLIENTES (deudores): listado paginado con búsqueda unificada (nombre, cédula o
 * teléfono) en servidor, alta, edición, color, cupo y bloqueo.
 */
export function BorrowersScreen() {
  const { t, tf } = useT();
  const router = useRouter();
  const { role } = useSession();
  const [search, setSearch] = useState("");
  const q = useDebouncedValue(search.trim());
  const [withoutCredits, setWithoutCredits] = useState(false);
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<BorrowerSummary | null>(null);
  const [assigning, setAssigning] = useState<BorrowerSummary | null>(null);
  const [reporting, setReporting] = useState<BorrowerSummary | null>(null);

  const query = useBorrowersInfinite({
    ...(q ? { q } : {}),
    ...(withoutCredits ? { withoutCredits: true } : {}),
  });
  const items = query.data?.pages.flatMap((p) => p.items) ?? [];
  const total = query.data?.pages[0]?.total;

  return (
    <SafeAreaView edges={["top"]} className="flex-1 bg-white dark:bg-zinc-950">
      <FlatList
        data={items}
        keyExtractor={(b) => b.id}
        className="flex-1"
        contentContainerClassName="mx-auto w-full max-w-[880px] gap-2 p-4"
        onEndReached={() => query.hasNextPage && query.fetchNextPage()}
        onEndReachedThreshold={0.5}
        ListFooterComponent={query.isFetchingNextPage ? <Spinner /> : null}
        ListHeaderComponent={
          <Stack gap="sm" className="pb-2">
            <Row className="justify-between">
              <Text variant="subtitle">{t("borrowers.list.title")}</Text>
              <Row className="gap-2">
                <Button label={t("lists.title")} variant="ghost" size="sm" onPress={() => router.push("/lists" as Href)} />
                <Button label={t("common.create")} size="sm" onPress={() => setCreating(true)} />
              </Row>
            </Row>
            <Input
              value={search}
              onChangeText={setSearch}
              placeholder={t("search.unified")}
              autoCapitalize="none"
            />
            <Switch
              value={withoutCredits}
              onValueChange={setWithoutCredits}
              label={t("borrowers.list.withoutCredits")}
            />
            {total !== undefined ? (
              <Text variant="caption" tone="muted">
                {total === 1 ? t("borrowers.list.totalOne") : tf("borrowers.list.total", { n: total })}
              </Text>
            ) : null}
          </Stack>
        }
        ListEmptyComponent={
          query.isPending ? (
            <Spinner label={t("common.loading")} />
          ) : (
            <Text tone="muted">{t("borrowers.list.empty")}</Text>
          )
        }
        renderItem={({ item }) => (
          <ListItem
            title={`${item.firstName} ${item.lastName}`.trim()}
            subtitle={subtitleOf(item)}
            trailing={
              <Row className="flex-wrap items-center gap-2">
                {item.color !== "NONE" ? (
                  // `Badge` trae `self-start`; el envoltorio lo centra en vertical con los botones.
                  <View>
                    <Badge label={t(`borrowers.color.${item.color}` as MessageKey)} tone={COLOR_TONE[item.color]} />
                  </View>
                ) : null}
                {can(role, "credit:create") ? (
                  <Button
                    label={t("borrowers.action.newCredit")}
                    variant="secondary"
                    size="sm"
                    onPress={() =>
                      router.push(
                        `/credit/new?borrowerId=${item.id}` as Href,
                      )
                    }
                  />
                ) : null}
                <Button
                  label={t("reports.summary")}
                  variant="ghost"
                  size="sm"
                  onPress={() => setReporting(item)}
                />
                <Button
                  label={t("lists.assign")}
                  variant="ghost"
                  size="sm"
                  onPress={() => setAssigning(item)}
                />
                <Button
                  label={t("borrowers.action.edit")}
                  variant="ghost"
                  size="sm"
                  onPress={() => setEditing(item)}
                />
              </Row>
            }
          />
        )}
      />
      <AssignListModal
        key={assigning?.id ?? "assign-idle"}
        borrower={assigning}
        onClose={() => setAssigning(null)}
      />
      <BorrowerReportModal borrower={reporting} onClose={() => setReporting(null)} />
      <BorrowerFormModal
        key={creating ? "new" : "new-idle"}
        visible={creating}
        onClose={() => setCreating(false)}
      />
      <BorrowerFormModal
        key={editing?.id ?? "edit-idle"}
        visible={editing !== null}
        borrower={editing}
        onClose={() => setEditing(null)}
      />
    </SafeAreaView>
  );
}

function subtitleOf(b: BorrowerSummary): string {
  const cupo = `${t("borrowers.field.creditLimit")}: ${
    b.creditLimitMinor === 0 ? t("borrowers.field.creditUnlimitedShort") : minorToMajor(b.creditLimitMinor)
  }`;
  const parts = [b.nationalId, b.business, b.phone].filter(Boolean) as string[];
  const blocked = b.creditBlocked ? ` · ${t("borrowers.field.creditBlocked")}` : "";
  return `${parts.join(" · ")} · ${cupo}${blocked}`;
}

/** Modal "Resumen del cliente desde la última liquidada". */
function BorrowerReportModal({
  borrower,
  onClose,
}: {
  borrower: BorrowerSummary | null;
  onClose: () => void;
}) {
  const { t } = useT();
  const query = useBorrowerReport(borrower?.id ?? null);
  return (
    <Modal visible={borrower !== null} onClose={onClose} title={t("reports.summaryTitle")}>
      <Stack gap="sm" className="p-4">
        {query.isPending || !query.data ? (
          <Spinner label={t("common.loading")} />
        ) : (
          <>
            <ReportRow label={t("reports.activeCredits")} value={String(query.data.activeCredits)} />
            <ReportRow label={t("reports.settledCredits")} value={String(query.data.settledCredits)} />
            <Row className="justify-between">
              <Text tone="muted">{t("reports.debt")}</Text>
              <MoneyText variant="label" amountMinor={query.data.outstandingMinor} currency={query.data.currency} />
            </Row>
            <Row className="justify-between">
              <Text tone="muted">{t("reports.due")}</Text>
              <MoneyText variant="label" amountMinor={query.data.dueTodayMinor} currency={query.data.currency} />
            </Row>
            <Row className="justify-between">
              <Text tone="muted">{t("reports.paid")}</Text>
              <MoneyText variant="label" amountMinor={query.data.paidTodayMinor} currency={query.data.currency} />
            </Row>
          </>
        )}
      </Stack>
    </Modal>
  );
}

function ReportRow({ label, value }: { label: string; value: string }) {
  return (
    <Row className="justify-between">
      <Text tone="muted">{label}</Text>
      <Text variant="label">{value}</Text>
    </Row>
  );
}

/** Modal para asignar un cliente a una lista personalizada existente. */
function AssignListModal({
  borrower,
  onClose,
}: {
  borrower: BorrowerSummary | null;
  onClose: () => void;
}) {
  const { t } = useT();
  const lists = useBorrowerLists();
  const addMembers = useAddListMembers();
  const [listId, setListId] = useState("");
  const [error, setError] = useState<string | null>(null);

  const options: SelectOption<string>[] = (lists.data?.items ?? []).map((l) => ({
    value: l.id,
    label: l.name,
  }));

  const submit = () => {
    setError(null);
    if (!borrower || !listId) {
      setError(t("errors.validation"));
      return;
    }
    addMembers.mutate(
      { listId, borrowerIds: [borrower.id] },
      {
        onSuccess: onClose,
        onError: (err) => setError(isApiError(err) ? t(err.messageKey) : t("errors.unknown")),
      },
    );
  };

  return (
    <Modal visible={borrower !== null} onClose={onClose} title={t("lists.assignTitle")}>
      <Stack gap="md" className="p-4">
        {error ? <Banner tone="danger" title={error} /> : null}
        {options.length === 0 ? (
          <Text tone="muted">{t("lists.empty")}</Text>
        ) : (
          <>
            <Field label={t("lists.title")}>
              <Select value={listId} options={options} onChange={setListId} title={t("lists.title")} />
            </Field>
            <Button label={t("lists.assign")} loading={addMembers.isPending} block onPress={submit} />
          </>
        )}
      </Stack>
    </Modal>
  );
}

/** Formulario compartido de alta/edición de cliente (color, cupo, bloqueo de créditos). */
function BorrowerFormModal({
  visible,
  onClose,
  borrower,
}: {
  visible: boolean;
  onClose: () => void;
  borrower?: BorrowerSummary | null;
}) {
  const { t } = useT();
  const create = useCreateBorrower();
  const update = useUpdateBorrower();
  const isEdit = !!borrower;

  const [nationalId, setNationalId] = useState(borrower?.nationalId ?? "");
  const [firstName, setFirstName] = useState(borrower?.firstName ?? "");
  const [lastName, setLastName] = useState(borrower?.lastName ?? "");
  const [business, setBusiness] = useState(borrower?.business ?? "");
  const [address, setAddress] = useState(borrower?.address ?? "");
  const [phone, setPhone] = useState(borrower?.phone ?? "");
  const [color, setColor] = useState<BorrowerColor>(borrower?.color ?? "NONE");
  // Cupo en tres estados: vacío al crear = cupo por defecto de la empresa; "sin límite" = 0 a
  // propósito; un monto = ese cupo. Al editar no hay "por defecto": o monto o sin límite.
  const [creditLimit, setCreditLimit] = useState(
    borrower && borrower.creditLimitMinor > 0 ? String(minorToMajor(borrower.creditLimitMinor)) : "",
  );
  const [unlimited, setUnlimited] = useState(borrower ? borrower.creditLimitMinor === 0 : false);
  const [creditBlocked, setCreditBlocked] = useState(borrower?.creditBlocked ?? false);
  const [error, setError] = useState<string | null>(null);

  const colorOptions: SelectOption<BorrowerColor>[] = COLORS.map((c) => ({
    value: c,
    label: t(`borrowers.color.${c}` as MessageKey),
  }));

  /** El cupo a enviar: sin límite → 0; con monto → ese monto; vacío al crear → se omite (por defecto). */
  const creditLimitField = (): { creditLimitMinor?: number } => {
    if (unlimited) return { creditLimitMinor: 0 };
    const amount = Number(creditLimit);
    if (creditLimit.trim() !== "" && Number.isFinite(amount)) return { creditLimitMinor: majorToMinor(amount) };
    return {};
  };

  const submit = () => {
    setError(null);
    // Al editar el cupo es obligatorio: un monto o "sin límite" (no existe "por defecto" después).
    if (isEdit && !unlimited && creditLimit.trim() === "") {
      setError(t("borrowers.field.creditLimitRequired"));
      return;
    }
    // lat/lng NO se envían: la ubicación llega del flujo de WhatsApp (se propaga al aprobar el
    // crédito) y el PATCH parcial la preserva; incluirlos aquí en null la borraría al editar.
    const fields = {
      nationalId: nationalId.trim(),
      firstName: firstName.trim(),
      lastName: lastName.trim(),
      business: business.trim() || null,
      address: address.trim() || null,
      phone: phone.trim() || null,
      color,
      creditBlocked,
      ...creditLimitField(),
    };
    const onError = (err: unknown) =>
      setError(isApiError(err) ? t(err.messageKey) : t("errors.unknown"));

    if (isEdit && borrower) {
      const parsed = updateBorrowerInput.safeParse(fields);
      if (!parsed.success) {
        setError(parsed.error.issues[0]?.message ?? t("errors.validation"));
        return;
      }
      update.mutate({ id: borrower.id, patch: parsed.data }, { onSuccess: onClose, onError });
      return;
    }
    const parsed = createBorrowerInput.safeParse(fields);
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? t("errors.validation"));
      return;
    }
    create.mutate(parsed.data, { onSuccess: onClose, onError });
  };

  return (
    <Modal
      visible={visible}
      onClose={onClose}
      title={isEdit ? t("borrowers.edit.title") : t("borrowers.new.title")}
    >
      <Stack gap="md" className="p-4">
        {error ? <Banner tone="danger" title={error} /> : null}
        <Field label={t("borrowers.field.nationalId")} required>
          <Input value={nationalId} onChangeText={setNationalId} />
        </Field>
        <Field label={t("borrowers.field.firstName")} required>
          <Input value={firstName} onChangeText={setFirstName} />
        </Field>
        <Field label={t("borrowers.field.lastName")}>
          <Input value={lastName} onChangeText={setLastName} />
        </Field>
        <Field label={t("borrowers.field.business")}>
          <Input value={business} onChangeText={setBusiness} />
        </Field>
        <Field label={t("borrowers.field.address")} hint={t("borrowers.field.addressHint")}>
          <Input value={address} onChangeText={setAddress} />
        </Field>
        <Field label={t("borrowers.field.phone")}>
          <Input value={phone} onChangeText={setPhone} keyboardType="phone-pad" />
        </Field>
        <Field label={t("borrowers.field.color")}>
          <Select value={color} options={colorOptions} onChange={setColor} title={t("borrowers.field.color")} />
        </Field>
        <Switch value={unlimited} onValueChange={setUnlimited} label={t("borrowers.field.creditUnlimited")} />
        {unlimited ? (
          <Text variant="caption" tone="muted">
            {t("borrowers.field.creditUnlimitedHint")}
          </Text>
        ) : (
          <Field
            label={t("borrowers.field.creditLimit")}
            hint={isEdit ? t("borrowers.field.creditLimitEditHint") : t("borrowers.field.creditLimitDefaultHint")}
          >
            <Input
              value={creditLimit}
              onChangeText={setCreditLimit}
              keyboardType="numeric"
              placeholder={isEdit ? undefined : t("borrowers.field.creditLimitDefault")}
            />
          </Field>
        )}
        <Switch
          value={creditBlocked}
          onValueChange={setCreditBlocked}
          label={t("borrowers.field.creditBlocked")}
        />
        <Button
          label={isEdit ? t("common.save") : t("borrowers.new.submit")}
          loading={create.isPending || update.isPending}
          block
          onPress={submit}
        />
      </Stack>
    </Modal>
  );
}
