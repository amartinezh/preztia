#!/usr/bin/env bash
# ─────────────────────────────────────────────────────────────────────────────
# RESTABLECER LA CONTRASEÑA DE UN USUARIO — se ejecuta EN TU MÁQUINA LOCAL.
#
# Para cuando nadie puede hacerlo desde la app (por ejemplo, la propia cuenta SUPER_ADMIN, que no
# tiene a nadie por encima). Lo normal sigue siendo la app: Empresas → Administradores, o Usuarios.
#
# Uso:
#   ./deploy/scripts/reset-password.sh super@preztia.co
#   DEPLOY_HOST=deploy@1.2.3.4 ./deploy/scripts/reset-password.sh admin@preztia.co
#   DEPLOY_HOST=local ./deploy/scripts/reset-password.sh super@…   # base del entorno actual
#
# La contraseña se pide oculta y viaja por stdin: no queda en el historial, ni en argumentos de
# procesos, ni en logs. Se guarda con el MISMO hash que usa el login y, si el usuario pertenece a
# una empresa, queda constancia (sin la contraseña) en audit_log. No cambia rol, zonas ni estado.
# ─────────────────────────────────────────────────────────────────────────────
set -euo pipefail

REPO_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
DEPLOY_HOST="${DEPLOY_HOST:-deploy@62.84.181.41}"
MIN_LENGTH=8 # el mismo mínimo del contrato (loginInput)

fail() { printf '\033[31m✖ %s\033[0m\n' "$*" >&2; exit 1; }

EMAIL="${1:-}"
[ -n "$EMAIL" ] || fail "uso: $0 correo@empresa"

read -r -s -p "Nueva contraseña para $EMAIL: " PASSWORD; echo
read -r -s -p "Repítela: " REPEAT; echo
[ "$PASSWORD" = "$REPEAT" ] || fail "las contraseñas no coinciden"
[ "${#PASSWORD}" -ge "$MIN_LENGTH" ] || fail "mínimo $MIN_LENGTH caracteres"

run_in_api() {
  if [ "$DEPLOY_HOST" = "local" ]; then
    (cd "$REPO_DIR/apps/api" && node -)
  else
    ssh "$DEPLOY_HOST" 'cd ~/preztia && docker compose -f docker-compose.prod.yml exec -T -w /app/apps/api api node -'
  fi
}

INPUT_JSON="$(printf '%s\n%s' "$EMAIL" "$PASSWORD" | node -e '
  const [email, password] = require("node:fs").readFileSync(0, "utf8").split("\n");
  process.stdout.write(JSON.stringify({ email: email.trim(), password }));
')"

{
  printf 'const INPUT = %s;\n' "$INPUT_JSON"
  cat <<'JS'
const postgres = require('postgres');
const { hashPassword, verifyPassword } = require('./dist/auth/password.js');

async function main() {
  const sql = postgres(process.env.PLATFORM_DATABASE_URL, { max: 1, onnotice: () => {} });
  try {
    const hash = await hashPassword(INPUT.password);
    await sql.begin(async (tx) => {
      const rows = await tx`
        UPDATE app_user SET password_hash = ${hash}, updated_at = now()
        WHERE lower(email) = lower(${INPUT.email})
        RETURNING id, tenant_id, role, active, password_hash`;
      if (rows.length !== 1) throw new Error(`se esperaba 1 usuario y hay ${rows.length}: no se cambió nada`);
      const [user] = rows;
      if (!(await verifyPassword(INPUT.password, user.password_hash))) {
        throw new Error('el hash guardado no verifica: no se cambió nada');
      }
      if (user.tenant_id) {
        await tx`INSERT INTO audit_log (tenant_id, action, entity, entity_id, payload)
          VALUES (${user.tenant_id}, 'CLI reset-password', 'users', ${user.id}, ${tx.json({ source: 'deploy/scripts/reset-password.sh' })})`;
      }
      console.log(`✔ contraseña restablecida: ${INPUT.email} (${user.role}, ${user.active ? 'activo' : 'INACTIVO: no podrá entrar'})`);
    });
  } finally {
    await sql.end();
  }
}

main().catch((err) => {
  console.error(`✖ ${err.message}`);
  process.exitCode = 1;
});
JS
} | run_in_api
