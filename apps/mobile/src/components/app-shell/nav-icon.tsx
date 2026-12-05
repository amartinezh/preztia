import type { ReactNode } from "react";
import Svg, { Circle, Path, Rect } from "react-native-svg";

/**
 * Glifos de línea del shell: uno por grupo del menú (ver `useNavGroups`) más los de la cabecera y
 * las acciones de pantalla (chevron del menú de cuenta, mapa, ruta, "más", exportar, cargar, nuevo).
 */
export type NavIconName =
  | "home"
  | "portfolio"
  | "inbox"
  | "money"
  | "clients"
  | "settings"
  | "visits"
  | "wallet"
  | "companies"
  | "chevronDown"
  | "map"
  | "route"
  | "more"
  | "download"
  | "upload"
  | "plus";

// Trazo fino y redondeado, legible a 20–24 px en pantallas pequeñas.
const STROKE_WIDTH = 1.9;

/**
 * Iconos de línea en SVG vectorial (sin fuentes de iconos ni assets binarios), coherentes con
 * los glifos propios de la app. Pinta en un solo color para que el estado activo/inactivo lo
 * decida quien lo usa.
 */
export function NavIcon({ name, size = 22, color }: { name: NavIconName; size?: number; color: string }) {
  return (
    <Svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke={color}
      strokeWidth={STROKE_WIDTH}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {GLYPHS[name]}
    </Svg>
  );
}

const GLYPHS: Record<NavIconName, ReactNode> = {
  home: (
    <>
      <Path d="M3 10a2 2 0 0 1 .7-1.53l7-6a2 2 0 0 1 2.6 0l7 6A2 2 0 0 1 21 10v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
      <Path d="M15 21v-8a1 1 0 0 0-1-1h-4a1 1 0 0 0-1 1v8" />
    </>
  ),
  portfolio: (
    <>
      <Rect x={2} y={7} width={20} height={14} rx={2} />
      <Path d="M16 21V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16" />
    </>
  ),
  inbox: (
    <>
      <Path d="M22 12h-6l-2 3h-4l-2-3H2" />
      <Path d="M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z" />
    </>
  ),
  money: (
    <>
      <Rect x={2} y={6} width={20} height={12} rx={2} />
      <Circle cx={12} cy={12} r={2.5} />
      <Path d="M6 12h.01M18 12h.01" />
    </>
  ),
  clients: (
    <>
      <Path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
      <Circle cx={9} cy={7} r={4} />
      <Path d="M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75" />
    </>
  ),
  settings: <Path d="M21 4h-7M10 4H3M21 12h-9M8 12H3M21 20h-5M12 20H3M14 2v4M8 10v4M16 18v4" />,
  visits: (
    <>
      <Path d="M20 10c0 5-5.54 10.19-7.4 11.8a1 1 0 0 1-1.2 0C9.54 20.19 4 15 4 10a8 8 0 0 1 16 0" />
      <Circle cx={12} cy={10} r={3} />
    </>
  ),
  wallet: (
    <>
      <Path d="M19 7V4a1 1 0 0 0-1-1H5a2 2 0 0 0 0 4h15a1 1 0 0 1 1 1v4h-3a2 2 0 0 0 0 4h3a1 1 0 0 0 1-1v-2a1 1 0 0 0-1-1" />
      <Path d="M3 5v14a2 2 0 0 0 2 2h15a1 1 0 0 0 1-1v-4" />
    </>
  ),
  companies: (
    <>
      <Path d="M6 22V4a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v18z" />
      <Path d="M6 12H4a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2h2M18 9h2a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-2" />
      <Path d="M10 6h4M10 10h4M10 14h4M10 18h4" />
    </>
  ),
  chevronDown: <Path d="M6 9l6 6 6-6" />,
  map: (
    <>
      <Path d="M14.11 5.55a2 2 0 0 0 1.78 0l3.66-1.83A1 1 0 0 1 21 4.62v12.76a1 1 0 0 1-.55.9l-4.56 2.27a2 2 0 0 1-1.78 0l-4.22-2.1a2 2 0 0 0-1.78 0l-3.66 1.83A1 1 0 0 1 3 19.38V6.62a1 1 0 0 1 .55-.9l4.56-2.27a2 2 0 0 1 1.78 0z" />
      <Path d="M15 5.76v15M9 3.24v15" />
    </>
  ),
  route: (
    <>
      <Circle cx={6} cy={19} r={3} />
      <Path d="M9 19h8.5a3.5 3.5 0 0 0 0-7h-11a3.5 3.5 0 0 1 0-7H15" />
      <Circle cx={18} cy={5} r={3} />
    </>
  ),
  more: (
    <>
      <Circle cx={5} cy={12} r={1} />
      <Circle cx={12} cy={12} r={1} />
      <Circle cx={19} cy={12} r={1} />
    </>
  ),
  download: <Path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3" />,
  upload: <Path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M17 8l-5-5-5 5M12 3v12" />,
  plus: <Path d="M5 12h14M12 5v14" />,
};
