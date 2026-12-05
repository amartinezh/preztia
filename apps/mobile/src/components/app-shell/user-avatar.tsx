import { useId } from "react";
import Svg, { Circle, ClipPath, Defs, G, LinearGradient, Path, Rect, Stop } from "react-native-svg";
import { brand, useTheme } from "@preztiaos/ui";

import type { UserRole } from "@/core/auth/jwt";

/** Paleta de la ilustración del muñeco (fuera de ella todo color sale de los tokens). */
const AVATAR_PALETTE = {
  skin: "#f6d0b0",
  skinEar: "#f3c6a2",
  skinShade: "#e9b48c",
  hair: "#3b3355",
  ink: "#2a2540",
  cheek: "#f28b8b",
  collar: "#ffffff",
} as const;

// La camiseta distingue el rol de un vistazo (mismo muñeco para todos, como un uniforme).
const SHIRT_BY_ROLE: Record<UserRole, string> = {
  SUPER_ADMIN: "#db2777",
  ADMIN: brand[500],
  COORDINATOR: "#059669",
  COLLECTOR: "#d97706",
};

const BACKGROUND_BY_SCHEME = {
  light: { top: brand[100], bottom: brand[200] },
  dark: { top: brand[800], bottom: brand[900] },
} as const;

/**
 * Avatar ilustrado propio de Preztia: un muñeco sonriente con la camiseta del color de su rol.
 * SVG vectorial recortado en círculo; legible desde 24 px en la cabecera del móvil.
 */
export function UserAvatar({ role, size = 32 }: { role: UserRole | null; size?: number }) {
  const { scheme } = useTheme();
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const backgroundId = `avatar-bg-${uid}`;
  const clipId = `avatar-clip-${uid}`;
  const background = BACKGROUND_BY_SCHEME[scheme];
  const shirt = role ? SHIRT_BY_ROLE[role] : brand[500];

  return (
    <Svg width={size} height={size} viewBox="0 0 40 40">
      <Defs>
        <LinearGradient id={backgroundId} x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor={background.top} />
          <Stop offset="1" stopColor={background.bottom} />
        </LinearGradient>
        <ClipPath id={clipId}>
          <Circle cx={20} cy={20} r={20} />
        </ClipPath>
      </Defs>
      <G clipPath={`url(#${clipId})`}>
        <Circle cx={20} cy={20} r={20} fill={`url(#${backgroundId})`} />
        {/* Torso con cuello en V. */}
        <Path d="M5 41C5 32 11.5 27.5 20 27.5S35 32 35 41Z" fill={shirt} />
        <Path
          d="M16.6 27.9L20 31.6L23.4 27.9"
          fill="none"
          stroke={AVATAR_PALETTE.collar}
          strokeWidth={1.4}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <Rect x={17.4} y={22.5} width={5.2} height={5.8} rx={2} fill={AVATAR_PALETTE.skinShade} />
        {/* Cabeza: orejas, cara y pelo con flequillo. */}
        <Circle cx={12.4} cy={17.6} r={1.8} fill={AVATAR_PALETTE.skinEar} />
        <Circle cx={27.6} cy={17.6} r={1.8} fill={AVATAR_PALETTE.skinEar} />
        <Circle cx={20} cy={16.6} r={7.9} fill={AVATAR_PALETTE.skin} />
        <Path
          d="M12.1 16.4C11.8 10.6 15.4 7.6 20.2 7.6C25 7.6 28.4 10.7 27.9 16.2C27.1 13.9 25.7 12.5 24 12C22.7 13.9 19.6 14.9 16.2 14.8C14.6 14.9 13.1 15.4 12.1 16.4Z"
          fill={AVATAR_PALETTE.hair}
        />
        {/* Gesto: ojos, sonrisa y mejillas. */}
        <Circle cx={17.2} cy={17.6} r={1.05} fill={AVATAR_PALETTE.ink} />
        <Circle cx={22.8} cy={17.6} r={1.05} fill={AVATAR_PALETTE.ink} />
        <Path
          d="M17.7 20.5Q20 22.5 22.3 20.5"
          fill="none"
          stroke={AVATAR_PALETTE.ink}
          strokeWidth={1.1}
          strokeLinecap="round"
        />
        <Circle cx={15.3} cy={20} r={1.2} fill={AVATAR_PALETTE.cheek} fillOpacity={0.45} />
        <Circle cx={24.7} cy={20} r={1.2} fill={AVATAR_PALETTE.cheek} fillOpacity={0.45} />
      </G>
    </Svg>
  );
}
