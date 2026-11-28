import { ApiError } from "../errors";
import { decodeSessionClaims } from "./jwt";
import { needsRefresh } from "./refresh-policy";

// No hubo fallo HTTP: el servidor aceptó las credenciales y el problema está en este dispositivo.
const NO_HTTP_STATUS = 0;

/**
 * Valida el access token que el servidor ACABA de emitir. Si ya está vencido o por vencer, el
 * token está bien y el reloj del dispositivo va adelantado: se explica en vez de devolver a la
 * persona a la pantalla de acceso sin ningún aviso (o de renovar la sesión sin parar).
 */
export function assertUsableFreshToken(accessToken: string, nowMs = Date.now()): void {
  const claims = decodeSessionClaims(accessToken);
  if (!claims) throw new ApiError({ status: NO_HTTP_STATUS, messageKey: "errors.unknown" });
  if (needsRefresh(claims, nowMs)) {
    throw new ApiError({ status: NO_HTTP_STATUS, messageKey: "errors.auth.deviceClock" });
  }
}
