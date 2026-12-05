import { type ReactNode } from "react";
import { Pressable, View } from "react-native";
import { Text } from "../primitives/text";

export type ListItemProps = {
  title: string;
  subtitle?: string;
  /** Contenido a la derecha: importe, badge de estado, chevron, etc. */
  trailing?: ReactNode;
  onPress?: () => void;
};

// Estilo base de la fila, compartido por la versión interactiva y la no interactiva. `flex-wrap`:
// si `trailing` no cabe junto al título, baja a su propia línea en vez de aplastar el título.
const ROW =
  "flex-row flex-wrap items-center justify-between gap-3 rounded-xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900";

/**
 * Fila de listado accesible y consistente (créditos, pagos, zonas). Si no hay `onPress` se
 * renderiza como `View` (no como botón): en web `Pressable` es un `<button>`, y una fila no
 * interactiva con un botón/switch en `trailing` produciría `<button>` dentro de `<button>`.
 *
 * El título conserva un ancho mínimo legible (`min-w-[140px]`, ≈15 caracteres): antes era solo
 * `flex-1` y, con varios botones en `trailing` en un teléfono, se encogía a 0 px y el nombre salía
 * una letra por línea. `trailing` nunca excede el ancho de la fila (`max-w-full`); si agrupa
 * varios controles, su `Row` debe llevar `flex-wrap` para repartirlos en varias líneas.
 */
export function ListItem({ title, subtitle, trailing, onPress }: ListItemProps) {
  const content = (
    <>
      <View className="min-w-[140px] flex-1 gap-0.5">
        <Text variant="label" className="text-base">
          {title}
        </Text>
        {subtitle ? (
          <Text variant="caption" tone="muted">
            {subtitle}
          </Text>
        ) : null}
      </View>
      {trailing ? <View className="ml-auto max-w-full">{trailing}</View> : null}
    </>
  );

  if (!onPress) {
    return <View className={ROW}>{content}</View>;
  }
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      className={`${ROW} active:opacity-70 web:transition-opacity`}
    >
      {content}
    </Pressable>
  );
}
