import { createHmac } from 'node:crypto';
import { jwtSecret } from './jwt';

/**
 * Huella de la credencial vigente de una persona. Viaja en el refresh token y se compara al
 * renovar: cambiar la contraseña por cualquier vía (propia, restablecida por un admin o por
 * plataforma) cambia el hash almacenado y, con él, la huella, así que los refresh tokens emitidos
 * antes dejan de servir sin lista de revocación ni columna nueva.
 *
 * Es un HMAC con el secreto del servidor: el payload del JWT es legible por el cliente y no debe
 * permitir probar contraseñas fuera de línea contra el hash.
 */
const FINGERPRINT_LENGTH = 22; // 132 bits en base64url: de sobra contra colisiones.

export function credentialFingerprint(passwordHash: string): string {
  return createHmac('sha256', jwtSecret())
    .update(`credential:${passwordHash}`)
    .digest('base64url')
    .slice(0, FINGERPRINT_LENGTH);
}
