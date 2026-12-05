/** Rectángulo en coordenadas de la ventana (lo que devuelve `measureInWindow`). */
export type WindowRect = { x: number; y: number; width: number; height: number };

export type MenuPlacementInput = {
  /** Disparador del menú. */
  anchor: WindowRect;
  menuWidth: number;
  menuHeight: number;
  viewport: { width: number; height: number };
  /** Separación entre el disparador y el menú. */
  gap?: number;
  /** Distancia mínima del menú a los bordes de la ventana. */
  margin?: number;
};

export type MenuPlacement = { top: number; left: number; width: number };

const DEFAULT_GAP = 4;
const DEFAULT_MARGIN = 8;

/**
 * Dónde abrir un menú anclado a su disparador sin que se salga de la ventana.
 *
 * - Alinea el borde DERECHO del menú con el del disparador (los "Más" van al final de una fila de
 *   acciones) y lo desplaza lo necesario para quedar dentro de `margin` en ambos lados.
 * - Abre hacia abajo; si no cabe debajo y arriba hay más espacio, abre hacia arriba.
 * - En una ventana más angosta que el menú, el ancho se reduce para respetar los márgenes.
 *
 * Invariantes: `left ≥ margin`, `left + width ≤ viewport.width − margin` y `top ≥ margin`
 * (siempre que la ventana sea más ancha/alta que dos márgenes).
 */
export function placeMenu({
  anchor,
  menuWidth,
  menuHeight,
  viewport,
  gap = DEFAULT_GAP,
  margin = DEFAULT_MARGIN,
}: MenuPlacementInput): MenuPlacement {
  const width = Math.max(0, Math.min(menuWidth, viewport.width - 2 * margin));
  const rightAligned = anchor.x + anchor.width - width;
  const left = clamp(rightAligned, margin, viewport.width - margin - width);

  const below = anchor.y + anchor.height + gap;
  const spaceBelow = viewport.height - margin - below;
  const spaceAbove = anchor.y - gap - margin;
  const opensUp = menuHeight > spaceBelow && spaceAbove > spaceBelow;
  const top = opensUp ? Math.max(margin, anchor.y - gap - menuHeight) : below;

  return { top, left, width };
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), Math.max(min, max));
}
