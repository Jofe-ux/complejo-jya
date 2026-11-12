from django.contrib.auth import get_user_model
from rest_framework.test import APIClient, APITestCase

from core.models import ConfiguracionComplejo

ENLACE = "https://maps.app.goo.gl/AbC123xyz"


class UbicacionTests(APITestCase):
    def setUp(self):
        self.admin = APIClient()
        self.admin.force_authenticate(get_user_model().objects.create_user("adm", password="x", is_staff=True))

    def publico(self):
        return self.client.get("/api/public/complejo/").json()

    def test_el_sitio_muestra_la_direccion_escrita_y_abre_el_enlace_exacto(self):
        r = self.admin.patch("/api/configuracion/", {"direccion": "Av. Banzer #123", "ubicacion_url": ENLACE}, format="json")
        self.assertEqual(r.status_code, 200, r.content)
        p = self.publico()
        self.assertEqual(p["direccion"], "Av. Banzer #123")   # el texto que se ve
        self.assertEqual(p["mapa_url"], ENLACE)                 # a dónde lleva «Ver en el mapa»

    def test_sin_enlace_se_busca_por_la_direccion(self):
        self.admin.patch("/api/configuracion/", {"direccion": "Av. Banzer #123", "ubicacion_url": ""}, format="json")
        mapa = self.publico()["mapa_url"]
        self.assertTrue(mapa.startswith("https://www.google.com/maps/search/"))
        self.assertIn("Banzer", mapa)

    def test_sin_direccion_ni_enlace_no_hay_mapa(self):
        self.admin.patch("/api/configuracion/", {"direccion": "", "ubicacion_url": ""}, format="json")
        self.assertIsNone(self.publico()["mapa_url"])

    def test_el_enlace_puede_existir_sin_direccion(self):
        self.admin.patch("/api/configuracion/", {"direccion": "", "ubicacion_url": ENLACE}, format="json")
        self.assertEqual(self.publico()["mapa_url"], ENLACE)

    def test_enlaces_peligrosos_o_invalidos_se_rechazan(self):
        for malo in ("javascript:alert(1)", "ftp://x.com/mapa", "no es un enlace", "data:text/html,hola"):
            r = self.admin.patch("/api/configuracion/", {"ubicacion_url": malo}, format="json")
            self.assertEqual(r.status_code, 400, malo)
        self.assertEqual(ConfiguracionComplejo.obtener().ubicacion_url, "")

    def test_se_puede_borrar_el_enlace(self):
        self.admin.patch("/api/configuracion/", {"ubicacion_url": ENLACE}, format="json")
        r = self.admin.patch("/api/configuracion/", {"ubicacion_url": ""}, format="json")
        self.assertEqual(r.status_code, 200)
        self.assertEqual(ConfiguracionComplejo.obtener().ubicacion_url, "")
