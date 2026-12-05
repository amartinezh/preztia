process.env.JWT_SECRET = 'test-secret-please-change';

import {
  ForbiddenException,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { signToken, TOKEN_TTL } from '../auth/jwt';
import type { ScryptPasswordHasher } from '../auth/password-hasher';
import { UsersController } from './users.controller';
import type { UsersQueryRepository } from './users-query.repository';
import type { UserDrizzleRepository } from './users.repository';

// El cambio de contraseña del mismo controlador emite tokens contra la BD de plataforma; esta
// prueba de frontera no la toca, así que se sustituye para no exigir conexión.
jest.mock('../auth/session-tokens', () => ({
  issueTokenPair: jest.fn(),
  requireActiveSubject: jest.fn(),
}));

const TENANT = '11111111-1111-1111-1111-111111111111';
const USER = '22222222-2222-2222-2222-222222222222';
const PROFILE = { displayName: 'Ana Souza', tenantName: 'Créditos Minas' };

type AnyRole = 'SUPER_ADMIN' | 'ADMIN' | 'COORDINATOR' | 'COLLECTOR';

function bearer(role: AnyRole): string {
  const token = signToken(
    { sub: USER, tenantId: TENANT, role, zonePaths: [], typ: 'access' },
    TOKEN_TTL.access,
  );
  return `Bearer ${token}`;
}

// La cabecera muestra el nombre de la empresa: cualquier rol del tenant lee SU perfil, y la
// identidad (usuario y empresa) sale del JWT, nunca de un parámetro del cliente.
describe('GET /me/profile — perfil propio para la cabecera', () => {
  const getMyProfile = jest.fn();
  const controller = new UsersController(
    {} as UserDrizzleRepository,
    { getMyProfile } as unknown as UsersQueryRepository,
    {} as ScryptPasswordHasher,
  );

  beforeEach(() => {
    getMyProfile.mockReset();
    getMyProfile.mockResolvedValue(PROFILE);
  });

  it.each(['ADMIN', 'COORDINATOR', 'COLLECTOR'] as const)(
    'el %s lee su propio perfil, identificado por el JWT',
    async (role) => {
      await expect(controller.myProfile(TENANT, bearer(role))).resolves.toEqual(
        PROFILE,
      );
      expect(getMyProfile).toHaveBeenCalledWith({
        tenantId: TENANT,
        userId: USER,
      });
    },
  );

  it('el SUPER_ADMIN (sin empresa) no tiene perfil de tenant', async () => {
    await expect(
      controller.myProfile(TENANT, bearer('SUPER_ADMIN')),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(getMyProfile).not.toHaveBeenCalled();
  });

  it('sin identidad de tenant responde 401', async () => {
    await expect(
      controller.myProfile(undefined, bearer('ADMIN')),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    expect(getMyProfile).not.toHaveBeenCalled();
  });

  it('sin token responde 401', async () => {
    await expect(
      controller.myProfile(TENANT, undefined),
    ).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('si el usuario o la empresa ya no existen responde 404', async () => {
    getMyProfile.mockResolvedValue(null);
    await expect(
      controller.myProfile(TENANT, bearer('ADMIN')),
    ).rejects.toBeInstanceOf(NotFoundException);
  });
});
