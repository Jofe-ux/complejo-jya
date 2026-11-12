# Publicar con Vercel + Render + Neon + Cloudinary

Cuatro servicios, cada uno con su trabajo:

| Servicio | Qué guarda o hace | Qué le pasa si se reinicia |
|---|---|---|
| **Vercel** | El sitio que ve la gente (la parte visual) | Nada: son archivos fijos |
| **Render** | El servidor (la lógica: reservas, precios, pagos) | Se "duerme" y se borra su disco, **por eso no guarda nada importante** |
| **Neon** | La **base de datos**: reservas, clientes, pagos, configuración, usuarios | Nada se pierde; se "duerme" y despierta sola |
| **Cloudinary** | Las **imágenes**: logo, fotos, QR, comprobantes, banners | Nada se pierde |

Orden recomendado: **Neon → Cloudinary → Render → Vercel → ajustes finales**. Tiempo: 1 hora aprox.

---

## 1. Neon (base de datos)

1. Entra a **neon.com** → crea cuenta → **Create project**.
2. Nombre: `complejo-jya`. Región: **AWS US East (N. Virginia)** (la misma zona que usaremos en Render).
3. En el panel del proyecto pulsa **Connect**. Apaga la opción **Connection pooling** y copia la cadena que empieza con
   `postgresql://…`. Ese es tu **`DATABASE_URL`** (contiene tu contraseña: no la compartas ni la subas a GitHub).

## 2. Cloudinary (imágenes)

1. Entra a **cloudinary.com** → crea cuenta gratuita.
2. En **Settings → API Keys** (o el panel principal → *API Environment variable*) copia el valor que empieza con
   `cloudinary://…`. Ese es tu **`CLOUDINARY_URL`**.

## 3. Render (servidor)

1. Entra a **render.com** → crea cuenta con GitHub → **New → Web Service** → elige tu repositorio.
2. Configura:
   - **Name:** `complejo-jya-api` (su dirección será `https://complejo-jya-api.onrender.com`; si el nombre está tomado, Render le agrega letras: **anota la dirección real**).
   - **Region:** **Virginia (US East)**.
   - **Root Directory:** `backend`
   - **Runtime / Language:** **Docker** (usa el `Dockerfile` de la carpeta).
   - **Instance Type:** **Free**.
3. Abre **Advanced** y completa:
   - **Health Check Path:** `/api/ping/`
   - **Environment Variables** (una por una):

| Variable | Valor |
|---|---|
| `DJANGO_SECRET_KEY` | una clave larga y aleatoria (ver abajo) |
| `DJANGO_ALLOWED_HOSTS` | `complejo-jya-api.onrender.com,complejo-jya.vercel.app` (tu dirección de Render **y** la de Vercel, separadas por coma, sin `https://`; con dominio propio, agrégalo también). Sin la de Vercel, el ícono del sitio y la imagen al compartir dan error 400 |
| `DJANGO_BEHIND_PROXY` | `1` |
| `NUM_PROXIES` | `1` |
| `DATABASE_URL` | la cadena de **Neon** (paso 1) |
| `CLOUDINARY_URL` | solo el valor: `cloudinary://API_KEY:API_SECRET@NOMBRE_DE_NUBE`. **Sin** `CLOUDINARY_URL=` delante, sin `< >`, sin comillas ni espacios |
| `SITE_URL` | `https://TU-PROYECTO.vercel.app` (provisional, se ajusta en el paso 6) |
| `CORS_ALLOWED_ORIGINS` | `https://TU-PROYECTO.vercel.app` (igual) |
| `CSRF_TRUSTED_ORIGINS` | `https://TU-PROYECTO.vercel.app` (igual) |
| `ADMIN_USERNAME` | el usuario del administrador (ej.: `root`) |
| `ADMIN_PASSWORD` | su contraseña inicial |
| `ADMIN_EMAIL` | tu correo (opcional) |

   Para generar `DJANGO_SECRET_KEY` (en tu computadora, con Python, o con cualquier generador de contraseñas de 64+ caracteres):
   ```bash
   python -c "import secrets; print(secrets.token_urlsafe(64))"
   ```
4. **Create Web Service.** La primera vez tarda unos minutos. Cuando diga **Live**, abre
   `https://TU-API.onrender.com/api/ping/` → debe mostrar `{"status":"ok"}`.

> Al arrancar, el servidor **crea las tablas** y **crea el administrador** (con `ADMIN_USERNAME`/`ADMIN_PASSWORD`) si no existe.
> No hace falta terminal. Si el administrador ya existe, **no se toca su contraseña** (lo que cambies desde «Mi perfil» se conserva).

## 4. Vercel (el sitio)

1. En tu computadora, abre `frontend/vercel.json` y **reemplaza `TU-API.onrender.com`** (aparece 8 veces) por tu dirección real de Render
   (sin `https://`). Guarda, haz *Commit* y *Push* con GitHub Desktop.
   *(Esas líneas hacen que el ícono, la imagen al compartir y el mapa del sitio se sirvan desde tu servidor.)*
2. Entra a **vercel.com** → crea cuenta con GitHub → **Add New → Project** → importa tu repositorio.
3. Configura:
   - **Root Directory:** `frontend`
   - **Framework Preset:** Vite (lo detecta solo).
   - **Environment Variables:**

| Variable | Valor |
|---|---|
| `VITE_API_URL` | `https://TU-API.onrender.com` |
| `VITE_SITE_URL` | `https://TU-PROYECTO.vercel.app` (la dirección que Vercel te da; si aún no la sabes, déjalo y corrige en el paso 6) |

