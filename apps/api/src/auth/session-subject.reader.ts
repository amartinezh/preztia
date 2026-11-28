import { eq } from 'drizzle-orm';
import { schema } from '@preztiaos/db';
import { withTenantTxFor } from '../tenancy/unit-of-work';
import { withPlatformTx } from '../platform/platform-uow';
import { credentialFingerprint } from './credential-fingerprint';

/** Usuario dueño de una sesión, leído de nuevo al renovarla. */
export interface SessionSubject {
  readonly role: string;
  readonly zonePaths: string[];
  readonly active: boolean;
  /** Huella de la contraseña vigente (el hash no sale de este lector). */
  readonly credential: string;
}

/**
 * Relee al usuario de una sesión para RENOVARLA: así un usuario desactivado no sigue renovando y
 * los cambios de rol o de zonas entran en la sesión siguiente. Un usuario del tenant se lee bajo
 * RLS de su tenant; el SUPER_ADMIN (sin tenant), por la conexión del plano de control.
 */
export async function loadSessionSubject(input: {
  userId: string;
  tenantId: string;
}): Promise<SessionSubject | null> {
  const read = async (
    tx: Parameters<Parameters<typeof withPlatformTx>[0]>[0],
  ) => {
    const [row] = await tx
      .select({
        role: schema.appUser.role,
        zonePaths: schema.appUser.zonePaths,
        active: schema.appUser.active,
        passwordHash: schema.appUser.passwordHash,
      })
      .from(schema.appUser)
      .where(eq(schema.appUser.id, input.userId))
      .limit(1);
    if (!row) return null;
    const { passwordHash, ...subject } = row;
    return { ...subject, credential: credentialFingerprint(passwordHash) };
  };
  return input.tenantId
    ? withTenantTxFor(input.tenantId, read)
    : withPlatformTx(read);
}
