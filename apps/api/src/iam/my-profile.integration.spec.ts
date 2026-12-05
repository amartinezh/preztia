import { randomUUID } from 'node:crypto';
import { UsersQueryRepository } from './users-query.repository';
import { owner, closeOwner, hasDb } from '../../test/db-helpers';

// Perfil de la sesión contra Postgres real con RLS: devuelve el nombre visible y el de la empresa
// propia, y nunca resuelve un usuario ni una empresa de otro tenant.
const describeDb = hasDb() ? describe : describe.skip;

const queries = new UsersQueryRepository();

interface Fixture {
  tenant: string;
  userId: string;
}

describeDb('Perfil propio (integración)', () => {
  const tenants: string[] = [];

  async function seed(
    companyName: string,
    displayName: string | null,
  ): Promise<Fixture> {
    const db = owner();
    const tenant = randomUUID();
    const userId = randomUUID();
    tenants.push(tenant);
    await db`INSERT INTO tenant (id, name, slug) VALUES (${tenant}, ${companyName}, ${`perfil-${tenant.slice(0, 8)}`})`;
    await db`INSERT INTO app_user (id, tenant_id, email, password_hash, role, zone_paths, display_name)
      VALUES (${userId}, ${tenant}, ${`perfil-${userId}@t.test`}, 'x', 'COLLECTOR', ${[]}, ${displayName})`;
    return { tenant, userId };
  }

  afterAll(async () => {
    const db = owner();
    for (const tenant of tenants) {
      await db`DELETE FROM app_user WHERE tenant_id = ${tenant}`;
      await db`DELETE FROM tenant WHERE id = ${tenant}`;
    }
    await closeOwner();
  });

  it('devuelve el nombre visible y el nombre de la empresa de la sesión', async () => {
    const me = await seed('Créditos Minas', 'Ana Souza');
    await expect(
      queries.getMyProfile({ tenantId: me.tenant, userId: me.userId }),
    ).resolves.toEqual({
      displayName: 'Ana Souza',
      tenantName: 'Créditos Minas',
    });
  });

  it('una cuenta sin nombre configurado devuelve displayName null', async () => {
    const me = await seed('Empresa Sin Nombres', null);
    await expect(
      queries.getMyProfile({ tenantId: me.tenant, userId: me.userId }),
    ).resolves.toEqual({
      displayName: null,
      tenantName: 'Empresa Sin Nombres',
    });
  });

  it('RLS: un usuario de otra empresa no resuelve bajo el tenant de la sesión', async () => {
    const me = await seed('Empresa A', 'Ana');
    const other = await seed('Empresa B', 'Bruno');
    await expect(
      queries.getMyProfile({ tenantId: me.tenant, userId: other.userId }),
    ).resolves.toBeNull();
  });
});
