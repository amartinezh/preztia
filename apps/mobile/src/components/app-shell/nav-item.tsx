import { Platform, Pressable, View, type PressableProps, type PressableStateCallbackType } from "react-native";
import { brand, Text, useTheme } from "@preztiaos/ui";

import { NavIcon, type NavIconName } from "./nav-icon";

type Orientation = "horizontal" | "vertical";

export type NavItemProps = Omit<PressableProps, "children"> & {
  label: string;
  icon: NavIconName;
  /** `horizontal` → ítem de la barra superior (escritorio); `vertical` → ítem de tabs inferior (móvil). */
  orientation: Orientation;
  /** Barra inferior con muchas pestañas para su ancho: etiqueta un punto más chica para que quepa. */
  dense?: boolean;
  /** Inyectado por `<TabTrigger asChild>`: indica si esta pestaña está activa. */
  isFocused?: boolean;
};

const TAB_ICON_SIZE = 22;
// En la barra superior el ícono acompaña a la etiqueta de 14 px: 18 px mantiene el peso óptico.
const DESKTOP_ICON_SIZE = 18;
// El indicador del activo se monta sobre el borde inferior de 1 px de la barra (no encima de él).
const ACTIVE_INDICATOR_OFFSET = -1;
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
 * Semántica según plataforma. En web la navegación es un `<nav>` de ENLACES y el actual lleva
 * `aria-current="page"` (lo que anuncian los lectores de pantalla en la navegación de un sitio;
 * `role="tab"` sin `tablist` ni `aria-selected` no anunciaba cuál estaba activa). En nativo las
 * barras son pestañas: `tab` + estado `selected`.
 */
function itemSemantics(isFocused: boolean): Partial<PressableProps> {
  if (Platform.OS === "web") {
    // `aria-current` no está en los tipos de React Native, pero react-native-web lo emite tal cual.
    const current = isFocused ? { "aria-current": "page" } : {};
    return { role: "link", ...current } as Partial<PressableProps>;
  }
  return { accessibilityRole: "tab", accessibilityState: { selected: isFocused } };
}

/** react-native-web añade `hovered` al estado del `Pressable` (los tipos de RN solo declaran `pressed`). */
function isHovered(state: PressableStateCallbackType): boolean {
  return (state as PressableStateCallbackType & { hovered?: boolean }).hovered === true;
}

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

  // Activo: el mismo tono de marca que `Text tone="primary"`, para que icono y etiqueta se lean como uno.
  const activeColor = scheme === "dark" ? brand[400] : brand[600];

  if (orientation === "horizontal") {
    // Tres estados que no se confunden: activo = texto/ícono de marca + barra inferior de 2 px
    // (≥3:1 frente a la barra); hover = fondo gris tenue y texto más oscuro; foco = anillo.
    return (
      <Pressable
        {...itemSemantics(isFocused)}
        className="group justify-center self-stretch px-0.5 web:cursor-pointer web:outline-none"
        {...pressable}
      >
        {(state) => {
          const hovered = !isFocused && isHovered(state);
          return (
            <>
              <View
                className={`h-10 flex-row items-center gap-1.5 rounded-lg px-2.5 web:transition-colors web:group-focus-visible:ring-2 web:group-focus-visible:ring-brand-500 ${
                  isFocused
                    ? ""
                    : state.pressed
                      ? "bg-zinc-200 dark:bg-zinc-700"
                      : hovered
                        ? "bg-zinc-100 dark:bg-zinc-800"
                        : ""
                }`}
              >
                <NavIcon
                  name={icon}
                  size={DESKTOP_ICON_SIZE}
                  color={isFocused ? activeColor : hovered ? colors.text : colors.textMuted}
                />
                <Text variant="label" tone={isFocused ? "primary" : hovered ? "default" : "muted"} numberOfLines={1}>
                  {label}
                </Text>
              </View>
              {isFocused ? (
                <View
                  className="absolute left-2 right-2 h-0.5 rounded-t-full bg-brand-600 dark:bg-brand-400"
                  style={{ bottom: ACTIVE_INDICATOR_OFFSET }}
                />
              ) : null}
            </>
          );
        }}
      </Pressable>
    );
  }

  const iconColor = isFocused ? activeColor : colors.textMuted;

  return (
    <Pressable
      {...itemSemantics(isFocused)}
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
