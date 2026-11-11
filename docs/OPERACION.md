# Guía de operación — Complejo Deportivo JyA

Esta guía es para quien administre el servidor (hoy tú; mañana, quien tú elijas).
Lo del día a día del complejo (reservas, pagos, promociones) se hace desde el panel web: `/admin`.

---

## 1. Piezas del sistema

| Pieza | Para qué sirve |
|---|---|
| **db** (PostgreSQL) | Guarda todo: reservas, clientes, pagos, configuración. |
| **api** (Django) | La lógica: precios, disponibilidad, pagos, reportes. |
| **worker** | Cada minuto libera las reservas que no pagaron a tiempo. |
| **web** (nginx) | Entrega el sitio y las imágenes. |
| **caddy** | Pone el candado HTTPS y renueva el certificado solo. |

## 2. Primer arranque en el servidor (producción)

Requisitos: un servidor Linux con Docker y Docker Compose, y un dominio apuntando a su IP (registro **A**).

```bash
git clone <repositorio> complejo && cd complejo
cp .env.prod.example .env.prod
nano .env.prod          # completa dominio y las dos claves (ver abajo)
docker compose -f docker-compose.prod.yml --env-file .env.prod up -d --build
docker compose -f docker-compose.prod.yml --env-file .env.prod exec api python manage.py createsuperuser
```

Claves seguras (una distinta para cada una):

```bash
python3 -c "import secrets; print(secrets.token_urlsafe(64))"
```

- Si `DJANGO_SECRET_KEY` es débil o falta `DJANGO_ALLOWED_HOSTS`, **el sistema se niega a arrancar** (a propósito).
- El usuario creado con `createsuperuser` es el administrador del panel. Usa una contraseña larga (mínimo 10 caracteres).
- Para que un segundo usuario (el contador) entre al panel: crea el usuario con el mismo comando o desde `/django-admin/` (ver §6) y marca «Es staff».

## 3. Actualizar a una versión nueva

```bash
git pull
./scripts/respaldar.sh                       # siempre respalda antes de actualizar
docker compose -f docker-compose.prod.yml --env-file .env.prod up -d --build
```

Las migraciones de la base de datos se aplican solas al iniciar `api`.

## 4. Respaldos (¡lo más importante!)

### Respaldar

```bash
COMPOSE="docker compose -f docker-compose.prod.yml --env-file .env.prod" ./scripts/respaldar.sh
```

Crea en `./backups/` dos archivos: `db_FECHA.sql.gz` (base de datos) y `media_FECHA.tar.gz` (QR, comprobantes, fotos, logo).
Conserva 14 días (`DIAS=30` para más) y comprueba que los archivos no estén corruptos.

### Programarlo todos los días (cron)

```bash
crontab -e
# Todos los días a las 3:00 a. m.:
0 3 * * * cd /ruta/al/proyecto && COMPOSE="docker compose -f docker-compose.prod.yml --env-file .env.prod" ./scripts/respaldar.sh >> backups/respaldo.log 2>&1
```

### Sacar una copia fuera del servidor

