"""Lectura de la configuración que viene del entorno (variables), separada de settings.py para poder probarla."""
from urllib.parse import parse_qsl, unquote, urlparse

from django.core.exceptions import ImproperlyConfigured


def base_de_datos(env) -> dict:
    """Configuración de la base de datos.

    - Con `DATABASE_URL` (Neon, Render, etc.): `postgresql://usuario:clave@host/base?sslmode=require`.
    - Sin ella: las variables sueltas POSTGRES_* que usa Docker Compose.
    """
    url = (env.get("DATABASE_URL") or "").strip()
    if not url:
        return {
            "ENGINE": "django.db.backends.postgresql",
            "NAME": env.get("POSTGRES_DB", "complejo_jya"),
            "USER": env.get("POSTGRES_USER", "jya"),
            "PASSWORD": env.get("POSTGRES_PASSWORD", ""),
            "HOST": env.get("POSTGRES_HOST", "db"),
            "PORT": env.get("POSTGRES_PORT", "5432"),
            "CONN_MAX_AGE": 60,
        }

    p = urlparse(url)
    if p.scheme not in ("postgres", "postgresql") or not p.hostname or not p.path.strip("/"):
        raise ImproperlyConfigured(
            "DATABASE_URL no es válida. Debe verse así: postgresql://usuario:clave@host/base?sslmode=require"
        )
    opciones = dict(parse_qsl(p.query))
    config = {
        "ENGINE": "django.db.backends.postgresql",
        "NAME": unquote(p.path.lstrip("/")),
        "USER": unquote(p.username or ""),
        "PASSWORD": unquote(p.password or ""),
        "HOST": p.hostname,
        "PORT": str(p.port or 5432),
        "OPTIONS": opciones,
        # Neon "duerme" la base tras unos minutos sin uso: antes de reutilizar una conexión se comprueba que siga viva.
        "CONN_MAX_AGE": 60,
        "CONN_HEALTH_CHECKS": True,
    }
    # El pooler de Neon (host con «-pooler») reparte las conexiones entre muchos clientes:
    # no admite cursores ni sentencias preparadas en el servidor.
    if "-pooler" in p.hostname:
        config["DISABLE_SERVER_SIDE_CURSORS"] = True
        config["OPTIONS"]["prepare_threshold"] = None
    return config
