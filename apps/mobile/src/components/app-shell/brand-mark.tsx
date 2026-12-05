import { View } from "react-native";
import { Text } from "@preztiaos/ui";

import { BrandLogo } from "./brand-logo";

const LOGO_SIZE = 32;

/** Marca de Preztia en la cabecera del shell: isotipo + nombre. */
export function BrandMark() {
  return (
    <View className="mr-3 flex-row items-center gap-2.5" accessibilityRole="header" accessibilityLabel="Preztia">
      <BrandLogo size={LOGO_SIZE} />
      <Text variant="heading" className="text-xl font-bold tracking-tight">
        Preztia
      </Text>
    </View>
  );
}
