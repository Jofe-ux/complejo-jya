"""Almacenamiento de imágenes en Cloudinary.

Se activa solo cuando existe la variable CLOUDINARY_URL (ver settings.py). Los nombres de archivo que genera el
proyecto (core/archivos.py) son aleatorios y únicos, así que no hace falta comprobar si ya existen.

En la base de datos se guarda el mismo tipo de nombre de siempre («carpeta/abc123.jpg»); aquí se traduce a la
dirección pública de Cloudinary.
"""
import os
import urllib.request

import cloudinary
import cloudinary.uploader
import cloudinary.utils
from django.core.files.base import ContentFile
from django.core.files.storage import Storage
from django.utils.deconstruct import deconstructible

TIEMPO_ESPERA = 20  # segundos


def _partes(name: str) -> tuple[str, str]:
    base, ext = os.path.splitext(name)
    return base, ext.lstrip(".")


@deconstructible
class CloudinaryStorage(Storage):
    def _save(self, name, content):
        base, _ = _partes(name)
        content.seek(0)
        resultado = cloudinary.uploader.upload(
            content, public_id=base, resource_type="image", overwrite=False, unique_filename=False, use_filename=False,
        )
        formato = resultado.get("format") or _partes(name)[1]
        return f"{resultado['public_id']}.{formato}".replace("\\", "/")

    def url(self, name):
        base, ext = _partes(name)
        return cloudinary.utils.cloudinary_url(base, format=ext or None, secure=True, resource_type="image", type="upload")[0]

    def exists(self, name):
        return False  # nombres únicos: evita una consulta de red por cada archivo

    def delete(self, name):
        if name:
            cloudinary.uploader.destroy(_partes(name)[0], resource_type="image", invalidate=True)

    def _open(self, name, mode="rb"):
        with urllib.request.urlopen(self.url(name), timeout=TIEMPO_ESPERA) as r:  # noqa: S310 (https de Cloudinary)
            return ContentFile(r.read(), name=name)

    def size(self, name):
        try:
            req = urllib.request.Request(self.url(name), method="HEAD")
            with urllib.request.urlopen(req, timeout=TIEMPO_ESPERA) as r:  # noqa: S310
                return int(r.headers.get("Content-Length", 0))
        except Exception:
            return 0
