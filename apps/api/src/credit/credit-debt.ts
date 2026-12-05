import { ne, sql, type SQL } from 'drizzle-orm';
import { schema } from '@preztiaos/db';

// Estado que la regla de dominio `carriesDebt` (A3) excluye de la deuda: un crédito anulado no se
// cobra, no vence ni cuenta en la cartera, aunque conserve su cronograma (no se borra historial).
const CANCELLED = 'CANCELLED' as const;

/**
 * Predicado SQL de `carriesDebt` sobre `schema.credit`: toda lectura de cartera que sume cuotas
 * SIN filtrar por ACTIVE debe acotarse con él (las que filtran ACTIVE ya lo cumplen).
 */
export const creditCarriesDebt: SQL = ne(schema.credit.status, CANCELLED);

/**
 * El mismo predicado para SQL crudo con alias de tabla (p. ej. `c` en `JOIN credit c`). Va como
 * literal (no parámetro) para que Postgres lo compare contra el enum `credit_status` sin casts; el
 * alias es siempre una constante del código, nunca entrada del usuario.
 */
export function carriesDebtSql(creditAlias: string): SQL {
  return sql.raw(`${creditAlias}.status <> '${CANCELLED}'`);
}
