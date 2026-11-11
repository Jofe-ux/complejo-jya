import io
import shutil
import tempfile

from django.contrib.auth import get_user_model
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import override_settings
from PIL import Image
from rest_framework.test import APITestCase

from canchas.models import Cancha
from core.models import ConfiguracionComplejo
from pagos.models import MetodoPagoConfig

MEDIA = tempfile.mkdtemp()


def imagen(nombre="x.png"):
    buf = io.BytesIO()
    Image.new("RGB", (8, 8), "green").save(buf, "PNG")
    return SimpleUploadedFile(nombre, buf.getvalue(), content_type="image/png")


@override_settings(MEDIA_ROOT=MEDIA)
class QuitarImagenTests(APITestCase):
    @classmethod
    def tearDownClass(cls):
        super().tearDownClass()
        shutil.rmtree(MEDIA, ignore_errors=True)

    def setUp(self):
        self.client.force_authenticate(get_user_model().objects.create_user("adm", password="x", is_staff=True))

    def test_quitar_qr_de_un_metodo_de_pago(self):
        m = MetodoPagoConfig.asegurar().get(tipo="qr")
        r = self.client.patch(f"/api/metodos-pago/{m.id}/", {"imagen_qr": imagen()}, format="multipart")
        self.assertEqual(r.status_code, 200, r.content)
        m.refresh_from_db()
        self.assertTrue(m.imagen_qr)
        r = self.client.patch(f"/api/metodos-pago/{m.id}/", {"quitar_imagen_qr": True}, format="json")
        self.assertEqual(r.status_code, 200, r.content)
        m.refresh_from_db()
        self.assertFalse(m.imagen_qr)
        self.assertIsNone(r.json()["imagen_qr"])

    def test_quitar_logo(self):
        cfg = ConfiguracionComplejo.obtener()
        cfg.logo = imagen("logo.png")
        cfg.save()
        r = self.client.patch("/api/configuracion/", {"quitar_logo": True}, format="json")
        self.assertEqual(r.status_code, 200, r.content)
        cfg.refresh_from_db()
        self.assertFalse(cfg.logo)

    def test_quitar_foto_de_cancha_y_crear_cancha_sigue_funcionando(self):
        r = self.client.post("/api/canchas/", {"nombre": "Nueva", "tipo": "wally"}, format="json")
        self.assertEqual(r.status_code, 201, r.content)
        c = Cancha.objects.get(pk=r.json()["id"])
        c.foto = imagen("c.png")
        c.save()
        r = self.client.patch(f"/api/canchas/{c.id}/", {"quitar_foto": True}, format="json")
        self.assertEqual(r.status_code, 200, r.content)
        c.refresh_from_db()
        self.assertFalse(c.foto)

    def test_sin_la_marca_no_se_borra_nada(self):
        cfg = ConfiguracionComplejo.obtener()
        cfg.logo = imagen("logo.png")
        cfg.save()
        r = self.client.patch("/api/configuracion/", {"nombre": "Otro nombre"}, format="json")
        self.assertEqual(r.status_code, 200, r.content)
        cfg.refresh_from_db()
        self.assertTrue(cfg.logo)
