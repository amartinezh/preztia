import {
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import type {
  BankStatusContract,
  ManualVerifyPaymentInput,
  PaymentStatusContract,
} from "@preztiaos/contracts";

import { api, tenantHeader, unwrap } from "@/core/api/client";
import { withRequestOptions } from "@/core/api/request-context";
import { newIdempotencyKey } from "@/core/ids";
import { enqueue } from "@/core/offline/queue";
import { isApiError } from "@/core/errors";
import { creditKeys } from "@/features/credit/api/queries";
import { accountKeys } from "@/features/accounts/api/queries";
import { dashboardKeys } from "@/features/dashboard/api/queries";
import { cashBoxKeys } from "@/features/cash/api/boxes-queries";
import { collectionTodayKeys } from "@/features/collections/api/today-queries";
import { remittanceKeys } from "@/features/remittances/api/queries";

const PAGE_SIZE = 20;

/** `kind` de la cola offline para abonos en efectivo. */
export const CASH_PAYMENT_KIND = "cash-payment";

export type CashPaymentPayload = {
  creditId: string;
  amountMinor: number;
  /** Día del pago elegido a mano (YYYY-MM-DD); ausente = hoy. */
  paidOn?: string;
  /** Caja de oficina o cuenta que recibe el dinero (solo quien no es cobrador). */
  cashBoxId?: string;
};

/** Variables del abono: el payload más la clave que la pantalla fija por intento de formulario. */
export type RegisterCashPaymentVariables = CashPaymentPayload & {
  /**
   * Clave de idempotencia ESTABLE mientras la persona reintenta el mismo abono (timeout, "por si
   * acaso"): el servidor deduplica. La pantalla la genera una vez y la renueva solo tras éxito.
   */
  idempotencyKey: string;
};

export const paymentKeys = {
  all: ["payments"] as const,
  list: (creditId: string) => [...paymentKeys.all, "list", creditId] as const,
  attempts: (params: PaymentAttemptsParams) =>
    [...paymentKeys.all, "attempts", params] as const,
  detail: (id: string) => [...paymentKeys.all, "detail", id] as const,
};

export interface PaymentAttemptsParams {
  status?: PaymentStatusContract;
  failedOnly?: boolean;
  q?: string;
  bankStatus?: BankStatusContract;
  minAmountMinor?: number;
  maxAmountMinor?: number;
  fromDate?: string;
  toDate?: string;
}

/** Intentos de pago a nivel tenant (auditoría) con filtros avanzados. Reviewer-only en el server. */
export function usePaymentAttempts(params: PaymentAttemptsParams = {}) {
  return useInfiniteQuery({
    queryKey: paymentKeys.attempts(params),
    initialPageParam: 1,
    queryFn: async ({ pageParam }) =>
      unwrap(
        await api.listPaymentAttempts({
          headers: tenantHeader(),
          query: {
            page: pageParam,
            pageSize: PAGE_SIZE,
            ...(params.status ? { status: params.status } : {}),
            ...(params.failedOnly ? { failedOnly: true } : {}),
            ...(params.q ? { q: params.q } : {}),
            ...(params.bankStatus ? { bankStatus: params.bankStatus } : {}),
            ...(params.minAmountMinor !== undefined ? { minAmountMinor: params.minAmountMinor } : {}),
            ...(params.maxAmountMinor !== undefined ? { maxAmountMinor: params.maxAmountMinor } : {}),
            ...(params.fromDate ? { fromDate: params.fromDate } : {}),
            ...(params.toDate ? { toDate: params.toDate } : {}),
          },
        }),
      ),
    getNextPageParam: (last) =>
      last.page * last.pageSize < last.total ? last.page + 1 : undefined,
  });
}

/** Detalle completo de un intento de pago (metadata IA + banco + proceso). */
export function usePaymentDetail(id: string) {
  return useQuery({
    queryKey: paymentKeys.detail(id),
    queryFn: async () =>
      unwrap(await api.getPaymentDetail({ headers: tenantHeader(), params: { paymentId: id } })),
  });
}

/** Validación manual del pago (motivo obligatorio): hace efectivo el abono. */
export function useManualVerifyPayment(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: ManualVerifyPaymentInput) =>
      unwrap(
        await api.manualVerifyPayment({
          headers: tenantHeader(),
          params: { paymentId: id },
          body: input,
        }),
      ),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: paymentKeys.all });
    },
  });
}

