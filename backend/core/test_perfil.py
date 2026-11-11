import io
import shutil
import tempfile

from django.contrib.auth import get_user_model
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import override_settings
from PIL import Image
from rest_framework.test import APITestCase

MEDIA = tempfile.mkdtemp()
CLAVE = "UnaClaveLarga#2026"


def imagen(nombre="f.png"):
    buf = io.BytesIO()
    Image.new("RGB", (8, 8), "blue").save(buf, "PNG")
    return SimpleUploadedFile(nombre, buf.getvalue(), content_type="image/png")


@override_settings(MEDIA_ROOT=MEDIA)
class PerfilTests(APITestCase):
    @classmethod
    def tearDownClass(cls):
        super().tearDownClass()
        shutil.rmtree(MEDIA, ignore_errors=True)

    def setUp(self):
        U = get_user_model()
        self.user = U.objects.create_user("jose", password=CLAVE, is_staff=True, first_name="José")
        self.otro = U.objects.create_user("maria", password=CLAVE, is_staff=True)
        self.client.force_authenticate(self.user)

    def test_ver_perfil(self):
        d = self.client.get("/api/auth/me/").json()
        self.assertEqual((d["username"], d["nombre"], d["foto"]), ("jose", "José", None))

    def test_cambiar_datos(self):
        r = self.client.patch(
            "/api/auth/me/", {"first_name": "José", "last_name": "Méndez", "email": "j@x.com", "username": "jmendez"}, format="json",
        )
        self.assertEqual(r.status_code, 200, r.content)
        self.assertEqual(r.json()["nombre"], "José Méndez")
        self.user.refresh_from_db()
        self.assertEqual((self.user.username, self.user.email), ("jmendez", "j@x.com"))

    def test_usuario_repetido_o_con_espacios(self):
        self.assertEqual(self.client.patch("/api/auth/me/", {"username": "MARIA"}, format="json").status_code, 400)
        self.assertEqual(self.client.patch("/api/auth/me/", {"username": "con espacio"}, format="json").status_code, 400)
        self.assertEqual(self.client.patch("/api/auth/me/", {"username": "jose"}, format="json").status_code, 200)

    def test_subir_y_quitar_foto(self):
        r = self.client.patch("/api/auth/me/", {"foto": imagen()}, format="multipart")
        self.assertEqual(r.status_code, 200, r.content)
        self.assertTrue(r.json()["foto"])
        r = self.client.patch("/api/auth/me/", {"quitar_foto": True}, format="json")
        self.assertEqual(r.status_code, 200, r.content)
        self.assertIsNone(r.json()["foto"])

    def test_cambiar_password(self):
        nueva = "OtraClaveSegura#99"
        r = self.client.post("/api/auth/password/", {"actual": "mala", "nueva": nueva}, format="json")
        self.assertEqual(r.status_code, 400)
        r = self.client.post("/api/auth/password/", {"actual": CLAVE, "nueva": "corta"}, format="json")
        self.assertEqual(r.status_code, 400)
        r = self.client.post("/api/auth/password/", {"actual": CLAVE, "nueva": CLAVE}, format="json")
        self.assertEqual(r.status_code, 400)
        r = self.client.post("/api/auth/password/", {"actual": CLAVE, "nueva": nueva}, format="json")
        self.assertEqual(r.status_code, 200, r.content)
        self.user.refresh_from_db()
        self.assertTrue(self.user.check_password(nueva))

    def test_requiere_sesion(self):
        self.client.force_authenticate(None)
        self.assertEqual(self.client.get("/api/auth/me/").status_code, 401)
        self.assertEqual(self.client.post("/api/auth/password/", {}, format="json").status_code, 401)
