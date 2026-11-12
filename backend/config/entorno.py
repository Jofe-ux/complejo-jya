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


def _items(texto) -> list[str]:
    return [x.strip() for x in (texto or "").split(",") if x.strip()]


def origenes(texto) -> list[str]:
    """Orígenes permitidos (CORS / CSRF): «https://sitio.com». Tolera una barra o una ruta al final (se descartan)."""
    salida = []
    for item in _items(texto):
        p = urlparse(item if "://" in item else f"https://{item}")
        origen = f"{p.scheme}://{p.netloc}" if p.netloc else item.rstrip("/")
        if origen not in salida:
            salida.append(origen)
    return salida


def hosts(texto) -> list[str]:
    """Nombres de host permitidos: «sitio.com». Tolera que se pegue con https:// o con una barra al final."""
    salida = []
    for item in _items(texto):
        host = (urlparse(item).hostname if "://" in item else item.split("/")[0]) or item
        if host not in salida:
            salida.append(host)
    return salida


def limpiar_cloudinary_url(texto) -> str:
    """Devuelve la CLOUDINARY_URL lista para usar, o "" si no se definió.

    Corrige los descuidos típicos al copiarla desde el panel de Cloudinary (comillas, espacios o el texto
    «CLOUDINARY_URL=» delante). Si aun así no es válida, falla con un mensaje claro, sin mostrar la clave.
    """
    t = (texto or "").strip().strip("\"'").strip()
    if t.upper().startswith("CLOUDINARY_URL="):
        t = t.split("=", 1)[1].strip().strip("\"'").strip()
    if not t:
        return ""
    if not t.startswith("cloudinary://") or "<" in t or ">" in t or " " in t or "@" not in t or t.count(":") < 2:
        raise ImproperlyConfigured(
            "CLOUDINARY_URL no es válida. Debe verse así: cloudinary://API_KEY:API_SECRET@NOMBRE_DE_NUBE "
            "(sin los símbolos < >, sin comillas ni espacios, y sin «CLOUDINARY_URL=» delante)."
        )
    return t
