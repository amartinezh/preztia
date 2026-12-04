import { NotFoundException } from '@nestjs/common';
import { assertZoneWithinScope } from './zone-scope';
import type { Session } from '../auth/require-role';

// Zona que "devuelve la BD" en cada caso (prueba de la regla, sin BD real).
let mockZoneRows: { path: string }[] = [];
const mockQuery = jest.fn();
jest.mock('../tenancy/unit-of-work', () => ({
  withTenantTxFor: (_tenant: string, fn: (tx: unknown) => unknown) => {
    mockQuery();
    return fn({
      select: () => ({ from: () => ({ where: () => ({ limit: () => Promise.resolve(mockZoneRows) }) }) }),
    });
  },
}));

const TENANT = '11111111-1111-1111-1111-111111111111';
const ZONE = '22222222-2222-2222-2222-222222222222';
const session = (role: Session['role'], zonePaths: string[]): Session => ({
  userId: 'u-1',
  tenantId: TENANT,
  role,
  zonePaths,
});

describe('assertZoneWithinScope (otorgar crédito en una zona)', () => {
  beforeEach(() => {
    mockZoneRows = [];
    mockQuery.mockClear();
  });

  it('el ADMIN gobierna todo el tenant (ni siquiera consulta)', async () => {
    await expect(assertZoneWithinScope(TENANT, session('ADMIN', []), ZONE)).resolves.toBeUndefined();
    expect(mockQuery).not.toHaveBeenCalled();
  });

  it('el coordinador opera en una zona descendiente de su subárbol', async () => {
    mockZoneRows = [{ path: 'brasil.minas_gerais' }];
    await expect(
      assertZoneWithinScope(TENANT, session('COORDINATOR', ['brasil']), ZONE),
    ).resolves.toBeUndefined();
  });

  it('una zona ajena responde 404 (no confirma que existe)', async () => {
    mockZoneRows = [{ path: 'brasil.minas_gerais' }];
    await expect(
      assertZoneWithinScope(TENANT, session('COORDINATOR', ['norte']), ZONE),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('un prefijo de texto no es un subárbol ("bra" no cubre "brasil")', async () => {
    mockZoneRows = [{ path: 'brasil' }];
    await expect(
      assertZoneWithinScope(TENANT, session('COORDINATOR', ['bra']), ZONE),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('zona inexistente o coordinador sin zonas → 404', async () => {
    await expect(
      assertZoneWithinScope(TENANT, session('COORDINATOR', ['brasil']), ZONE),
    ).rejects.toBeInstanceOf(NotFoundException);
    mockZoneRows = [{ path: 'brasil' }];
    await expect(
      assertZoneWithinScope(TENANT, session('COORDINATOR', []), ZONE),
    ).rejects.toBeInstanceOf(NotFoundException);
  });
});
