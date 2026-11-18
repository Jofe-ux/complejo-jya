"""Conexión con los modelos de IA (Gemini y Groq).

Los dos hablan el mismo formato que la API de OpenAI («chat/completions»), así que se usa un único código.
Las claves se leen de las variables de entorno GEMINI_API_KEY y GROQ_API_KEY: nunca se guardan en el código.
Si el proveedor principal falla o se queda sin cuota, se prueba con el otro automáticamente.
"""
import json
import os
import urllib.error
import urllib.request

TIEMPO_ESPERA = 45  # segundos

PROVEEDORES = {
    "gemini": {
        "nombre": "Gemini",
        "url": "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions",
        "clave": "GEMINI_API_KEY",
        "modelo": ("GEMINI_MODEL", "gemini-2.5-flash"),
    },
    "groq": {
        "nombre": "Groq",
        "url": "https://api.groq.com/openai/v1/chat/completions",
        "clave": "GROQ_API_KEY",
        "modelo": ("GROQ_MODEL", "llama-3.3-70b-versatile"),
    },
}


class ErrorProveedor(Exception):
    """Un proveedor no pudo responder (sin clave, sin cuota, caído…)."""


class SinProveedores(Exception):
    """Ningún proveedor está disponible."""

    def __init__(self, detalles: list[str]):
        super().__init__("; ".join(detalles))
        self.detalles = detalles


def disponibles() -> list[str]:
    """Proveedores con clave, en orden de preferencia (ASISTENTE_PROVEEDOR_PRINCIPAL: gemini o groq)."""
    principal = os.environ.get("ASISTENTE_PROVEEDOR_PRINCIPAL", "gemini").strip().lower()
    orden = sorted(PROVEEDORES, key=lambda k: k != principal)
    return [k for k in orden if os.environ.get(PROVEEDORES[k]["clave"], "").strip()]


def _llamar(clave: str, mensajes: list[dict], herramientas: list[dict] | None) -> dict:
    cfg = PROVEEDORES[clave]
    api_key = os.environ.get(cfg["clave"], "").strip()
    cuerpo = {"model": os.environ.get(*cfg["modelo"]), "messages": mensajes, "temperature": 0.4}
    if herramientas:
        cuerpo["tools"] = herramientas
        cuerpo["tool_choice"] = "auto"
    peticion = urllib.request.Request(
        cfg["url"], data=json.dumps(cuerpo).encode(), method="POST",
        headers={"Content-Type": "application/json", "Authorization": f"Bearer {api_key}", "User-Agent": "complejo-asistente/1.0"},
    )
    try:
        with urllib.request.urlopen(peticion, timeout=TIEMPO_ESPERA) as r:  # noqa: S310 (https fijo)
            datos = json.loads(r.read().decode())
    except urllib.error.HTTPError as e:
        try:
            motivo = json.loads(e.read().decode("utf-8", "replace"))
            motivo = motivo[0] if isinstance(motivo, list) and motivo else motivo
            motivo = (motivo.get("error") or {}) if isinstance(motivo, dict) else {}
            motivo = motivo.get("message", "") if isinstance(motivo, dict) else str(motivo)
        except Exception:
            motivo = ""
        motivo = " ".join(str(motivo).split())[:200]
        raise ErrorProveedor(f"{cfg['nombre']} respondió con error {e.code}" + (f": {motivo}" if motivo else "")) from e
    except (urllib.error.URLError, TimeoutError, json.JSONDecodeError) as e:
        raise ErrorProveedor(f"No se pudo conectar con {cfg['nombre']}") from e
    try:
        return datos["choices"][0]["message"]
    except (KeyError, IndexError, TypeError) as e:
        raise ErrorProveedor(f"{cfg['nombre']} devolvió una respuesta inesperada") from e


def completar(mensajes: list[dict], herramientas: list[dict] | None = None, preferido: str | None = None) -> tuple[dict, str]:
    """Pide la siguiente respuesta. Devuelve (mensaje, proveedor_usado).

    Con `preferido` («gemini» o «groq») se usa solo ese; sin él se prueban todos y el segundo respalda al primero.
    """
    claves = disponibles()
    if preferido:
        if preferido not in claves:
            raise SinProveedores([f"{PROVEEDORES.get(preferido, {}).get('nombre', preferido)} no está configurado en el servidor."])
        claves = [preferido]
    if not claves:
        raise SinProveedores(["Falta configurar GEMINI_API_KEY o GROQ_API_KEY en el servidor."])
    fallos = []
    for k in claves:
        try:
            return _llamar(k, mensajes, herramientas), k
        except ErrorProveedor as e:
            fallos.append(str(e))
    raise SinProveedores(fallos)
