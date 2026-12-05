import {
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import type { CreateUserInput, UserSummary } from "@preztiaos/contracts";

import { api, tenantHeader, unwrap } from "@/core/api/client";

const PAGE_SIZE = 20;
// El nombre de la empresa y el propio cambian rara vez: la cabecera no los vuelve a pedir en cada pantalla.
const PROFILE_STALE_MS = 10 * 60 * 1000;

export const userKeys = {
  all: ["users"] as const,
  list: (role?: string) => [...userKeys.all, "list", role ?? "all"] as const,
  // Bajo `all`: editar usuarios (p. ej. el propio nombre visible) también refresca la cabecera.
  me: () => [...userKeys.all, "me"] as const,
};

/**
 * Perfil de la sesión para la cabecera: nombre visible y nombre de la empresa. Solo para roles con
 * empresa (`enabled`): el SUPER_ADMIN no tiene tenant. La caché se vacía al cerrar sesión.
 */
export function useMyProfile(enabled: boolean) {
  return useQuery({
    queryKey: userKeys.me(),
    queryFn: async () => unwrap(await api.getMyProfile({ headers: tenantHeader() })),
    enabled,
    staleTime: PROFILE_STALE_MS,
  });
}

/** Lista paginada de usuarios del tenant, opcionalmente filtrada por rol. */
export function useUsersList(role?: UserSummary["role"]) {
  return useInfiniteQuery({
    queryKey: userKeys.list(role),
    initialPageParam: 1,
    queryFn: async ({ pageParam }) =>
      unwrap(
        await api.listUsers({
          headers: tenantHeader(),
          query: { page: pageParam, pageSize: PAGE_SIZE, ...(role ? { role } : {}) },
        }),
      ),
    getNextPageParam: (last) =>
      last.page * last.pageSize < last.total ? last.page + 1 : undefined,
  });
}

export function useCreateUser() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: CreateUserInput) =>
      unwrap(await api.createUser({ headers: tenantHeader(), body: input })),
    onSuccess: () => void qc.invalidateQueries({ queryKey: userKeys.all }),
  });
}

/** Campos editables de un usuario; solo viajan los presentes (el contrato exige al menos uno). */
export interface UserPatch {
  active?: boolean;
  zonePaths?: string[];
  /** null borra el nombre visible. */
  displayName?: string | null;
  /** Restablece la contraseña de un usuario del alcance (ADMIN/COORDINATOR). */
  password?: string;
}

export function useUpdateUser() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, ...patch }: { id: string } & UserPatch) =>
      unwrap(
        await api.updateUser({
          headers: tenantHeader(),
          params: { id },
          body: {
            ...(patch.active !== undefined ? { active: patch.active } : {}),
            ...(patch.zonePaths !== undefined ? { zonePaths: patch.zonePaths } : {}),
            ...(patch.displayName !== undefined ? { displayName: patch.displayName } : {}),
            ...(patch.password !== undefined ? { password: patch.password } : {}),
          },
        }),
      ),
    onSuccess: () => void qc.invalidateQueries({ queryKey: userKeys.all }),
  });
}
