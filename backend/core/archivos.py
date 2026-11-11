"""Archivos subidos: nombres impredecibles y límite de peso.

Los comprobantes de pago y otras imágenes se sirven por una dirección pública. Si el nombre fuera
el original («comprobante.jpg») alguien podría adivinarlo; con un nombre aleatorio de 32 caracteres no.
Las funciones están al nivel del módulo (y no son lambdas) porque las migraciones de Django las guardan por nombre.
"""
import os
import uuid

from django.conf import settings
from django.core.exceptions import ValidationError


def _aleatorio(carpeta: str, nombre: str) -> str:
    ext = os.path.splitext(nombre)[1].lower()[:6]
    return f"{carpeta}/{uuid.uuid4().hex}{ext}"


def ruta_logo(instancia, nombre):
    return _aleatorio("logo", nombre)


def ruta_cancha(instancia, nombre):
    return _aleatorio("canchas", nombre)


def ruta_qr(instancia, nombre):
    return _aleatorio("pagos", nombre)


def ruta_avatar(instancia, nombre):
    return _aleatorio("perfiles", nombre)


def ruta_comprobante(instancia, nombre):
    return _aleatorio("comprobantes", nombre)


def ruta_promocion(instancia, nombre):
    return _aleatorio("promociones", nombre)


def ruta_galeria(instancia, nombre):
    return _aleatorio("galeria", nombre)


def validar_peso_imagen(archivo):
    maximo = settings.MAX_IMAGEN_MB
    if archivo.size > maximo * 1024 * 1024:
        raise ValidationError(f"La imagen pesa demasiado (máximo {maximo} MB).")
