import { NotFoundException } from '@nestjs/common';
import { eq, or, sql, type SQL } from 'drizzle-orm';
import { schema } from '@preztiaos/db';
import { isWithinScope } from '@preztiaos/domain';
import type { Session } from '../auth/require-role';
import { withTenantTxFor } from '../tenancy/unit-of-work';

/**
 * Predicado SQL que acota un path de zona al alcance del actor (subárbol ltree). El ADMIN
 * gobierna todo su tenant (sin filtro → `undefined`); coordinador/cobrador solo ven su(s)
 * subárbol(es); sin zonas asignadas no ven ninguna. Materializa el `ZoneScopeGuard` (§10).
 */
export function zoneScopePredicate(
  session: Session,
  pathColumn: SQL | typeof schema.zone.path = schema.zone.path,
): SQL | undefined {
  if (session.role === 'ADMIN') return undefined;
  if (session.zonePaths.length === 0) return sql`false`;
  const clauses = session.zonePaths.map(
    (scope) => sql`${pathColumn} <@ ${scope}::ltree`,
  );
  return or(...clauses);
}

/**
 * Defensa en profundidad para ESCRITURAS sobre una zona (ej. otorgar un crédito): la zona debe
 * caer en el subárbol del actor; el ADMIN gobierna todo su tenant. Zona inexistente o ajena →
 * 404, sin confirmar que existe (mismo criterio que los créditos fuera de cartera).
 */
export async function assertZoneWithinScope(
  tenantId: string,
  session: Session,
  zoneId: string,
): Promise<void> {
  if (session.role === 'ADMIN') return;
  const [zone] = await withTenantTxFor(tenantId, (tx) =>
    tx
      .select({ path: schema.zone.path })
      .from(schema.zone)
      .where(eq(schema.zone.id, zoneId))
      .limit(1),
  );
  if (!zone || !isWithinScope(zone.path, session.zonePaths)) {
    throw new NotFoundException('Zona no encontrada');
  }
}
