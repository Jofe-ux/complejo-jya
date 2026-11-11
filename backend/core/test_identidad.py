import io
import json
import shutil
import tempfile

from django.core.cache import cache
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import TestCase, override_settings
from PIL import Image, ImageDraw

from core.models import ConfiguracionComplejo

MEDIA = tempfile.mkdtemp()


def abrir(resp):
    return Image.open(io.BytesIO(resp.content))


def logo_con_fondo_blanco():
    img = Image.new("RGB", (200, 200), "white")
    ImageDraw.Draw(img).ellipse((20, 20, 180, 180), fill="black")
    buf = io.BytesIO()
    img.save(buf, "JPEG")
    return SimpleUploadedFile("logo.jpg", buf.getvalue(), content_type="image/jpeg")


@override_settings(MEDIA_ROOT=MEDIA)
class IdentidadTests(TestCase):
    @classmethod
    def tearDownClass(cls):
        super().tearDownClass()
        shutil.rmtree(MEDIA, ignore_errors=True)

    def setUp(self):
        cache.clear()

    def test_sin_logo_hay_iconos_de_respaldo_con_las_medidas_correctas(self):
        r = self.client.get("/favicon.ico")
        self.assertEqual((r.status_code, r["Content-Type"]), (200, "image/x-icon"))
        self.assertEqual(r.content[:4], b"\x00\x00\x01\x00")  # cabecera ICO
        self.assertEqual(abrir(self.client.get("/icon-192.png")).size, (192, 192))
        self.assertEqual(abrir(self.client.get("/icon-512.png")).size, (512, 512))
        self.assertEqual(abrir(self.client.get("/apple-touch-icon.png")).size, (180, 180))
        self.assertEqual(abrir(self.client.get("/og-image.png")).size, (1200, 630))

    def test_se_pueden_cachear_por_una_hora(self):
        self.assertIn("max-age=3600", self.client.get("/og-image.png")["Cache-Control"])

    def test_con_logo_de_fondo_blanco_el_icono_queda_transparente(self):
        c = ConfiguracionComplejo.obtener()
        c.logo = logo_con_fondo_blanco()
        c.save()
        icono = abrir(self.client.get("/icon-192.png")).convert("RGBA")
        self.assertEqual(icono.getpixel((1, 1))[3], 0)       # esquina: transparente
        self.assertEqual(icono.getpixel((96, 96))[3], 255)    # centro del emblema: opaco
        apple = abrir(self.client.get("/apple-touch-icon.png"))
        self.assertEqual(apple.mode, "RGB")                    # iOS necesita fondo sólido

    def test_cambiar_el_logo_regenera_los_archivos(self):
        antes = self.client.get("/icon-192.png").content
        c = ConfiguracionComplejo.obtener()
        c.logo = logo_con_fondo_blanco()
        c.save()
        self.assertNotEqual(self.client.get("/icon-192.png").content, antes)

    def test_un_logo_ilegible_no_rompe_el_sitio(self):
        c = ConfiguracionComplejo.obtener()
        c.logo = SimpleUploadedFile("x.png", b"esto no es una imagen", content_type="image/png")
        c.save()
        self.assertEqual(self.client.get("/favicon.ico").status_code, 200)
        self.assertEqual(self.client.get("/og-image.png").status_code, 200)

    def test_manifest(self):
        r = self.client.get("/site.webmanifest")
        self.assertEqual(r.status_code, 200)
        datos = json.loads(r.content)
        self.assertEqual(datos["name"], "Complejo Deportivo JyA")
        self.assertEqual({i["sizes"] for i in datos["icons"]}, {"192x192", "512x512"})
        self.assertEqual(datos["display"], "standalone")

    def test_son_publicos_y_solo_get(self):
        self.assertEqual(self.client.post("/favicon.ico").status_code, 405)
