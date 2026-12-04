process.env.JWT_SECRET = 'test-secret-please-change';

import { ForbiddenException } from '@nestjs/common';
import { signToken, TOKEN_TTL } from '../auth/jwt';
import { ZonesController } from './zones.controller';
import type { ZonesQueryRepository } from './zones-query.repository';
import type { ZoneDrizzleRepository } from './zones.repository';
import type { UserDrizzleRepository } from './users.repository';

const TENANT = '11111111-1111-1111-1111-111111111111';

function bearer(role: 'ADMIN' | 'COORDINATOR' | 'COLLECTOR'): string {
  const token = signToken(
    { sub: 'u-1', tenantId: TENANT, role, zonePaths: role === 'ADMIN' ? [] : ['brasil'], typ: 'access' },
    TOKEN_TTL.access,
  );
  return `Bearer ${token}`;
}

describe('GET /zones — quién lee el árbol de zonas', () => {
  const listZones = jest.fn().mockResolvedValue([]);
  const controller = new ZonesController(
    {} as ZoneDrizzleRepository,
    { listZones } as unknown as ZonesQueryRepository,
    {} as UserDrizzleRepository,
  );

  beforeEach(() => listZones.mockClear());

  it('el ADMIN ve todo el árbol (sin filtro de alcance)', async () => {
    await controller.list(TENANT, bearer('ADMIN'));
    expect(listZones).toHaveBeenCalledWith({ tenantId: TENANT, scope: undefined });
  });

  it('el COORDINATOR lo lee acotado a su subárbol (para otorgar en SUS zonas)', async () => {
    await controller.list(TENANT, bearer('COORDINATOR'));
    expect(listZones).toHaveBeenCalledWith({ tenantId: TENANT, scope: expect.anything() });
  });

  it('el COLLECTOR no lee el árbol de zonas', async () => {
    await expect(controller.list(TENANT, bearer('COLLECTOR'))).rejects.toBeInstanceOf(ForbiddenException);
    expect(listZones).not.toHaveBeenCalled();
  });
});
