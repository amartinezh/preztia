import { View, type ViewProps } from "react-native";

export type ContainerProps = ViewProps & {
  /** Limita el ancho y centra el contenido en pantallas grandes (web/tablet). */
  centered?: boolean;
  /**
   * Ancho del eje de la app (`maxAppWidth`, 1200 px) en vez del de lectura (880 px): para las
   * pantallas de trabajo bajo la barra superior, que así alinean con ella.
   */
  wide?: boolean;
  className?: string;
};

/**
 * Contenedor de contenido responsivo: ocupa todo el ancho en móvil y se limita a
 * un ancho legible centrado en pantallas grandes. La perfección web depende de no
 * estirar líneas de texto a todo lo ancho del monitor.
 */
export function Container({ centered = true, wide = false, className, ...rest }: ContainerProps) {
  const maxWidth = wide ? "max-w-app" : "max-w-[880px]";
  return (
    <View
      className={`w-full px-4 ${centered ? `mx-auto ${maxWidth}` : ""} ${className ?? ""}`}
      {...rest}
    />
  );
}