Un respaldo guardado en el mismo servidor **no te protege si el servidor falla**. Copia `./backups/` a otro lugar:
Google Drive con [rclone](https://rclone.org/), un disco externo o el almacenamiento de tu proveedor.

### Comprobar que un respaldo sirve (hazlo una vez al mes)

```bash
./scripts/verificar_respaldo.sh backups/db_20261111_030000.sql.gz
```

Lo restaura en una base **temporal**, cuenta registros y la borra. No toca los datos reales.

### Restaurar (si algo salió mal)

```bash
./scripts/restaurar.sh backups/db_FECHA.sql.gz backups/media_FECHA.tar.gz
```

Pide confirmación, guarda primero un respaldo de lo actual y luego reemplaza los datos.

## 5. Qué hacer si…

| Situación | Qué hacer |
|---|---|
| El sitio no abre | `docker compose -f docker-compose.prod.yml --env-file .env.prod ps` → ¿alguno dice `Exit` o `unhealthy`? Mira su log: `… logs --tail 100 api`. |
| «Reserva ya no disponible» a todo el mundo | Revisa que `worker` esté `Up`. Aun así los horarios vencidos se liberan solos al consultar. |
| Un cliente dice que pagó y no ve su reserva | En el panel → **Por verificar**. Si pulsó «Ya pagó» aparece ahí; si no, búscalo en **Reservas** por celular. |
| Olvidé mi contraseña | `… exec api python manage.py changepassword TU_USUARIO` |
| Bloqueo por intentos de login | Espera 1 hora, o reinicia la API (`… restart api`) para limpiar los contadores. |
| Se llenó el disco | Borra respaldos viejos de `./backups/` y mira `docker system df`. |

## 6. Seguridad: lo que ya está y lo que depende de ti

**Ya incluido**
- HTTPS obligatorio con renovación automática; cookies seguras; HSTS.
- Intentos de login limitados (10 por hora por usuario e IP, 60 por IP).
- Máximo 2 reservas esperando pago por celular; 20 reservas por hora por IP; intentos de cupón limitados.
- Imágenes: máximo 8 MB, solo archivos que realmente son imágenes y nombres aleatorios (nadie puede adivinar la dirección de un comprobante).
- Las páginas del sitio nunca ejecutan HTML ni código escrito por los usuarios.
- El panel de Django (`/django-admin/`) viene **apagado** en producción (`ENABLE_DJANGO_ADMIN=0`).
- Cabeceras de seguridad (CSP, anti-clickjacking, etc.) y la base de datos no es accesible desde internet.

**Depende de ti**
- Contraseñas largas y distintas; no compartir el usuario entre varias personas (crea uno por persona).
- Mantener el servidor actualizado (`apt update && apt upgrade`) y el firewall solo con los puertos 22, 80 y 443.
- Los respaldos fuera del servidor (§4).
- Cuando todo funcione bien, sube `DJANGO_HSTS_SECONDS` a `31536000` (1 año).

> Nota técnica: la sesión del panel se guarda en el navegador y dura 7 días de inactividad. Si alguien usa un computador compartido, debe pulsar **Cerrar sesión**.

## 7. Prueba con el equipo (antes de abrir al público)

Haz esto con tu padre y con el contador, en el servidor real, con dinero de prueba pequeño:

**Tu padre (administrador)**
1. Entrar al panel y cambiar su contraseña.
2. Revisar **Canchas y tarifas**: precios y horarios reales de cada cancha.
3. Revisar **Configuración**: WhatsApp, dirección, adelanto, tiempos y políticas.
4. Subir el **QR** y los datos de la cuenta (Configuración → Métodos de pago).
5. Crear una **reserva por WhatsApp** (Nueva reserva) y verla en el calendario.
6. Crear una **promoción** de prueba y comprobar que baja el precio.

**Una persona de confianza (cliente)**, desde su celular, en el sitio real:
1. Reservar una hora, pagar el adelanto por QR y pulsar «Ya pagué».
2. Enviar el comprobante por WhatsApp.

**El contador / tu padre**
1. Ver la reserva en **Por verificar**, comprobar el pago en el banco y **Aprobar**.
2. Ver el cobro en **Caja** y en **Reportes** (descargar el Excel y revisarlo).
3. Probar **Reprogramar** y **Cancelar con devolución**; registrar la devolución.
4. Dejar una **reseña** (después de que pase la hora de la reserva) y aprobarla.

Si algo confunde o falta, anótalo: es la mejor información para mejorar el sistema.

## 8. Dónde está cada cosa (para quien programe)

- `backend/` — API en Django. Apps: `reservas` (motor de precios y disponibilidad), `pagos`, `promociones`, `resenas`, `contenido`, `reportes`, `core`.
- `frontend/src/admin` — panel. `frontend/src/public` — sitio público.
- `deploy/` — configuración de nginx y Caddy. `scripts/` — respaldos.
- Pruebas: `docker compose exec api python manage.py test` (275 pruebas).
