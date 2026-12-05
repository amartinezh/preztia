import { type ReactNode, useRef, useState } from "react";
import { Modal as RNModal, Pressable, useWindowDimensions, View } from "react-native";
import { useTheme } from "../hooks/use-theme";
import { Text } from "../primitives/text";
import { Button } from "./button";
import { placeMenu, type WindowRect } from "./menu-placement";

export type ActionMenuItem = {
  key: string;
  label: string;
  onSelect: () => void;
  /** Glifo a la izquierda; recibe el color con que pintarlo. */
  icon?: (color: string) => ReactNode;
  disabled?: boolean;
};

export type ActionMenuProps = {
  /** Etiqueta visible del disparador (p. ej. "Más"). */
  label: string;
  items: readonly ActionMenuItem[];
  /** Glifo del disparador; recibe el color de su etiqueta. */
  icon?: (color: string) => ReactNode;
  /** Etiqueta accesible del fondo que cierra el menú (la app la traduce). */
  closeLabel?: string;
};

const MENU_WIDTH = 240;
// Cada opción mide al menos lo que un hit target táctil (44 px); el menú suma su relleno vertical.
const ITEM_HEIGHT = 44;
const MENU_PADDING_Y = 4;

/**
 * Menú de acciones secundarias anclado a su disparador ("⋯ Más"): agrupa acciones de uso
 * ocasional para que la fila de botones de una cabecera no se desborde. Se abre debajo del
 * disparador (o encima si no cabe) sin salirse de la ventana (`placeMenu`), y se cierra al elegir,
 * al tocar fuera, con Escape (web) o con el botón atrás (Android).
 *
 * Igual que `Modal`, el fondo que cierra es HERMANO del panel (no lo envuelve): en web cada
 * `Pressable` es un `<button>` y anidarlos produciría HTML inválido.
 */
export function ActionMenu({ label, items, icon, closeLabel = "Cerrar" }: ActionMenuProps) {
  const { colors } = useTheme();
  const viewport = useWindowDimensions();
  const triggerRef = useRef<View>(null);
  const [anchor, setAnchor] = useState<WindowRect | null>(null);

  if (items.length === 0) return null;

  const open = () =>
    triggerRef.current?.measureInWindow((x, y, width, height) => setAnchor({ x, y, width, height }));
  const close = () => setAnchor(null);
  const select = (item: ActionMenuItem) => {
    close();
    item.onSelect();
  };
  const placement = anchor
    ? placeMenu({
        anchor,
        menuWidth: MENU_WIDTH,
        menuHeight: items.length * ITEM_HEIGHT + 2 * MENU_PADDING_Y,
        viewport,
      })
    : null;

  return (
    <>
      {/* `collapsable={false}`: en Android un View sin estilo propio puede aplanarse y no medirse. */}
      <View ref={triggerRef} collapsable={false}>
        <Button label={label} variant="ghost" size="sm" icon={icon} onPress={open} aria-expanded={anchor !== null} />
      </View>
      <RNModal visible={anchor !== null} transparent animationType="fade" statusBarTranslucent onRequestClose={close}>
        <Pressable accessibilityRole="button" accessibilityLabel={closeLabel} onPress={close} className="absolute inset-0" />
        {placement ? (
          <View
            role="menu"
            aria-label={label}
            style={{ position: "absolute", top: placement.top, left: placement.left, width: placement.width }}
            className="overflow-hidden rounded-xl border border-zinc-200 bg-white py-1 shadow-lg dark:border-zinc-700 dark:bg-zinc-900"
          >
            {items.map((item) => (
              <Pressable
                key={item.key}
                role="menuitem"
                disabled={item.disabled}
                aria-disabled={item.disabled}
                onPress={() => select(item)}
                className="min-h-[44px] flex-row items-center gap-3 px-4 active:bg-zinc-100 disabled:opacity-50 web:outline-none web:hover:bg-zinc-100 web:focus-visible:bg-zinc-100 dark:active:bg-zinc-800 dark:web:hover:bg-zinc-800 dark:web:focus-visible:bg-zinc-800"
              >
                {item.icon ? item.icon(colors.textMuted) : null}
                <Text variant="label" className="flex-1 text-base" numberOfLines={1}>
                  {item.label}
                </Text>
              </Pressable>
            ))}
          </View>
        ) : null}
      </RNModal>
    </>
  );
}
