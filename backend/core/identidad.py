"""Identidad visual del sitio, generada a partir del logo que el administrador sube en el panel.

- /favicon.ico, /icon-192.png, /icon-512.png, /apple-touch-icon.png → ícono de la pestaña, de Google y del celular.
- /og-image.png (1200×630) → la tarjeta que se ve al compartir el enlace por WhatsApp, Facebook, etc.
- /site.webmanifest → nombre y colores cuando alguien añade el sitio a la pantalla de inicio.

Si el logo cambia, todo se regenera solo (la caché depende del nombre del archivo del logo y del nombre del complejo).
"""
import hashlib
import io
import json
import logging
from pathlib import Path

from django.core.cache import cache
from django.http import HttpResponse
from django.views.decorators.cache import cache_control
from django.views.decorators.http import require_GET
from PIL import Image, ImageDraw, ImageFont, ImageOps

from .models import ConfiguracionComplejo

logger = logging.getLogger(__name__)

VERDE = (10, 117, 68)
VERDE_OSCURO = (4, 41, 26)
PIZARRA = (15, 23, 42)
LIMA = (190, 242, 100)
BLANCO = (255, 255, 255)


FUENTES = Path(__file__).parent / "fuentes"


def _fuente(tam: int, negrita: bool = True):
    """Plus Jakarta Sans (la misma del sitio); con tildes y eñes, que la letra por defecto de Pillow no tiene."""
    archivo = FUENTES / ("PlusJakartaSans-ExtraBold.ttf" if negrita else "PlusJakartaSans-Medium.ttf")
    try:
        return ImageFont.truetype(str(archivo), tam)
    except Exception:
        try:
            return ImageFont.load_default(size=tam)
        except Exception:
            return ImageFont.load_default()


def _fuente_media(tam: int):
    return _fuente(tam, negrita=False)


def _logo(config):
    """El logo como imagen RGBA, o None si no hay o no se puede leer."""
    if not config.logo:
        return None
    try:
        with config.logo.open("rb") as f:
            img = Image.open(f)
            img.load()
        return ImageOps.exif_transpose(img).convert("RGBA")
    except Exception:
        logger.warning("No se pudo leer el logo %r para generar los íconos.", config.logo.name, exc_info=True)
        return None


def _iniciales(nombre: str) -> str:
    palabras = nombre.split()
    ultima = palabras[-1] if palabras else "JyA"
    return ultima if len(ultima) <= 3 else "".join(p[0] for p in palabras[:3]).upper()


def _quitar_fondo_blanco(img: Image.Image) -> Image.Image:
    """Si el logo es un JPG/PNG con fondo blanco liso, lo vuelve transparente (queda solo el emblema).

    Rellena desde las cuatro esquinas, así no toca los blancos del interior del logo.
    """
    esquinas = [(0, 0), (img.width - 1, 0), (0, img.height - 1), (img.width - 1, img.height - 1)]
    if any(img.getpixel(p)[3] < 250 or min(img.getpixel(p)[:3]) < 240 for p in esquinas):
        return img  # ya tiene transparencia o el fondo no es blanco
    copia = img.copy()
    for p in esquinas:
        ImageDraw.floodfill(copia, p, (255, 255, 255, 0), thresh=40)
    return copia


