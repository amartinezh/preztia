process.env.JWT_SECRET = 'test-secret-please-change';

import { credentialFingerprint } from './credential-fingerprint';
import { hashPassword } from './password';

describe('credentialFingerprint', () => {
  it('es estable para el mismo hash y no lo revela', () => {
    const hash = 'scrypt:aa:bb';
    expect(credentialFingerprint(hash)).toBe(credentialFingerprint(hash));
    expect(credentialFingerprint(hash)).not.toContain('bb');
  });

  it('cambia con cada cambio de contraseña, incluso a la misma (nueva sal)', async () => {
    const first = credentialFingerprint(await hashPassword('clave-1234'));
    const again = credentialFingerprint(await hashPassword('clave-1234'));
    const other = credentialFingerprint(await hashPassword('otra-12345'));
    expect(new Set([first, again, other]).size).toBe(3);
  });

  it('depende del secreto del servidor', () => {
    const before = credentialFingerprint('scrypt:aa:bb');
    process.env.JWT_SECRET = 'otro-secreto';
    expect(credentialFingerprint('scrypt:aa:bb')).not.toBe(before);
    process.env.JWT_SECRET = 'test-secret-please-change';
  });
});
