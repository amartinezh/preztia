import type { Href } from "expo-router";

import { can } from "@/core/auth/authorization";
import { useSession } from "@/core/auth/session";
import { useT } from "@/core/i18n";
import { hasVisibleSettingsSections } from "@/features/settings/hooks/use-permissions";

import type { NavIconName } from "./nav-icon";

export type NavGroup = {
  /** Nombre de la ruta (archivo en `(tabs)/`) que registra la pestaña. */
  name: string;
  href: Href;
  label: string;
  /** Glifo que acompaña la etiqueta en la barra inferior (móvil). */
  icon: NavIconName;
};

/**
 * Grupos del menú según el rol. Reduce las ~11 pestañas del legado a ≤5 grupos coherentes:
 * Cartera (créditos+cuentas), Solicitudes, Dinero (tesorería+cajas+movimientos) y Clientes
 * (clientes+pagos+movimientos por cliente) y Ajustes. La autoridad real la imponen backend +
 * RLS; esto solo decide qué se ofrece.
 */
export function useNavGroups(): NavGroup[] {
  const { role } = useSession();
  const { t } = useT();

  if (role === "SUPER_ADMIN") {
    const groups: NavGroup[] = [
      { name: "tenants", href: "/tenants" as Href, label: t("tenants.tab"), icon: "companies" },
    ];
    if (hasVisibleSettingsSections(role)) {
      groups.push({ name: "settings", href: "/settings" as Href, label: t("nav.settings"), icon: "settings" });
    }
    return groups;
  }

  // El COBRADOR tiene un perfil enfocado en salir a cobrar: Inicio, Visitas (su ruta de cobro:
  // pendientes/visitados + mapa), Mi caja (su efectivo y su rendición diaria) y Clientes (sus
  // clientes asignados + registro de abono). No ve la
  // Cartera completa (navegar todos los créditos no es su tarea); el detalle del cobro y el abono
  // se alcanzan desde Visitas.
  if (role === "COLLECTOR") {
    return [
      { name: "index", href: "/" as Href, label: t("nav.inicio"), icon: "home" },
      { name: "visitas", href: "/visitas" as Href, label: t("visits.tab"), icon: "visits" },
      { name: "micaja", href: "/micaja" as Href, label: t("remittance.mine.tab"), icon: "wallet" },
      { name: "cuentas", href: "/cuentas" as Href, label: t("nav.cuentas"), icon: "clients" },
    ];
  }

  const groups: NavGroup[] = [];

  // Panel de bienvenida: es la RUTA RAÍZ ("/" → index), por lo que es lo primero que se ve al
  // abrir la app y tras iniciar sesión. La autoridad fina la imponen backend + RLS; aquí solo
  // decidimos qué se ofrece.
  groups.push({ name: "index", href: "/" as Href, label: t("nav.inicio"), icon: "home" });

  if (can(role, "credit:read")) {
    groups.push({ name: "cartera", href: "/cartera" as Href, label: t("nav.cartera"), icon: "portfolio" });
  }
  if (can(role, "application:review")) {
    groups.push({ name: "applications", href: "/applications" as Href, label: t("review.tab"), icon: "inbox" });
  }
  if (can(role, "cash:manage")) {
    groups.push({ name: "cash", href: "/cash" as Href, label: t("cash.tab"), icon: "money" });
  }
  // Clientes agrupa Clientes + Pagos + Movimientos por cliente (+ Cobradores/Operación según rol).
  if (
    can(role, "client:read") ||
    can(role, "borrower:manage") ||
    can(role, "payment:register") ||
    can(role, "payment:reconcile")
  ) {
    groups.push({ name: "cuentas", href: "/cuentas" as Href, label: t("nav.cuentas"), icon: "clients" });
  }
  // Ajustes solo se ofrece si el rol puede ver al menos una sección; si no (COLLECTOR),
  // la pestaña sería un callejón sin salida ("No tienes acceso a la configuración").
  if (hasVisibleSettingsSections(role)) {
    groups.push({ name: "settings", href: "/settings" as Href, label: t("nav.settings"), icon: "settings" });
  }

  return groups;
}
