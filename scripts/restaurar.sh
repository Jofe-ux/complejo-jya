#!/usr/bin/env bash
# Restaura un respaldo SOBRE LA BASE REAL. Reemplaza los datos actuales.
# Antes de empezar guarda un respaldo de seguridad de lo que hay ahora.
#
# Uso: ./scripts/restaurar.sh backups/db_20261111_030000.sql.gz [backups/media_20261111_030000.tar.gz]
set -euo pipefail
cd "$(dirname "$0")/.."

COMPOSE="${COMPOSE:-docker compose}"
DB="${1:?Indica el respaldo de la base de datos (db_*.sql.gz)}"
MEDIA="${2:-}"
[ -f "$DB" ] || { echo "No existe: $DB" >&2; exit 1; }
gzip -t "$DB"

echo "ATENCIÓN: se reemplazarán TODOS los datos actuales por los del respaldo:"
echo "  $DB"
[ -n "$MEDIA" ] && echo "  $MEDIA"
read -r -p "Escribe RESTAURAR para continuar: " respuesta
[ "$respuesta" = "RESTAURAR" ] || { echo "Cancelado."; exit 1; }

echo "→ Guardando un respaldo de seguridad de lo actual…"
CARPETA="./backups/antes_de_restaurar" ./scripts/respaldar.sh

echo "→ Deteniendo la aplicación…"
$COMPOSE stop api web worker 2>/dev/null || $COMPOSE stop api web

echo "→ Restaurando la base de datos…"
gzip -dc "$DB" | $COMPOSE exec -T db sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -v ON_ERROR_STOP=1' >/dev/null

if [ -n "$MEDIA" ]; then
  [ -f "$MEDIA" ] || { echo "No existe: $MEDIA" >&2; exit 1; }
  echo "→ Restaurando las imágenes…"
  $COMPOSE run --rm --no-deps -T api sh -c 'rm -rf /app/media/* && cd /app && tar -xz' < "$MEDIA"
fi

echo "→ Iniciando la aplicación…"
$COMPOSE start api web worker 2>/dev/null || $COMPOSE start api web
echo "✓ Restauración terminada."
