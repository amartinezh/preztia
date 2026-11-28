import { UnauthorizedException } from '@nestjs/common';
import type { TokenPair } from '@preztiaos/contracts';
import { signToken, TOKEN_TTL } from './jwt';
import {
  loadSessionSubject,
  type SessionSubject,
} from './session-subject.reader';

export interface SessionOwner {
  readonly userId: string;
  /** Cadena vacía para el SUPER_ADMIN (no pertenece a ningún tenant). */
  readonly tenantId: string;
}

/**
 * Emite el par de tokens de una sesión. Solo el refresh token lleva la huella de la credencial:
 * el access token se valida sin ir a la BD y vence en minutos.
 */
export function issueTokenPair(
  owner: SessionOwner,
  subject: Pick<SessionSubject, 'role' | 'zonePaths' | 'credential'>,
): TokenPair {
  const base = {
    sub: owner.userId,
    tenantId: owner.tenantId,
    role: subject.role,
    zonePaths: [...subject.zonePaths],
  };
  return {
    accessToken: signToken({ ...base, typ: 'access' }, TOKEN_TTL.access),
    refreshToken: signToken(
      { ...base, typ: 'refresh', cred: subject.credential },
      TOKEN_TTL.refresh,
    ),
  };
}

/** Relee al dueño de una sesión y exige que siga activo (401 si no). */
export async function requireActiveSubject(
  owner: SessionOwner,
): Promise<SessionSubject> {
  const subject = await loadSessionSubject(owner);
  if (!subject || !subject.active) {
    throw new UnauthorizedException('La sesión ya no es válida');
  }
  return subject;
}
