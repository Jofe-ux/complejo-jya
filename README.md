# Complejo Deportivo JyA — Sistema de reservas

Sitio público + panel de administración para reservar canchas (fútbol 7 y wally), cobrar adelantos,
gestionar clientes, promociones, reseñas y reportes.

Stack: Django + DRF · PostgreSQL · React (Vite + TypeScript + Tailwind) · Docker.

## Desarrollo

```bash
cp .env.example .env
docker compose up --build
docker compose exec api python manage.py createsuperuser   # primer administrador
```

- Sitio público: http://localhost:5173
- Panel de administración: http://localhost:5173/admin
- API: http://localhost:8000/api/health/
- Respaldo de Django (solo desarrollo): http://localhost:8000/django-admin/

### Asistente de IA (opcional)

El panel incluye un asistente (menú «Asistente IA») que consulta reservas, alumnos y pagos con datos reales y puede
proponer rutinas de entrenamiento. Para activarlo agrega al `.env` (y a las variables del servidor en producción):

```
GEMINI_API_KEY=...   # https://aistudio.google.com/apikey
GROQ_API_KEY=...     # https://console.groq.com/keys
```

Con una sola clave basta; con las dos, si una falla o se queda sin cuota usa la otra. Las acciones que modifican datos
(crear alumno, registrar pago…) siempre piden confirmación en pantalla.

Pruebas (400+):

```bash
docker compose exec api python manage.py test
docker compose exec web npx tsc --noEmit -p .
```

## Producción y operación

- Configuración: `docker-compose.prod.yml`, `.env.prod.example`, `deploy/` (nginx + Caddy con HTTPS automático).
- Respaldos: `scripts/respaldar.sh`, `scripts/verificar_respaldo.sh`, `scripts/restaurar.sh`.
- **Guía completa (arranque, respaldos, seguridad, qué hacer si algo falla, lista de pruebas con el equipo): [`docs/OPERACION.md`](docs/OPERACION.md).**

## Estructura

- `backend/` — API. Apps: `reservas` (precios, disponibilidad, retención), `pagos`, `promociones`, `resenas`, `contenido` (páginas legales, avisos y galería), `escuela` (alumnos, categorías y pagos), `asistente` (IA), `reportes`, `clientes`, `canchas`, `core`.
- `frontend/src/admin` — panel · `frontend/src/public` — sitio público.
- `deploy/`, `scripts/`, `docs/` — operación.
