import { useId } from "react";
import Svg, { Circle, Defs, LinearGradient, Path, RadialGradient, Rect, Stop } from "react-native-svg";
import { brand } from "@preztiaos/ui";

/** Paleta de la ilustración del logo (fuera de ella todo color sale de los tokens). */
const LOGO_PALETTE = {
  coinLight: "#fde68a",
  coinDark: "#f59e0b",
  coinRim: "#d97706",
  leaf: "#34d399",
  leafLight: "#6ee7b7",
  leafVein: "#059669",
  sparkleWhite: "#ffffff",
} as const;

/**
 * Isotipo de Preztia: un brote que nace de una moneda, la abundancia del dinero que crece.
 * SVG vectorial (sin assets binarios) para verse nítido de 20 px en la cabecera a 512 px en el
 * ícono de la app; el favicon y `icon.png` se generan a partir de este mismo dibujo.
 */
export function BrandLogo({ size = 32 }: { size?: number }) {
  // Ids de degradado únicos por instancia: en web varias copias del logo comparten el documento.
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const tile = `logo-tile-${uid}`;
  const shine = `logo-shine-${uid}`;
  const coin = `logo-coin-${uid}`;

  return (
    <Svg width={size} height={size} viewBox="0 0 64 64">
      <Defs>
        <LinearGradient id={tile} x1="0" y1="0" x2="1" y2="1">
          <Stop offset="0" stopColor={brand[500]} />
          <Stop offset="1" stopColor={brand[700]} />
        </LinearGradient>
        <RadialGradient id={shine} cx="0.22" cy="0.12" r="0.85">
          <Stop offset="0" stopColor={LOGO_PALETTE.sparkleWhite} stopOpacity={0.3} />
          <Stop offset="1" stopColor={LOGO_PALETTE.sparkleWhite} stopOpacity={0} />
        </RadialGradient>
        <LinearGradient id={coin} x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor={LOGO_PALETTE.coinLight} />
          <Stop offset="1" stopColor={LOGO_PALETTE.coinDark} />
        </LinearGradient>
      </Defs>

      <Rect width={64} height={64} rx={16} fill={`url(#${tile})`} />
      <Rect width={64} height={64} rx={16} fill={`url(#${shine})`} />

      {/* Brote: tallo y dos hojas. */}
      <Path d="M32 30.5V19.5" stroke={LOGO_PALETTE.leafLight} strokeWidth={3.2} strokeLinecap="round" />
      <Path d="M32 22.5C33 14.5 39.5 10 47.5 10.5C47 18.5 40.5 23.3 32 22.5Z" fill={LOGO_PALETTE.leaf} />
      <Path
        d="M34 20.6Q39.5 15.4 45.2 12.6"
        stroke={LOGO_PALETTE.leafVein}
        strokeOpacity={0.45}
        strokeWidth={1.3}
        strokeLinecap="round"
        fill="none"
      />
      <Path d="M32 26C30.6 20 25.6 16.3 18.5 16.7C19.3 23.1 24.6 26.9 32 26Z" fill={LOGO_PALETTE.leafLight} />

      {/* Moneda con canto y brillo. */}
      <Circle cx={32} cy={42.5} r={12.5} fill={`url(#${coin})`} />
      <Circle cx={32} cy={42.5} r={8.6} fill="none" stroke={LOGO_PALETTE.coinRim} strokeOpacity={0.5} strokeWidth={2} />
      <Path
        d="M24.4 39.2A8.6 8.6 0 0 1 28.6 34.6"
        stroke={LOGO_PALETTE.sparkleWhite}
        strokeOpacity={0.65}
        strokeWidth={1.8}
        strokeLinecap="round"
        fill="none"
      />

      {/* Destellos. */}
      <Path d="M14.5 33.5q.9 3.1 4 4q-3.1.9-4 4q-.9-3.1-4-4q3.1-.9 4-4z" fill={LOGO_PALETTE.coinLight} />
      <Path
        d="M49.5 31q.55 1.95 2.5 2.5q-1.95.55-2.5 2.5q-.55-1.95-2.5-2.5q1.95-.55 2.5-2.5z"
        fill={LOGO_PALETTE.sparkleWhite}
        fillOpacity={0.85}
      />
    </Svg>
  );
}
