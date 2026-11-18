import os
from datetime import timedelta
from pathlib import Path

from django.core.exceptions import ImproperlyConfigured

from .entorno import base_de_datos, hosts, limpiar_cloudinary_url, origenes

BASE_DIR = Path(__file__).resolve().parent.parent


def _lista(nombre: str) -> list[str]:
    return [x.strip() for x in os.environ.get(nombre, "").split(",") if x.strip()]


def _bool(nombre: str, defecto: bool) -> bool:
    valor = os.environ.get(nombre)
    return defecto if valor is None else valor.strip().lower() in ("1", "true", "si", "sí", "yes")


# ── Entorno ────────────────────────────────────────────────────────────────
DEBUG = _bool("DJANGO_DEBUG", False)
SECRET_KEY = os.environ.get("DJANGO_SECRET_KEY", "dev-insecure-key")
ALLOWED_HOSTS = hosts(os.environ.get("DJANGO_ALLOWED_HOSTS"))
SITE_URL = os.environ.get("SITE_URL", "http://localhost:5173").rstrip("/")  # para sitemap.xml

if not DEBUG:
    # En producción no se arranca con una clave débil: sería como dejar la puerta abierta.
    if len(SECRET_KEY) < 50 or SECRET_KEY.startswith(("dev-", "cambia")):
        raise ImproperlyConfigured(
            "DJANGO_SECRET_KEY es insegura. Genera una de 50+ caracteres, por ejemplo con: "
            "python -c \"import secrets; print(secrets.token_urlsafe(64))\""
        )
    if not ALLOWED_HOSTS:
        raise ImproperlyConfigured("Define DJANGO_ALLOWED_HOSTS (ej.: tudominio.com,www.tudominio.com).")

INSTALLED_APPS = [
    "django.contrib.admin",
    "django.contrib.auth",
    "django.contrib.contenttypes",
    "django.contrib.sessions",
    "django.contrib.messages",
    "django.contrib.staticfiles",
    "django.contrib.postgres",
    "rest_framework",
    "corsheaders",
    "core",
    "canchas",
    "clientes",
    "reservas",
    "pagos",
    "promociones",
    "resenas",
    "contenido",
    "reportes",
    "escuela",
    "asistente",
]

MIDDLEWARE = [
    "corsheaders.middleware.CorsMiddleware",
    "django.middleware.gzip.GZipMiddleware",  # respuestas JSON comprimidas: menos datos por la red
    "django.middleware.security.SecurityMiddleware",
    "django.contrib.sessions.middleware.SessionMiddleware",
    "django.middleware.common.CommonMiddleware",
    "django.middleware.csrf.CsrfViewMiddleware",
    "django.contrib.auth.middleware.AuthenticationMiddleware",
    "django.contrib.messages.middleware.MessageMiddleware",
    "django.middleware.clickjacking.XFrameOptionsMiddleware",
]

ROOT_URLCONF = "config.urls"

TEMPLATES = [
    {
        "BACKEND": "django.template.backends.django.DjangoTemplates",
        "DIRS": [],
        "APP_DIRS": True,
        "OPTIONS": {
            "context_processors": [
                "django.template.context_processors.request",
                "django.contrib.auth.context_processors.auth",
                "django.contrib.messages.context_processors.messages",
            ],
        },
    },
]

WSGI_APPLICATION = "config.wsgi.application"

# DATABASE_URL (Neon, Render…) o, si no existe, las variables POSTGRES_* de Docker Compose.
DATABASES = {"default": base_de_datos(os.environ)}

AUTH_PASSWORD_VALIDATORS = [
    {"NAME": "django.contrib.auth.password_validation.UserAttributeSimilarityValidator"},
    {"NAME": "django.contrib.auth.password_validation.MinimumLengthValidator", "OPTIONS": {"min_length": 10}},
    {"NAME": "django.contrib.auth.password_validation.CommonPasswordValidator"},
    {"NAME": "django.contrib.auth.password_validation.NumericPasswordValidator"},
]

LANGUAGE_CODE = "es"
TIME_ZONE = "America/La_Paz"
USE_I18N = True
USE_TZ = True

STATIC_URL = "static/"
STATIC_ROOT = BASE_DIR / "staticfiles"
MEDIA_URL = "media/"
MEDIA_ROOT = BASE_DIR / "media"

# Imágenes subidas (logo, fotos, QR, comprobantes…):
# - Con CLOUDINARY_URL se guardan en Cloudinary (necesario en hostings cuyo disco se borra, como Render gratis).
# - Sin ella, en la carpeta media/ (desarrollo con Docker o un servidor propio).
_cloudinary = limpiar_cloudinary_url(os.environ.get("CLOUDINARY_URL"))
if _cloudinary:
    os.environ["CLOUDINARY_URL"] = _cloudinary  # la librería de Cloudinary la lee de aquí al cargarse
    STORAGES = {
        "default": {"BACKEND": "core.almacenamiento.CloudinaryStorage"},
        "staticfiles": {"BACKEND": "django.contrib.staticfiles.storage.StaticFilesStorage"},
    }