/** Pagos de un crédito (paginado, PII enmascarada en el contrato). */
export function usePaymentsList(creditId: string) {
  return useInfiniteQuery({
    queryKey: paymentKeys.list(creditId),
    initialPageParam: 1,
    queryFn: async ({ pageParam }) =>
      unwrap(
        await api.listCreditPayments({
          headers: tenantHeader(),
          params: { creditId },
          query: { page: pageParam, pageSize: PAGE_SIZE },
        }),
      ),
    getNextPageParam: (last) =>
      last.page * last.pageSize < last.total ? last.page + 1 : undefined,
  });
}

export type RegisterResult =
  | { queued: false; balanceMinor: number }
  | { queued: true };

/**
 * Registra un abono en efectivo de forma IDEMPOTENTE.
 *
 * - La `Idempotency-Key` la fija la pantalla por intento de formulario (no por toque): un segundo
 *   toque o un reintento manual tras timeout llega con la MISMA clave y el servidor lo deduplica.
 * - Si falla por red (offline/timeout), encola la operación con esa misma clave para reintentarla
 *   al recuperar conexión: sin doble abono (§3.7 confiabilidad).
 * - React Query no reintenta mutaciones (el reintento seguro lo gobierna el transporte/cola).
 */
export function useRegisterCashPayment() {
  const qc = useQueryClient();
  return useMutation<RegisterResult, unknown, RegisterCashPaymentVariables>({
    mutationFn: async ({ creditId, amountMinor, paidOn, cashBoxId, idempotencyKey }) => {
      const extra = { ...(paidOn ? { paidOn } : {}), ...(cashBoxId ? { cashBoxId } : {}) };
      try {
        const result = unwrap(
          await withRequestOptions({ idempotencyKey }, () =>
            api.registerCashPayment({
              headers: tenantHeader(),
              params: { creditId },
              body: { amountMinor, ...extra },
            }),
          ),
        );
        return { queued: false, balanceMinor: result.balanceMinor };
      } catch (err) {
        // Sin conexión: persistir para reenvío con la misma clave (idempotente).
        if (isApiError(err) && err.status === 0) {
          await enqueue(CASH_PAYMENT_KIND, { creditId, amountMinor, ...extra }, idempotencyKey);
          return { queued: true };
        }
        throw err;
      }
    },
    onSuccess: (_res, { creditId }) => {
      void qc.invalidateQueries({ queryKey: paymentKeys.list(creditId) });
      void qc.invalidateQueries({ queryKey: creditKeys.portfolio(creditId) });
      // El cronograma, los abonos, la deuda y el atraso del crédito (detalle y listados de cartera)
      // y las cifras del inicio cambian en el acto: sin esto se veían los datos viejos hasta recargar.
      void qc.invalidateQueries({ queryKey: accountKeys.all });
      void qc.invalidateQueries({ queryKey: dashboardKeys.all });
      // El cobro entró a la caja de ruta: saldos, "efectivo en poder" y la rendición cambian.
      void qc.invalidateQueries({ queryKey: cashBoxKeys.all });
      void qc.invalidateQueries({ queryKey: remittanceKeys.all });
      // Y el cliente cambia de "por cobrar" a "cobrado hoy" en Mis cobros (y en el inicio).
      void qc.invalidateQueries({ queryKey: collectionTodayKeys.all });
      void qc.invalidateQueries({ queryKey: ["collections", "visits"] });
    },
  });
}

/** Conciliación bancaria (operación de dinero idempotente). */
export function useReconcilePayments() {
  return useMutation({
    mutationFn: async () => {
      const idempotencyKey = newIdempotencyKey();
      return unwrap(
        await withRequestOptions({ idempotencyKey }, () =>
          api.reconcilePayments({ headers: tenantHeader(), body: {} }),
        ),
      );
    },
  });
}
