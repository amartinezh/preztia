import { useState } from "react";
import { Pressable, View } from "react-native";
import { Modal, Row, Stack, Text, useTheme } from "@preztiaos/ui";

import { useSession } from "@/core/auth/session";
import { type MessageKey, SUPPORTED_LOCALES, setLocale, useT } from "@/core/i18n";
import { useMyProfile } from "@/features/users/api/queries";
import { ChangePasswordModal } from "@/features/users/components/change-password-modal";

import { NavIcon } from "./nav-icon";
import { UserAvatar } from "./user-avatar";

const TRIGGER_AVATAR_SIZE = 32;
const PROFILE_AVATAR_SIZE = 64;
const CHEVRON_SIZE = 16;
// Un nombre de empresa largo se recorta con "…" en vez de empujar la navegación.
const COMPANY_NAME_MAX_WIDTH = 180;

/**
 * Cómo se presenta el disparador: solo el avatar (cabecera del móvil), avatar + ▾ (escritorio
 * angosto, donde el espacio es de las pestañas) o avatar + nombre de la empresa + ▾.
 */
export type UserMenuLayout = "avatar" | "avatarChevron" | "full";

const ROLE_KEY: Record<string, MessageKey> = {
  SUPER_ADMIN: "users.role.superAdmin",
  ADMIN: "users.role.admin",
  COORDINATOR: "users.role.coordinator",
  COLLECTOR: "users.role.collector",
};

/**
 * Identidad del usuario logueado en la barra del shell. Muestra en qué EMPRESA se está trabajando
 * (lo que más orienta en una plataforma multiempresa) y el ▾ anuncia que abre un menú: perfil
 * (nombre, rol, empresa, zonas), idioma de la interfaz (Español / Português), "Cambiar contraseña"
 * y "Cerrar sesión". Rol y zonas salen del JWT; los nombres, de `GET /me/profile`.
 */
export function UserMenu({ layout = "full" }: { layout?: UserMenuLayout }) {
  const { t, locale } = useT();
  const { colors } = useTheme();
  const { claims, role, signOut } = useSession();
  const [open, setOpen] = useState(false);
  const [changingPassword, setChangingPassword] = useState(false);
  // El SUPER_ADMIN no pertenece a una empresa: no hay perfil de tenant que pedir.
  const profile = useMyProfile(role !== null && role !== "SUPER_ADMIN").data;

  const roleKey = role ? ROLE_KEY[role] : undefined;
  const roleLabel = roleKey ? t(roleKey) : role ?? "—";
  // Mientras llega el perfil (o sin empresa) se muestra el rol: el botón nunca queda vacío.
  const triggerText = profile?.tenantName ?? roleLabel;
  const showText = layout === "full";
  const showChevron = layout !== "avatar";

  return (
    <>
      <Pressable
        accessibilityRole="button"
        // El nombre accesible contiene el texto visible (WCAG 2.5.3) y la empresa aunque no se vea.
        accessibilityLabel={`${t("user.menu.title")} · ${triggerText}`}
        aria-expanded={open}
        onPress={() => setOpen(true)}
        className={`h-10 flex-row items-center gap-2 rounded-full border border-zinc-200 p-[3px] active:bg-zinc-100 web:outline-none web:transition-colors web:hover:border-brand-300 web:hover:bg-zinc-50 web:focus-visible:ring-2 web:focus-visible:ring-brand-500 dark:border-zinc-700 dark:active:bg-zinc-800 dark:web:hover:border-brand-500 dark:web:hover:bg-zinc-800 ${
          showChevron ? "pr-2" : ""
        }`}
      >
        <UserAvatar role={role} size={TRIGGER_AVATAR_SIZE} />
        {showText ? (
          <Text variant="label" numberOfLines={1} style={{ maxWidth: COMPANY_NAME_MAX_WIDTH }}>
            {triggerText}
          </Text>
        ) : null}
        {showChevron ? <NavIcon name="chevronDown" size={CHEVRON_SIZE} color={colors.textMuted} /> : null}
      </Pressable>

      <Modal visible={open} onClose={() => setOpen(false)} title={t("user.menu.title")} closeLabel={t("common.close")}>
        <Stack gap="lg" className="p-4">
          <View className="items-center gap-2">
            <UserAvatar role={role} size={PROFILE_AVATAR_SIZE} />
            <Text variant="heading">{profile?.displayName ?? roleLabel}</Text>
          </View>
          <Stack gap="sm">
            <Row className="justify-between">
              <Text tone="muted">{t("user.role")}</Text>
              <Text variant="label">{roleLabel}</Text>
            </Row>
            <Row className="justify-between">
              <Text tone="muted">{t("user.tenant")}</Text>
              {profile ? (
                <Text variant="label" numberOfLines={1} className="shrink pl-4 text-right">
                  {profile.tenantName}
                </Text>
              ) : (
                <Text variant="code">{claims?.tenantId.slice(0, 8) ?? "—"}</Text>
              )}
            </Row>
            <Row className="justify-between">
              <Text tone="muted">{t("user.zones")}</Text>
              <Text variant="label">{claims?.zonePaths.length ?? 0}</Text>
            </Row>
          </Stack>

          {/* Idioma de la interfaz del operador: cambia al instante y se recuerda en el dispositivo. */}
          <Stack gap="xs" className="border-t border-zinc-200 pt-3 dark:border-zinc-800">
            <Text tone="muted">{t("user.menu.language")}</Text>
            <Row gap="sm">
              {SUPPORTED_LOCALES.map((option) => {
                const selected = option === locale;
                return (
                  <Pressable
                    key={option}
                    accessibilityRole="button"
                    accessibilityState={{ selected }}
                    onPress={() => setLocale(option)}
                    className={`min-h-[40px] justify-center rounded-full border px-4 ${
                      selected ? "border-brand-600 bg-brand-50 dark:bg-zinc-800" : "border-zinc-200 dark:border-zinc-700"
                    }`}
                  >
                    <Text variant="label" tone={selected ? "primary" : "muted"}>
                      {t(`language.${option}`)}
                    </Text>
                  </Pressable>
                );
              })}
            </Row>
          </Stack>

          <View className="gap-2 border-t border-zinc-200 pt-3 dark:border-zinc-800">
            <Pressable
              accessibilityRole="button"
              onPress={() => {
                setOpen(false);
                setChangingPassword(true);
              }}
              className="min-h-[48px] flex-row items-center rounded-xl px-3 active:bg-zinc-100 dark:active:bg-zinc-800"
            >
              <Text variant="label">{t("user.menu.changePassword")}</Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              onPress={() => {
                setOpen(false);
                void signOut();
              }}
              className="min-h-[48px] flex-row items-center rounded-xl px-3 active:bg-red-50 dark:active:bg-red-950"
            >
              <Text variant="label" tone="danger">
                {t("auth.signOut")}
              </Text>
            </Pressable>
          </View>
        </Stack>
      </Modal>

      <ChangePasswordModal visible={changingPassword} onClose={() => setChangingPassword(false)} />
    </>
  );
}
