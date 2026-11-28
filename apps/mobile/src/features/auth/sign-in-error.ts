import { isApiError } from "../../core/errors";
import type { MessageKey } from "../../core/i18n";

const UNAUTHORIZED_STATUS = 401;

/**
 * Mensaje para un inicio de sesión fallido. Un 401 del login NO es una sesión vencida (ahí no
 * había sesión): el servidor rechazó las credenciales. El texto no distingue si falló el correo,
 * la contraseña o la cuenta está inactiva, igual que el servidor, para no revelar qué cuentas
 * existen. Todo lo demás (empresa suspendida, sin red, 5xx) conserva su mensaje propio.
 */
export function signInErrorKey(err: unknown): MessageKey {
  if (!isApiError(err)) return "errors.unknown";
  return err.status === UNAUTHORIZED_STATUS ? "auth.invalidCredentials" : err.messageKey;
}
