#!/usr/bin/env bash
# Comprueba que un respaldo de la base de datos SE PUEDE RESTAURAR, sin tocar la base real:
# lo restaura en una base temporal, cuenta registros y la borra.
#
# Uso: ./scripts/verificar_respaldo.sh backups/db_20261111_030000.sql.gz
set -euo pipefail
cd "$(dirname "$0")/.."

COMPOSE="${COMPOSE:-docker compose}"
ARCHIVO="${1:?Indica el archivo de respaldo (db_*.sql.gz)}"
[ -f "$ARCHIVO" ] || { echo "No existe: $ARCHIVO" >&2; exit 1; }
gzip -t "$ARCHIVO"

TEMP="jya_verificacion"
psql_db() { $COMPOSE exec -T db sh -c "psql -U \"\$POSTGRES_USER\" -d $1 -v ON_ERROR_STOP=1 -tA"; }

echo "→ Creando una base temporal ($TEMP)…"
echo "DROP DATABASE IF EXISTS $TEMP;" | psql_db postgres >/dev/null
echo "CREATE DATABASE $TEMP;" | psql_db postgres >/dev/null
trap 'echo "DROP DATABASE IF EXISTS '"$TEMP"';" | psql_db postgres >/dev/null' EXIT

echo "→ Restaurando el respaldo en la base temporal…"
gzip -dc "$ARCHIVO" | psql_db "$TEMP" >/dev/null

echo "→ Contando registros:"
for tabla in reservas_reserva clientes_cliente pagos_pago canchas_cancha promociones_promocion resenas_resena; do
  n=$(echo "SELECT count(*) FROM $tabla;" | psql_db "$TEMP")
  printf '   %-24s %s\n' "$tabla" "$n"
done
echo "✓ El respaldo es válido y se puede restaurar."
