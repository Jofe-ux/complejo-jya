"""Conexión con los modelos de IA (Gemini y Groq).

Los dos hablan el mismo formato que la API de OpenAI («chat/completions»), así que se usa un único código.
Las claves se leen de las variables de entorno GEMINI_API_KEY y GROQ_API_KEY: nunca se guardan en el código.
Si el proveedor principal falla o se queda sin cuota, se prueba con el otro automáticamente.

Los proveedores retiran y estrenan modelos seguido, así que el modelo NO está fijo: se le pregunta a cada proveedor
cuáles tiene y se elige el mejor disponible (se recuerda unas horas). Se puede forzar uno con GEMINI_MODEL / GROQ_MODEL.
"""
import json
import os
import re
import time
import urllib.error
import urllib.request

TIEMPO_ESPERA = 45  # segundos
VIGENCIA_MODELO = 6 * 3600

PROVEEDORES = {
    "gemini": {
        "nombre": "Gemini",
        "url": "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions",
        "modelos": "https://generativelanguage.googleapis.com/v1beta/openai/models",
        "clave": "GEMINI_API_KEY",
        "variable_modelo": "GEMINI_MODEL",
        "modelo_respaldo": "gemini-flash-latest",
    },
    "groq": {
        "nombre": "Groq",
        "url": "https://api.groq.com/openai/v1/chat/completions",
        "modelos": "https://api.groq.com/openai/v1/models",
        "clave": "GROQ_API_KEY",
        "variable_modelo": "GROQ_MODEL",
        "modelo_respaldo": "openai/gpt-oss-120b",
    },
}

_modelo_detectado: dict[str, tuple[str, float]] = {}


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


# ── Elección automática del modelo ───────────────────────────────────────────
_NO_CHAT = re.compile(r"whisper|guard|tts|orpheus|playai|distil|compound|safeguard|embed|image|audio|live|vision|robotics|computer|transcri|speech", re.I)


def elegir_modelo(clave: str, ids: list[str]) -> str | None:
    """El mejor modelo de chat con herramientas entre los que ofrece el proveedor."""
    ids = [i.removeprefix("models/") for i in ids if isinstance(i, str)]
    ids = [i for i in ids if not _NO_CHAT.search(i)]
    if clave == "gemini":
        def puntaje(i: str):
            m = re.match(r"gemini-(\d+(?:\.\d+)?)-(flash|pro)", i)
            if not m:
                return None
            # Flash antes que Pro (más rápido y con más cuota gratis), lo estable antes que lo experimental, lo nuevo antes que lo viejo.
            return (m.group(2) == "flash", not re.search(r"preview|exp|lite", i), float(m.group(1)), i)
        candidatos = [(puntaje(i), i) for i in ids if puntaje(i)]
        return max(candidatos)[1] if candidatos else None
    preferencias = [r"gpt-oss-120b", r"llama-3\.3-70b", r"llama-4", r"qwen", r"kimi", r"gpt-oss-20b", r"llama-3\.1-8b"]
    for patron in preferencias:
        for i in sorted(ids):
            if re.search(patron, i):
                return i
    return sorted(ids)[0] if ids else None


def _listar_modelos(clave: str) -> list[str]:
    cfg = PROVEEDORES[clave]
    peticion = urllib.request.Request(cfg["modelos"], headers={
        "Authorization": f"Bearer {os.environ.get(cfg['clave'], '').strip()}", "User-Agent": "complejo-asistente/1.0"})
    with urllib.request.urlopen(peticion, timeout=15) as r:  # noqa: S310 (https fijo)
        datos = json.loads(r.read().decode())
    return [m.get("id", "") for m in datos.get("data", [])]


def modelo_para(clave: str, renovar: bool = False) -> str:
    cfg = PROVEEDORES[clave]
    forzado = os.environ.get(cfg["variable_modelo"], "").strip()
    if forzado:
        return forzado
    guardado = _modelo_detectado.get(clave)
    if guardado and not renovar and time.time() - guardado[1] < VIGENCIA_MODELO:
        return guardado[0]
    try:
        elegido = elegir_modelo(clave, _listar_modelos(clave))
    except Exception:
        elegido = None
    elegido = elegido or cfg["modelo_respaldo"]
    _modelo_detectado[clave] = (elegido, time.time())
    return elegido


# ── Llamadas ─────────────────────────────────────────────────────────────────
def _enviar(clave: str, modelo: str, mensajes: list[dict], herramientas: list[dict] | None) -> dict:
    cfg = PROVEEDORES[clave]
    cuerpo = {"model": modelo, "messages": mensajes, "temperature": 0.4}
    if herramientas:
        cuerpo["tools"] = herramientas
        cuerpo["tool_choice"] = "auto"
    peticion = urllib.request.Request(
        cfg["url"], data=json.dumps(cuerpo).encode(), method="POST",
        headers={"Content-Type": "application/json", "Authorization": f"Bearer {os.environ.get(cfg['clave'], '').strip()}",
                 "User-Agent": "complejo-asistente/1.0"},
    )
    with urllib.request.urlopen(peticion, timeout=TIEMPO_ESPERA) as r:  # noqa: S310 (https fijo)
        return json.loads(r.read().decode())


def _motivo(e: urllib.error.HTTPError) -> str:
    try:
        m = json.loads(e.read().decode("utf-8", "replace"))
        m = m[0] if isinstance(m, list) and m else m
        m = (m.get("error") or {}) if isinstance(m, dict) else {}
        m = m.get("message", "") if isinstance(m, dict) else str(m)
    except Exception:
        m = ""
    return " ".join(str(m).split())[:200]


def _llamar(clave: str, mensajes: list[dict], herramientas: list[dict] | None) -> dict:
    cfg = PROVEEDORES[clave]
    modelo = modelo_para(clave)
    intentos = 0
    while True:
        intentos += 1
        try:
            datos = _enviar(clave, modelo, mensajes, herramientas)
            break
        except urllib.error.HTTPError as e:
            # Modelo retirado o sin acceso: se busca otro entre los que ofrece el proveedor y se reintenta una vez.
            if e.code in (400, 403, 404) and intentos == 1 and not os.environ.get(cfg["variable_modelo"], "").strip():
                nuevo = modelo_para(clave, renovar=True)
                if nuevo != modelo:
                    modelo = nuevo
                    continue
            motivo = _motivo(e)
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
