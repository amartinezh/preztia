import { useState } from "react";
import { useRouter, type Href } from "expo-router";
import {
  PIX_RECEIVER_CITY_MAX,
  PIX_RECEIVER_NAME_MAX,
  type CollectionReminderSettings,
} from "@preztiaos/contracts";
import {
  Banner,
  Button,
  Card,
  Field,
  Input,
  Spinner,
  Stack,
  Switch,
  Text,
} from "@preztiaos/ui";

import { isApiError } from "@/core/errors";
import { useT } from "@/core/i18n";
import {
  useCollectionReminderSettings,
  useUpdateCollectionReminderSettings,
} from "../api/queries";
import { useSettingsDirty } from "../components/settings-dirty-context";

/** Texto vacío o solo espacios → null (la API lo interpreta como "sin configurar"). */
function blankToNull(text: string | null): string | null {
  const trimmed = text?.trim() ?? "";
  return trimmed ? trimmed : null;
}

/**
 * Tab COBRANZA: cron de recordatorios por WhatsApp (hora local + llave PIX). La hora es la de la
 * zona horaria de la EMPRESA, que se configura en Ajustes → General (define los cortes de todo el
 * sistema, no solo el recordatorio). Compartido:
 * con `canEdit=false` (Coordinador) se muestra en solo lectura.
 */
export function CollectionReminderTab({ canEdit }: { canEdit: boolean }) {
  const { t } = useT();
  const router = useRouter();
  const query = useCollectionReminderSettings();
  const update = useUpdateCollectionReminderSettings();
  const [draft, setDraft] = useState<CollectionReminderSettings | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  useSettingsDirty("collection.reminder", draft !== null && !saved);

  const form = draft ?? query.data ?? null;
  if (query.isPending || !form) return <Spinner label={t("common.loading")} />;

  const set = <K extends keyof CollectionReminderSettings>(
    key: K,
    value: CollectionReminderSettings[K],
  ) => {
    if (!canEdit) return;
    setDraft({ ...form, [key]: value });
    setSaved(false);
  };

  const save = () => {
    setError(null);
    update.mutate(
      {
        ...form,
        pixKey: blankToNull(form.pixKey),
        pixReceiverName: blankToNull(form.pixReceiverName),
        pixReceiverCity: blankToNull(form.pixReceiverCity),
      },
      {
        onSuccess: (result) => {
          setSaved(true);
          setDraft(result);
        },
        onError: (err) => setError(isApiError(err) ? t(err.messageKey) : t("errors.unknown")),
      },
    );
  };

  return (
    <Card>
      <Stack gap="sm">
        <Text variant="heading">Cobranza automática (WhatsApp)</Text>
        <Text variant="caption" tone="muted">
          Envía cada día un recordatorio de pago con la cuota del día e invitación a pagar por PIX.
        </Text>
        <Text variant="caption" tone="muted">
          {t("reminder.howItWorks")}
        </Text>
        {!canEdit ? <Banner tone="info" title="Solo lectura: tu rol no puede modificar esta configuración." /> : null}
        {error ? <Banner tone="danger" title={error} /> : null}
        {saved ? <Banner tone="success" title={t("config.saved")} /> : null}
        {canEdit && form.enabled && !(form.pixKey && form.pixKey.trim()) ? (
          <Banner tone="warning" title="Falta la llave PIX: el cron no podrá cobrar." />
        ) : null}

        <Switch
          value={form.enabled}
          onValueChange={(v) => set("enabled", v)}
          label="Activar envío automático"
          disabled={!canEdit}
        />
        <Field label="Hora de envío (0–23)" hint={t("reminder.sendHourHint")}>
          <Input
            keyboardType="numeric"
            editable={canEdit}
            value={String(form.sendHourLocal)}
            onChangeText={(text) =>
              set("sendHourLocal", Math.min(23, Math.max(0, Math.round(Number(text) || 0))))
            }
          />
        </Field>
        <Field label="Llave PIX (para recibir el pago)">
          <Input
            value={form.pixKey ?? ""}
            editable={canEdit}
            onChangeText={(text) => set("pixKey", text)}
            autoCapitalize="none"
            placeholder="CPF/CNPJ, email, teléfono o llave aleatoria"
          />
        </Field>
        <Text variant="caption" tone="muted">
          {t("reminder.pixCopyPasteHint")}
        </Text>
        <Field label={t("reminder.pixReceiverName")}>
          <Input
            value={form.pixReceiverName ?? ""}
            editable={canEdit}
            onChangeText={(text) => set("pixReceiverName", text)}
            maxLength={PIX_RECEIVER_NAME_MAX}
          />
        </Field>
        <Field label={t("reminder.pixReceiverCity")}>
          <Input
            value={form.pixReceiverCity ?? ""}
            editable={canEdit}
            onChangeText={(text) => set("pixReceiverCity", text)}
            maxLength={PIX_RECEIVER_CITY_MAX}
          />
        </Field>

        {canEdit ? (
          <Button label={t("common.save")} loading={update.isPending} block onPress={save} />
        ) : null}
        <Button
          label={t("reminder.viewToday")}
          variant="ghost"
          block
          onPress={() => router.push("/collection-reminders" as Href)}
        />
      </Stack>
    </Card>
  );
}
