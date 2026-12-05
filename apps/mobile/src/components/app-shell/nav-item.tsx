import { Pressable, View, type PressableProps } from "react-native";
import { brand, Text, useTheme } from "@preztiaos/ui";

import { NavIcon, type NavIconName } from "./nav-icon";

type Orientation = "horizontal" | "vertical";

export type NavItemProps = Omit<PressableProps, "children"> & {
  label: string;
  icon: NavIconName;
  /** `horizontal` → píldora en la barra superior (web); `vertical` → ítem de tabs inferior (móvil). */
  orientation: Orientation;
  /** Barra inferior con muchas pestañas para su ancho: etiqueta un punto más chica para que quepa. */
  dense?: boolean;
  /** Inyectado por `<TabTrigger asChild>`: indica si esta pestaña está activa. */
  isFocused?: boolean;
};

const TAB_ICON_SIZE = 22;
// Tamaño de la etiqueta de la barra inferior. Va en `style` (no en clase) porque la clase del
// variante `caption` (`text-xs`) gana en la cascada CSS de web a una clase de tamaño adicional.
// La densa usa los 10 pt estándar de la barra de pestañas de iOS.
const TAB_LABEL_TYPE = {
  regular: { fontSize: 11, lineHeight: 14 },
  dense: { fontSize: 10, lineHeight: 13 },
} as const;
// Si la etiqueta no cabe en su celda (pantallas muy angostas, pt-BR), se encoge hasta este factor
// en nativo antes de recortarse con "…"; nunca invade la pestaña vecina.
const LABEL_MIN_FONT_SCALE = 0.85;

/**
 * Botón de navegación del shell. Se usa como hijo de `<TabTrigger asChild>`, por lo que recibe
 * `isFocused` y `onPress` del router. No conoce rutas: solo presenta el estado activo.
 *
 * `TabTrigger asChild` inyecta además `style={{ flexDirection: "row", justifyContent:
 * "space-between" }}`, que como estilo en línea gana a las clases y ponía el indicador AL LADO
 * de la etiqueta (desbordando la celda). Ese estilo se descarta: el layout lo decide este ítem.
 */
export function NavItem({
  label,
  icon,
  orientation,
  dense = false,
  isFocused = false,
  style: _injectedTriggerStyle,
  ...pressable
}: NavItemProps) {
  const { scheme, colors } = useTheme();

  if (orientation === "horizontal") {
    return (
      <Pressable
        accessibilityRole="tab"
        accessibilityState={{ selected: isFocused }}
        className={`min-h-[40px] items-center justify-center rounded-full px-4 web:outline-none web:transition-colors web:focus-visible:ring-2 web:focus-visible:ring-brand-500 ${
          isFocused
            ? "bg-brand-50 dark:bg-zinc-800"
            : "active:bg-zinc-100 web:hover:bg-zinc-100 dark:active:bg-zinc-800 dark:web:hover:bg-zinc-800"
        }`}
        {...pressable}
      >
        <Text variant="label" tone={isFocused ? "primary" : "muted"} className="text-[15px]">
          {label}
        </Text>
      </Pressable>
    );
  }

  // Activo: el mismo tono de marca que `Text tone="primary"`, para que icono y etiqueta se lean como uno.
  const iconColor = isFocused
    ? scheme === "dark"
      ? brand[400]
      : brand[600]
    : colors.textMuted;

  return (
    <Pressable
      accessibilityRole="tab"
      accessibilityState={{ selected: isFocused }}
      accessibilityLabel={label}
      className="group min-h-[60px] min-w-0 flex-1 items-center justify-center gap-1 px-0.5 pb-1.5 pt-2 web:cursor-pointer web:outline-none"
      {...pressable}
    >
      {({ pressed }) => (
        <>
          {/* Píldora del estado activo (estilo Material 3): envuelve al icono, no a la celda. */}
          <View
            className={`h-8 w-full max-w-[56px] items-center justify-center rounded-full web:transition-colors web:group-focus-visible:ring-2 web:group-focus-visible:ring-brand-500 ${
              isFocused
                ? "bg-brand-100 dark:bg-brand-500/20"
                : pressed
                  ? "bg-zinc-200 dark:bg-zinc-700"
                  : "web:group-hover:bg-zinc-100 dark:web:group-hover:bg-zinc-800"
            }`}
          >
            <NavIcon name={icon} size={TAB_ICON_SIZE} color={iconColor} />
          </View>
          <Text
            variant="caption"
            tone={isFocused ? "primary" : "muted"}
            numberOfLines={1}
            adjustsFontSizeToFit
            minimumFontScale={LABEL_MIN_FONT_SCALE}
            style={dense ? TAB_LABEL_TYPE.dense : TAB_LABEL_TYPE.regular}
            className={`w-full text-center tracking-tight ${
              isFocused ? "font-semibold" : "font-medium"
            }`}
          >
            {label}
          </Text>
        </>
      )}
    </Pressable>
  );
}
