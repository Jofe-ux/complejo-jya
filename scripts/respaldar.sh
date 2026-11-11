#!/usr/bin/env bash
# Respaldo completo: base de datos + imágenes subidas (QR, comprobantes, fotos, logo).
#
# Uso:    ./scripts/respaldar.sh                  (guarda en ./backups y conserva 14 días)
# Opciones por variables de entorno:
#   DIAS=30                  días que se conservan los respaldos viejos
#   CARPETA=/ruta/respaldos  dónde guardar
#   COMPOSE="docker compose -f docker-compose.yml -f docker-compose.prod.yml"   (en producción)
set -euo pipefail
cd "$(dirname "$0")/.."

COMPOSE="${COMPOSE:-docker compose}"
CARPETA="${CARPETA:-./backups}"
DIAS="${DIAS:-14}"
SELLO="$(date +%Y%m%d_%H%M%S)"
mkdir -p "$CARPETA"

echo "→ Respaldando la base de datos…"
# pg_dump corre dentro del contenedor de la base de datos, con sus propias credenciales.
$COMPOSE exec -T db sh -c 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" --no-owner --clean --if-exists' \
  | gzip > "$CARPETA/db_$SELLO.sql.gz"

echo "→ Respaldando las imágenes subidas…"
$COMPOSE exec -T api sh -c 'cd /app && if [ -d media ] && [ "$(ls -A media 2>/dev/null)" ]; then tar -cz media; else tar -cz --files-from /dev/null; fi' \
  > "$CARPETA/media_$SELLO.tar.gz"

# Un respaldo vacío o corrupto es peor que ninguno: se comprueba antes de dar el trabajo por hecho.
gzip -t "$CARPETA/db_$SELLO.sql.gz"
gzip -t "$CARPETA/media_$SELLO.tar.gz"
if [ "$(gzip -dc "$CARPETA/db_$SELLO.sql.gz" | wc -c)" -lt 1000 ]; then
  echo "✗ El respaldo de la base de datos salió casi vacío. Revisa que el contenedor 'db' esté en marcha." >&2
  exit 1
fi

echo "→ Borrando respaldos de más de $DIAS días…"
find "$CARPETA" -maxdepth 1 -type f \( -name 'db_*.sql.gz' -o -name 'media_*.tar.gz' \) -mtime +"$DIAS" -print -delete || true

echo "✓ Listo:"
ls -lh "$CARPETA/db_$SELLO.sql.gz" "$CARPETA/media_$SELLO.tar.gz"
echo "Recuerda copiar la carpeta de respaldos a OTRO lugar (Google Drive, disco externo): un respaldo en el mismo servidor no protege si el servidor falla."
