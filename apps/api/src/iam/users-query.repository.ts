import { Injectable } from '@nestjs/common';
import { count, desc, eq } from 'drizzle-orm';
import { schema } from '@preztiaos/db';
import type { MyProfile, UserSummary } from '@preztiaos/contracts';
import { withTenantTxFor } from '../tenancy/unit-of-work';

// Read model de usuarios del tenant: listado paginado y perfil propio. RLS garantiza que solo aparecen los
// usuarios del tenant (los SUPER_ADMIN tienen tenant_id NULL y quedan ocultos).
@Injectable()
export class UsersQueryRepository {
  async listUsers(input: {
    tenantId: string;
    page: number;
    pageSize: number;
    role?: UserSummary['role'];
  }): Promise<{ items: UserSummary[]; total: number }> {
    return withTenantTxFor(input.tenantId, async (tx) => {
      const filter = input.role
        ? eq(schema.appUser.role, input.role)
        : undefined;
      const [totalRow] = await tx
        .select({ value: count() })
        .from(schema.appUser)
        .where(filter);
      const rows = await tx
        .select()
        .from(schema.appUser)
        .where(filter)
        .orderBy(desc(schema.appUser.createdAt))
        .limit(input.pageSize)
        .offset((input.page - 1) * input.pageSize);
      const items: UserSummary[] = rows.map((row) => ({
        id: row.id,
        email: row.email,
        displayName: row.displayName,
        role: row.role,
        zonePaths: row.zonePaths,
        active: row.active,
        createdAt: row.createdAt.toISOString(),
      }));
      return { items, total: Number(totalRow?.value ?? 0) };
    });
  }

  /**
   * Perfil de la sesión: nombre visible del usuario y nombre de su empresa. Ambas lecturas van
   * bajo RLS del tenant de la sesión (`tenant_self_isolation` deja ver solo la fila propia), así
   * que un `userId` ajeno nunca resuelve. `null` si el usuario o la empresa no existen.
   */
  async getMyProfile(input: {
    tenantId: string;
    userId: string;
  }): Promise<MyProfile | null> {
    return withTenantTxFor(input.tenantId, async (tx) => {
      const [user] = await tx
        .select({ displayName: schema.appUser.displayName })
        .from(schema.appUser)
        .where(eq(schema.appUser.id, input.userId))
        .limit(1);
      const [company] = await tx
        .select({ name: schema.tenant.name })
        .from(schema.tenant)
        .where(eq(schema.tenant.id, input.tenantId))
        .limit(1);
      if (!user || !company) return null;
      return { displayName: user.displayName, tenantName: company.name };
    });
  }
}