def _en_cuadrado(logo: Image.Image | None, nombre: str, lado: int, fondo=None, margen=0.04) -> Image.Image:
    """Logo centrado en un lienzo cuadrado. Sin logo, un cuadrado verde con las iniciales."""
    lienzo = Image.new("RGBA", (lado, lado), fondo or (0, 0, 0, 0))
    if logo is None:
        d = ImageDraw.Draw(lienzo)
        d.rounded_rectangle((0, 0, lado - 1, lado - 1), radius=lado // 5, fill=VERDE + (255,))
        texto = _iniciales(nombre)
        f = _fuente(int(lado * (0.42 if len(texto) <= 2 else 0.34)))
        caja = d.textbbox((0, 0), texto, font=f)
        d.text(((lado - (caja[2] - caja[0])) / 2 - caja[0], (lado - (caja[3] - caja[1])) / 2 - caja[1]), texto, font=f, fill=BLANCO)
        return lienzo
    util = int(lado * (1 - 2 * margen))
    copia = (logo if fondo else _quitar_fondo_blanco(logo)).copy()
    copia.thumbnail((util, util), Image.LANCZOS)
    lienzo.alpha_composite(copia, ((lado - copia.width) // 2, (lado - copia.height) // 2))
    return lienzo


def _png(img: Image.Image) -> bytes:
    buf = io.BytesIO()
    img.save(buf, "PNG", optimize=True)
    return buf.getvalue()


def _degradado(ancho: int, alto: int) -> Image.Image:
    img = Image.new("RGB", (ancho, alto))
    d = ImageDraw.Draw(img)
    for x in range(ancho):  # diagonal suave de izquierda (verde) a derecha (pizarra)
        t = x / (ancho - 1)
        d.line([(x, 0), (x, alto)], fill=tuple(int(a + (b - a) * t) for a, b in zip(VERDE, PIZARRA)))
    return img


def _ajustar_texto(draw, texto, fuente_fn, ancho_max, tam, minimo):
    """Reduce la letra hasta que el texto quepa; si aun así no cabe, lo parte en dos líneas."""
    while tam > minimo:
        f = fuente_fn(tam)
        if draw.textlength(texto, font=f) <= ancho_max:
            return [texto], f
        tam -= 4
    f = fuente_fn(minimo)
    palabras, lineas, actual = texto.split(), [], ""
    for p in palabras:
        prueba = f"{actual} {p}".strip()
        if draw.textlength(prueba, font=f) <= ancho_max or not actual:
            actual = prueba
        else:
            lineas.append(actual)
            actual = p
    lineas.append(actual)
    return lineas[:3], f


def _tarjeta_compartir(logo, nombre: str, descripcion: str) -> bytes:
    ancho, alto = 1200, 630
    img = _degradado(ancho, alto).convert("RGBA")
    brillo = Image.new("RGBA", (ancho, alto), (0, 0, 0, 0))
    ImageDraw.Draw(brillo).ellipse((720, -260, 1320, 340), fill=LIMA + (46,))
    img.alpha_composite(brillo)

    # Logo dentro de un círculo blanco
    diametro = 300
    x0, y0 = 90, (alto - diametro) // 2
    d = ImageDraw.Draw(img)
    d.ellipse((x0 - 10, y0 - 10, x0 + diametro + 10, y0 + diametro + 10), fill=(255, 255, 255, 60))
    d.ellipse((x0, y0, x0 + diametro, y0 + diametro), fill=BLANCO + (255,))
    marca = _en_cuadrado(logo, nombre, diametro - 40, margen=0.02)
    mascara = Image.new("L", marca.size, 0)
    ImageDraw.Draw(mascara).ellipse((0, 0, marca.width, marca.height), fill=255)
    marca.putalpha(Image.composite(marca.getchannel("A"), Image.new("L", marca.size, 0), mascara))
    img.alpha_composite(marca, (x0 + 20, y0 + 20))

    # Textos
    izq = x0 + diametro + 70
    ancho_texto = ancho - izq - 70
    lineas, f_nombre = _ajustar_texto(d, nombre, _fuente, ancho_texto, 84, 56)
    sub = (descripcion or "Reserva tu cancha en línea").strip().replace("\n", " ")
    if len(sub) > 90:
        sub = sub[:87].rstrip() + "…"
    lineas_sub, f_sub = _ajustar_texto(d, sub, _fuente_media, ancho_texto, 34, 28)
    alto_nombre = len(lineas) * (f_nombre.size + 10) if hasattr(f_nombre, "size") else len(lineas) * 90
    alto_sub = len(lineas_sub) * 44
    y = (alto - (alto_nombre + 28 + alto_sub + 70)) // 2
    for ln in lineas:
        d.text((izq, y), ln, font=f_nombre, fill=BLANCO)
        y += (f_nombre.size if hasattr(f_nombre, "size") else 80) + 10
    y += 18
    for ln in lineas_sub:
        d.text((izq, y), ln, font=f_sub, fill=(209, 250, 229))
        y += 44
    # Botón decorativo
    y += 22
    d.rounded_rectangle((izq, y, izq + 300, y + 58), radius=29, fill=LIMA + (255,))
    f_btn = _fuente(28)
    txt = "Reserva en línea"
    caja = d.textbbox((0, 0), txt, font=f_btn)
    d.text((izq + (300 - (caja[2] - caja[0])) / 2 - caja[0], y + (58 - (caja[3] - caja[1])) / 2 - caja[1]), txt, font=f_btn, fill=VERDE_OSCURO)
    return _png(img.convert("RGB"))


def _generar(tipo: str, config, logo) -> tuple[bytes, str]:
    nombre = config.nombre or "Complejo Deportivo JyA"
    if tipo == "favicon":
        base = _en_cuadrado(logo, nombre, 256, margen=0.02)
        buf = io.BytesIO()
        base.save(buf, "ICO", sizes=[(16, 16), (32, 32), (48, 48)])
        return buf.getvalue(), "image/x-icon"
    if tipo == "icon-192":
        return _png(_en_cuadrado(logo, nombre, 192, margen=0.02)), "image/png"
    if tipo == "icon-512":
        return _png(_en_cuadrado(logo, nombre, 512, margen=0.02)), "image/png"
    if tipo == "apple":  # iOS rellena de negro lo transparente: fondo blanco y margen para que respire
        return _png(_en_cuadrado(logo, nombre, 180, fondo=BLANCO + (255,), margen=0.1).convert("RGB")), "image/png"
    return _tarjeta_compartir(logo, nombre, config.descripcion), "image/png"


def _responder(tipo: str) -> HttpResponse:
    config = ConfiguracionComplejo.obtener()
    huella = f"{tipo}|{config.logo.name or '-'}|{config.nombre}|{(config.descripcion or '')[:90]}"
    clave = "identidad:" + hashlib.md5(huella.encode()).hexdigest()
    hecho = cache.get(clave)
    if hecho is None:
        logo = _logo(config)
        hecho = _generar(tipo, config, logo)
        # Si hay logo pero no se pudo leer (red caída, etc.) no se guarda el ícono de respaldo: se reintenta enseguida.
        if logo is not None or not config.logo:
            cache.set(clave, hecho, 3600)
    return HttpResponse(hecho[0], content_type=hecho[1])


def _vista(tipo: str):
    @require_GET
    @cache_control(public=True, max_age=3600)
    def vista(request):
        return _responder(tipo)

    vista.__name__ = f"identidad_{tipo.replace('-', '_')}"
    return vista


favicon = _vista("favicon")
icono_192 = _vista("icon-192")
icono_512 = _vista("icon-512")
apple_touch = _vista("apple")
og_image = _vista("og")


@require_GET
@cache_control(public=True, max_age=3600)
def manifest(request):
    c = ConfiguracionComplejo.obtener()
    nombre = c.nombre or "Complejo Deportivo JyA"
    datos = {
        "name": nombre,
        "short_name": nombre.replace("Complejo Deportivo", "").strip() or nombre[:12],
        "description": (c.descripcion or "Reserva tu cancha en línea.")[:200],
        "lang": "es",
        "start_url": "/",
        "scope": "/",
        "display": "standalone",
        "background_color": "#ffffff",
        "theme_color": "#0a7544",
        "icons": [
            {"src": "/icon-192.png", "sizes": "192x192", "type": "image/png", "purpose": "any"},
            {"src": "/icon-512.png", "sizes": "512x512", "type": "image/png", "purpose": "any"},
        ],
    }
    return HttpResponse(json.dumps(datos, ensure_ascii=False), content_type="application/manifest+json; charset=utf-8")
