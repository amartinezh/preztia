import { useState } from "react";
import { CANCEL_REASON_MAX, CANCEL_REASON_MIN, type AccountDetail } from "@preztiaos/contracts";
import { Banner, ConfirmModal, Field, Input, formatMoney, useToast } from "@preztiaos/ui";

import { isApiError } from "@/core/errors";
import { newIdempotencyKey } from "@/core/ids";
import { useT } from "@/core/i18n";
import { useCancelCredit } from "@/features/credit/api/queries";

/**
 * Confirmación de la ANULACIÓN de un crédito mal otorgado (solo ADMIN). Dice qué va a pasar (el
 * crédito deja de cobrarse y el desembolso vuelve a su caja) y exige el motivo, que queda en el
 * crédito, en el libro y en la auditoría. El servidor vuelve a verificar que no tenga abonos.
 */
export function CancelCreditModal({
  account,
  visible,
  onClose,
}: {
  account: AccountDetail;
  visible: boolean;
  onClose: () => void;
}) {
  const { t, tf } = useT();
  const toast = useToast();
  const cancel = useCancelCredit();
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  // Una clave por intento: el segundo toque o el reintento tras un timeout no devuelven el dinero dos veces.
  const [idempotencyKey, setIdempotencyKey] = useState(() => newIdempotencyKey());

  const close = () => {
    setError(null);
    onClose();
  };

  const confirm = () => {
    const trimmed = reason.trim();
    if (trimmed.length < CANCEL_REASON_MIN) {
      setError(tf("credit.cancel.reasonTooShort", { min: String(CANCEL_REASON_MIN) }));
      return;
    }
    setError(null);
    cancel.mutate(
      { creditId: account.creditId, reason: trimmed, idempotencyKey },
      {
        onSuccess: (result) => {
          setIdempotencyKey(newIdempotencyKey());
          setReason("");
          toast.show({
            tone: "success",
            title: t("credit.cancel.done"),
            description:
              result.refundedMinor > 0
                ? tf("credit.cancel.doneRefund", { amount: formatMoney(result.refundedMinor, account.currency) })
                : t("credit.cancel.doneNoRefund"),
          });
          onClose();
        },
        onError: (err) => setError(isApiError(err) ? t(err.messageKey) : t("errors.unknown")),
      },
    );
  };

  return (
    <ConfirmModal
      visible={visible}
      title={t("credit.cancel.title")}
      description={tf("credit.cancel.body", {
        name: account.borrowerName ?? account.nationalId ?? "",
        amount: formatMoney(account.principalMinor, account.currency),
      })}
      confirmLabel={t("credit.cancel.confirm")}
      cancelLabel={t("common.cancel")}
      closeLabel={t("common.close")}
      tone="danger"
      loading={cancel.isPending}
      onConfirm={confirm}
      onCancel={close}
    >
      {error ? <Banner tone="danger" title={error} /> : null}
      <Field label={t("credit.cancel.reason")} hint={t("credit.cancel.reasonHint")} required>
        <Input value={reason} onChangeText={setReason} multiline maxLength={CANCEL_REASON_MAX} />
      </Field>
    </ConfirmModal>
  );
}