DEFAULT_AUTO_FIELD = "django.db.models.BigAutoField"

# ── Seguridad web ──────────────────────────────────────────────────────────
CORS_ALLOWED_ORIGINS = origenes(os.environ.get("CORS_ALLOWED_ORIGINS"))
CSRF_TRUSTED_ORIGINS = origenes(os.environ.get("CSRF_TRUSTED_ORIGINS"))

X_FRAME_OPTIONS = "DENY"
SECURE_CONTENT_TYPE_NOSNIFF = True
SECURE_REFERRER_POLICY = "same-origin"
SECURE_CROSS_ORIGIN_OPENER_POLICY = "same-origin"

# Detrás de nginx/Cloudflare: el proxy avisa si la conexión original era HTTPS.
if _bool("DJANGO_BEHIND_PROXY", False):
    SECURE_PROXY_SSL_HEADER = ("HTTP_X_FORWARDED_PROTO", "https")
    USE_X_FORWARDED_HOST = True

if not DEBUG:
    SECURE_SSL_REDIRECT = _bool("DJANGO_FORCE_HTTPS", True)
    # Las comprobaciones de salud del hosting llegan por HTTP interno: no deben redirigirse.
    SECURE_REDIRECT_EXEMPT = [r"^api/ping/$", r"^api/health/$"]
    SESSION_COOKIE_SECURE = True
    CSRF_COOKIE_SECURE = True
    # HSTS: 30 días por defecto. Súbelo a 1 año cuando confirmes que el HTTPS funciona bien.
    SECURE_HSTS_SECONDS = int(os.environ.get("DJANGO_HSTS_SECONDS", 60 * 60 * 24 * 30))
    SECURE_HSTS_INCLUDE_SUBDOMAINS = False
    SECURE_HSTS_PRELOAD = False

# Cuerpos de petición (sin contar archivos) y archivos subidos.
DATA_UPLOAD_MAX_MEMORY_SIZE = 2 * 1024 * 1024
FILE_UPLOAD_MAX_MEMORY_SIZE = 2 * 1024 * 1024
MAX_IMAGEN_MB = 8

# El panel de Django (/django-admin/) es solo un respaldo: en producción va apagado.
ENABLE_DJANGO_ADMIN = _bool("ENABLE_DJANGO_ADMIN", DEBUG)

# ── Reglas de abuso ────────────────────────────────────────────────────────
# Cuántas reservas esperando pago puede tener a la vez un mismo celular (evita acaparar horarios).
MAX_RETENCIONES_POR_CLIENTE = int(os.environ.get("MAX_RETENCIONES_POR_CLIENTE", 2))

# ── API ────────────────────────────────────────────────────────────────────
REST_FRAMEWORK = {
    "DEFAULT_AUTHENTICATION_CLASSES": (
        "rest_framework_simplejwt.authentication.JWTAuthentication",
    ),
    "DEFAULT_PERMISSION_CLASSES": ("rest_framework.permissions.IsAdminUser",),
    "DEFAULT_PAGINATION_CLASS": "rest_framework.pagination.PageNumberPagination",
    "PAGE_SIZE": 30,
    "DEFAULT_RENDERER_CLASSES": (
        ["rest_framework.renderers.JSONRenderer", "rest_framework.renderers.BrowsableAPIRenderer"]
        if DEBUG else ["rest_framework.renderers.JSONRenderer"]
    ),
    # Límites por IP para las acciones públicas y el login.
    "DEFAULT_THROTTLE_RATES": {
        "reserva": "20/hour", "consulta": "60/hour", "cupon": "30/hour",
        "login": "10/hour",       # por IP + usuario: frena adivinar contraseñas sin bloquear al dueño real
        "login_ip": "60/hour",
        "asistente": "120/hour",    # por IP, sea cual sea el usuario
    },
    # Número de proxies de confianza delante de la app (nginx = 1) para leer la IP real del cliente.
    "NUM_PROXIES": int(os.environ["NUM_PROXIES"]) if os.environ.get("NUM_PROXIES") else None,
}

SIMPLE_JWT = {
    "ACCESS_TOKEN_LIFETIME": timedelta(minutes=30),
    "REFRESH_TOKEN_LIFETIME": timedelta(days=7),
    "ROTATE_REFRESH_TOKENS": True,   # cada renovación entrega un token nuevo: la sesión dura 7 días de inactividad
    "UPDATE_LAST_LOGIN": True,
}

# ── Registros (logs) ───────────────────────────────────────────────────────
LOGGING = {
    "version": 1,
    "disable_existing_loggers": False,
    "formatters": {"simple": {"format": "%(asctime)s %(levelname)s %(name)s: %(message)s"}},
    "handlers": {"consola": {"class": "logging.StreamHandler", "formatter": "simple"}},
    "root": {"handlers": ["consola"], "level": os.environ.get("LOG_LEVEL", "INFO")},
    "loggers": {"django.security": {"handlers": ["consola"], "level": "WARNING", "propagate": False}},
}
