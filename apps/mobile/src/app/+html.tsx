import type { PropsWithChildren } from "react";
import { ScrollViewStyleReset } from "expo-router/html";
import { semanticColors } from "@preztiaos/ui";

/**
 * Documento HTML de la app web (solo se ejecuta al renderizar en el servidor, nunca en nativo).
 *
 * La app se desplaza DENTRO de sus ScrollView; el documento nunca debe moverse. Con el reset por
 * defecto (`body { overflow: hidden }`) el navegador aún puede desplazar el `body` por código: al
 * abrir/cerrar el teclado del móvil, al enfocar un campo o con el rebote del gesto de recarga, y
 * la cabecera quedaba recortada arriba. Fijar `#root` a la ventana lo impide.
 */
const VIEWPORT_LOCK_CSS = `
html, body { overscroll-behavior: none; }
#root { position: fixed; inset: 0; }
`;

export default function Root({ children }: PropsWithChildren) {
  return (
    <html lang="es">
      <head>
        <meta charSet="utf-8" />
        <meta httpEquiv="X-UA-Compatible" content="IE=edge" />
        <meta name="viewport" content="width=device-width, initial-scale=1, shrink-to-fit=no" />
        {/* La barra del navegador móvil toma el color de la cabecera de la app. */}
        <meta name="theme-color" media="(prefers-color-scheme: light)" content={semanticColors.light.surface} />
        <meta name="theme-color" media="(prefers-color-scheme: dark)" content={semanticColors.dark.surface} />
        <ScrollViewStyleReset />
        <style dangerouslySetInnerHTML={{ __html: VIEWPORT_LOCK_CSS }} />
      </head>
      <body>{children}</body>
    </html>
  );
}
