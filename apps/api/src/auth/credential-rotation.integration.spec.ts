import { randomUUID } from 'node:crypto';
import { UnauthorizedException } from '@nestjs/common';
import { AuthController } from './auth.controller';
import { signToken, TOKEN_TTL } from './jwt';
import { hashPassword } from './password';
import { ScryptPasswordHasher } from './password-hasher';
import { UsersController } from '../iam/users.controller';
import { UserDrizzleRepository } from '../iam/users.repository';
import { UsersQueryRepository } from '../iam/users-query.repository';
import { owner, closeOwner, hasDb } from '../../test/db-helpers';

// Cambiar la contraseña termina las sesiones abiertas (contra Postgres real): los refresh tokens
// emitidos con la contraseña anterior dejan de renovar, sin importar por qué vía cambió.
const describeDb = hasDb() ? describe : describe.skip;

const auth = new AuthController();
const users = new UsersController(
  new UserDrizzleRepository(),
  new UsersQueryRepository(),
  new ScryptPasswordHasher(),
);
const PASSWORD = 'clave-de-prueba-123';
const NEW_PASSWORD = 'clave-nueva-456';

interface Fixture {
  tenant: string | null;
  userId: string;
  email: string;
}

describeDb('Cambio de contraseña y sesiones (integración)', () => {
  const fixtures: Fixture[] = [];

  async function seed(role: 'COLLECTOR' | 'SUPER_ADMIN'): Promise<Fixture> {
    const db = owner();
    const tenant = role === 'SUPER_ADMIN' ? null : randomUUID();
    const userId = randomUUID();
    const email = `u-${userId}@t.test`;
    if (tenant) {
      await db`INSERT INTO tenant (id, name, slug) VALUES (${tenant}, 'Empresa', ${`empresa-${tenant.slice(0, 8)}`})`;
    }
    await db`INSERT INTO app_user (id, tenant_id, email, password_hash, role, zone_paths)
      VALUES (${userId}, ${tenant}, ${email}, ${await hashPassword(PASSWORD)}, ${role}, ${[]})`;
    const fixture = { tenant, userId, email };
    fixtures.push(fixture);
    return fixture;
  }

  const login = (f: Fixture, password = PASSWORD) =>
    auth.login({ email: f.email, password });
  const refresh = (refreshToken: string | null) =>
    auth.refresh({ refreshToken });

  afterAll(async () => {
    const db = owner();
    for (const f of fixtures) {
      await db`DELETE FROM app_user WHERE id = ${f.userId}`;
      if (f.tenant) await db`DELETE FROM tenant WHERE id = ${f.tenant}`;
    }
    await closeOwner();
  });

  it('sin cambio de contraseña la sesión se renueva, y la renovada también', async () => {
    const f = await seed('COLLECTOR');
    const renewed = await refresh((await login(f)).refreshToken);
    await expect(refresh(renewed.refreshToken)).resolves.toHaveProperty(
      'accessToken',
    );
  });

  it('cambiar la propia contraseña termina las otras sesiones y esta continúa', async () => {
    const f = await seed('COLLECTOR');
    const other = await login(f);
    const mine = await login(f);
    const pair = await users.changeMyPassword(
      f.tenant!,
      `Bearer ${mine.accessToken}`,
      { currentPassword: PASSWORD, newPassword: NEW_PASSWORD },
    );

    await expect(refresh(other.refreshToken)).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
    await expect(refresh(mine.refreshToken)).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
    await expect(refresh(pair.refreshToken)).resolves.toHaveProperty(
      'accessToken',
    );
    await expect(login(f)).rejects.toBeInstanceOf(UnauthorizedException);
    await expect(login(f, NEW_PASSWORD)).resolves.toHaveProperty('accessToken');
  });

  it('una contraseña restablecida por otra vía también termina la sesión', async () => {
    const f = await seed('COLLECTOR');
    const pair = await login(f);
    await owner()`UPDATE app_user SET password_hash = ${await hashPassword(NEW_PASSWORD)} WHERE id = ${f.userId}`;
    await expect(refresh(pair.refreshToken)).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
  });

  it('rige igual para el SUPER_ADMIN (sin tenant)', async () => {
    const f = await seed('SUPER_ADMIN');
    const pair = await login(f);
    await expect(refresh(pair.refreshToken)).resolves.toHaveProperty(
      'accessToken',
    );
    await owner()`UPDATE app_user SET password_hash = ${await hashPassword(NEW_PASSWORD)} WHERE id = ${f.userId}`;
    await expect(refresh(pair.refreshToken)).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
  });

  it('un refresh token sin huella se rechaza (falla cerrado)', async () => {
    const f = await seed('COLLECTOR');
    const legacy = signToken(
      {
        sub: f.userId,
        tenantId: f.tenant!,
        role: 'COLLECTOR',
        zonePaths: [],
        typ: 'refresh',
      },
      TOKEN_TTL.refresh,
    );
    await expect(refresh(legacy)).rejects.toBeInstanceOf(UnauthorizedException);
  });
});