4. **Deploy.** Al terminar te muestra tu dirección (`https://algo.vercel.app`).

## 5. Primera entrada

1. Abre `https://TU-PROYECTO.vercel.app/admin`.
2. **Si es la primera vez en un día, espera:** Render y Neon se despiertan y la primera carga puede tardar hasta 1 minuto.
3. Entra con el `ADMIN_USERNAME` y `ADMIN_PASSWORD` que pusiste.
4. **Cambia la contraseña de inmediato:** pulsa tu nombre abajo en el menú → *Mi perfil* → *Contraseña*
   (el sistema exige mínimo 10 caracteres y no una muy común). Después puedes **borrar `ADMIN_PASSWORD` de Render**
   (ya no se usa mientras el usuario exista).
5. Configura lo demás desde **Configuración**: nombre, logo, dirección, enlace del mapa, canchas, tarifas, métodos de pago…

## 6. Ajustes finales (con las direcciones ya conocidas)

- En **Render → Environment**: pon la dirección real de Vercel en `SITE_URL`, `CORS_ALLOWED_ORIGINS` y `CSRF_TRUSTED_ORIGINS`.
  Render se vuelve a desplegar solo.
- En **Vercel → Settings → Environment Variables**: pon la dirección real en `VITE_SITE_URL` → **Deployments → ⋯ → Redeploy**.
- Prueba: el sitio carga, el panel abre, subes un logo (debe verse) y reservas una hora de prueba.

## 7. Que no se duerma (UptimeRobot, gratis)

Render gratis duerme el servidor tras 15 minutos sin visitas y despertarlo tarda cerca de un minuto. Para evitarlo:

1. Crea cuenta en **uptimerobot.com** → **Add New Monitor** → tipo **HTTP(s)**.
2. URL: `https://TU-API.onrender.com/api/ping/` · Intervalo: **5 minutos**.

`/api/ping/` **no toca la base de datos**, así que mantiene despierto a Render sin gastar las horas gratuitas de Neon.
(Render gratis da ~750 horas al mes: alcanza para tener **un** servicio encendido todo el mes.)
Además te avisa por correo si el sitio se cae.

## 8. Actualizar el sistema después

Con GitHub Desktop: *Commit* + *Push*. **Render y Vercel se actualizan solos** al detectar el cambio.
Las migraciones de la base de datos se aplican solas al arrancar Render.

## 9. Si olvidas la contraseña del administrador

1. En **Render → Environment**: pon `ADMIN_USERNAME` (el usuario), `ADMIN_PASSWORD` (una nueva) y `ADMIN_REINICIAR` = `1`.
2. Render se vuelve a desplegar y reinicia esa contraseña.
3. Entra, cámbiala desde *Mi perfil* y **borra `ADMIN_REINICIAR`** (si no, la reinicia en cada arranque).

---

## ¿Qué se guarda y qué no?

**Se guarda de forma permanente (sobrevive a reinicios y actualizaciones):**
- En **Neon**: reservas, clientes, pagos, canchas, tarifas, horarios, promociones, reseñas, páginas, galería (los datos), reservas recurrentes,
  la configuración del complejo, los usuarios y sus contraseñas.
- En **Cloudinary**: logo, fotos de canchas y de la galería, QR de pago, banners de promociones, fotos de perfil y comprobantes subidos.

**No se guarda (se pierde en Render):**
- Cualquier archivo escrito en el disco del servidor. El sistema ya no escribe nada importante ahí; por eso las imágenes van a Cloudinary.
- Contadores internos de límites de intentos (se reinician al despertar; no afecta tus datos).

**No se traspasa solo:** lo que tienes hoy en tu computadora (canchas, fotos, usuario `eyner`…). La base de datos de Neon **nace vacía**:
configúralo de nuevo desde el panel. (Si algún día quieres llevar los datos, se puede con una copia de la base de datos; pregúntame.)

## Respaldos

Neon y Cloudinary guardan tus datos, pero haz tu propia copia de la base de vez en cuando (por ejemplo, una vez por semana),
desde tu computadora con Docker:

```bash
docker run --rm postgres:16-alpine pg_dump "TU_DATABASE_URL" > respaldo_neon.sql
```

Guarda ese archivo fuera de Render y Neon (tu computadora, Google Drive…). Las imágenes quedan en Cloudinary.

## Límites del plan gratuito (confirma sus páginas de precios, cambian)

- **Render gratis:** duerme sin visitas (UptimeRobot lo evita), disco temporal, ~750 h/mes.
- **Neon gratis:** la base se suspende tras unos minutos sin uso (la primera consulta tarda un poco más) y tiene un tope de horas de cómputo y de almacenamiento.
- **Cloudinary gratis:** una bolsa mensual de créditos compartida entre almacenamiento, ancho de banda y transformaciones.
- **Vercel gratis ("Hobby"):** según sus términos es **solo para uso personal y no comercial**. Un negocio debería usar el plan Pro de pago
  (o una alternativa gratuita con uso comercial permitido, como Cloudflare Pages: el sitio es el mismo; solo cambia dónde se publica).

## Dominio propio (después)

- **Sitio:** Vercel → *Settings → Domains* → agrega `tudominio.com`; en Cloudflare crea el registro que Vercel indique.
- **API (opcional):** Render → *Settings → Custom Domains* → `api.tudominio.com`.
- Luego actualiza `DJANGO_ALLOWED_HOSTS`, `SITE_URL`, `CORS_ALLOWED_ORIGINS` y `CSRF_TRUSTED_ORIGINS` en Render, y `VITE_API_URL` / `VITE_SITE_URL` en Vercel.
