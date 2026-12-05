import { useInfiniteQuery, useMutation, useQueryClient } from "@tanstack/react-query";

import { api, tenantHeader, unwrap } from "@/core/api/client";

const PAGE_SIZE = 50;

export const assistedReminderKeys = {
  all: ["collections", "assisted-reminders"] as const,
};

/**
 * Envío asistido: clientes con cuota a hoy del alcance de la persona (cobrador: su cartera;
 * coordinador: sus zonas; ADMIN: todo), pendientes primero, con el recordatorio ya escrito. El
 * conteo de pendientes viene en cada página y es de toda la lista.
 */
export function useAssistedReminders(options: { enabled?: boolean } = {}) {
  return useInfiniteQuery({
    queryKey: assistedReminderKeys.all,
    initialPageParam: 1,
    queryFn: async ({ pageParam }) =>
      unwrap(
        await api.listAssistedReminders({
          headers: tenantHeader(),
          query: { page: pageParam, pageSize: PAGE_SIZE },
        }),
      ),
    getNextPageParam: (last) => (last.page * last.pageSize < last.total ? last.page + 1 : undefined),
    // Cambia con cada envío (aquí, del número oficial o de otro operador): nunca rancia al volver.
    staleTime: 0,
    enabled: options.enabled ?? true,
  });
}

/**
 * Constancia de que se abrió el WhatsApp con el recordatorio de un crédito: el servidor lo audita y
 * reserva el día (el envío automático ya no le escribe otra vez hoy). Refresca la lista al final.
 */
export function useRecordAssistedReminder() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (creditId: string) =>
      unwrap(await api.recordAssistedReminder({ headers: tenantHeader(), params: { creditId }, body: {} })),
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: assistedReminderKeys.all });
    },
  });
}
