import os
import re
import shutil
import subprocess
import sys
import tempfile
from io import BytesIO

from django.contrib.auth import get_user_model
from django.core.cache import cache
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import TestCase, override_settings
from PIL import Image
from rest_framework.test import APIClient

from contenido.models import FotoGaleria, Pagina
from pagos import servicios as ps
from pagos.models import MetodoPagoConfig, Pago
from promociones.models import Promocion
from reservas import servicios
from reservas.models import Reserva
from reservas.tests import AHORA, LUNES, Base, dt

BACKEND = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def png(color="red"):
    buf = BytesIO()
    Image.new("RGB", (4, 4), color).save(buf, "PNG")
    return SimpleUploadedFile("mi comprobante secreto.png", buf.getvalue(), "image/png")


class LoginTests(TestCase):
    def setUp(self):
        cache.clear()
        get_user_model().objects.create_user("duenio", password="clave-larga-123", is_staff=True)
        self.c = APIClient()

    def login(self, usuario="duenio", clave="mala"):
        return self.c.post("/api/auth/login/", {"username": usuario, "password": clave}, format="json")

    def test_login_correcto_devuelve_tokens(self):
        r = self.login(clave="clave-larga-123")
        self.assertEqual(r.status_code, 200)
        self.assertEqual(set(r.json()), {"access", "refresh"})

    def test_contrasena_mala_da_401_y_luego_se_frena(self):
        for _ in range(10):
            self.assertEqual(self.login().status_code, 401)
        self.assertEqual(self.login().status_code, 429)

    def test_frenado_no_deja_entrar_ni_con_la_clave_correcta(self):
        for _ in range(10):
            self.login()
        self.assertEqual(self.login(clave="clave-larga-123").status_code, 429)

    def test_otro_usuario_desde_la_misma_ip_no_queda_bloqueado(self):
        for _ in range(10):
            self.login()
        self.assertEqual(self.login(usuario="otro").status_code, 401)

    def test_desde_otra_ip_el_duenio_puede_entrar(self):
        for _ in range(10):
            self.login()
        r = self.c.post("/api/auth/login/", {"username": "duenio", "password": "clave-larga-123"}, format="json", REMOTE_ADDR="10.9.9.9")
        self.assertEqual(r.status_code, 200)

    def test_tope_por_ip_aunque_cambie_de_usuario(self):
        for i in range(60):
            self.assertEqual(self.login(usuario=f"u{i}").status_code, 401)
        self.assertEqual(self.login(usuario="u-nuevo").status_code, 429)

    def test_renovar_sesion_entrega_un_token_nuevo(self):
        tokens = self.login(clave="clave-larga-123").json()
        r = self.c.post("/api/auth/refresh/", {"refresh": tokens["refresh"]}, format="json")
        self.assertEqual(r.status_code, 200)
        self.assertIn("refresh", r.json())
        self.assertNotEqual(r.json()["refresh"], tokens["refresh"])


class ConfiguracionDeProduccionTests(TestCase):
    """Arranca Python con el entorno de producción para comprobar que se niega a usar claves débiles."""

    def arrancar(self, **entorno):
        env = {k: v for k, v in os.environ.items() if not k.startswith("DJANGO_")}
        env.update({"DJANGO_SETTINGS_MODULE": "config.settings", **entorno})
        return subprocess.run(
            [sys.executable, "-c", "import config.settings as s; print('OK', s.DEBUG, getattr(s, 'SECURE_SSL_REDIRECT', False), s.ENABLE_DJANGO_ADMIN)"],
            cwd=BACKEND, env=env, capture_output=True, text=True,
        )

    def test_rechaza_clave_debil(self):
        r = self.arrancar(DJANGO_DEBUG="0", DJANGO_SECRET_KEY="dev-insecure-key", DJANGO_ALLOWED_HOSTS="x.com")
        self.assertNotEqual(r.returncode, 0)
        self.assertIn("DJANGO_SECRET_KEY es insegura", r.stderr)

    def test_rechaza_clave_corta(self):
        r = self.arrancar(DJANGO_DEBUG="0", DJANGO_SECRET_KEY="a" * 30, DJANGO_ALLOWED_HOSTS="x.com")
        self.assertNotEqual(r.returncode, 0)

    def test_exige_hosts_permitidos(self):
        r = self.arrancar(DJANGO_DEBUG="0", DJANGO_SECRET_KEY="k" * 60)
        self.assertNotEqual(r.returncode, 0)
        self.assertIn("DJANGO_ALLOWED_HOSTS", r.stderr)

    def test_produccion_valida_activa_https_y_apaga_el_panel_de_django(self):
        r = self.arrancar(DJANGO_DEBUG="0", DJANGO_SECRET_KEY="k" * 60, DJANGO_ALLOWED_HOSTS="x.com")
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertEqual(r.stdout.strip(), "OK False True False")

    def test_desarrollo_no_exige_nada(self):
        r = self.arrancar(DJANGO_DEBUG="1")
        self.assertEqual(r.stdout.strip(), "OK True False True")


class ReservasRetenidasTests(Base):
    def setUp(self):
        super().setUp()
        cache.clear()

    @override_settings(MAX_RETENCIONES_POR_CLIENTE=2)
    def test_un_celular_no_puede_acaparar_horarios(self):
        self.publica(10)
        self.publica(12)
        with self.assertRaises(servicios.DemasiadasRetenciones):
            self.publica(14)
        self.assertEqual(Reserva.objects.count(), 2)

    @override_settings(MAX_RETENCIONES_POR_CLIENTE=1)
    def test_otro_celular_no_se_ve_afectado(self):
        self.publica(10)
        otro = {"nombre": "Otra", "telefono": "70099999"}
        servicios.crear_reserva_publica(self.cancha, dt(LUNES, 12), 60, otro, "qr", ahora=AHORA)

    @override_settings(MAX_RETENCIONES_POR_CLIENTE=1)
    def test_al_pagar_o_vencer_deja_de_contar(self):
        r = self.publica(10)
        ps.aprobar_reserva(ps.reportar_pago(r, ahora=AHORA), ahora=AHORA)   # ya confirmada: no es una retención
        self.publica(12)
        # y una retención vencida tampoco cuenta
        despues = AHORA + servicios.timedelta(minutes=40)
        self.publica(14, ahora=despues)

    @override_settings(MAX_RETENCIONES_POR_CLIENTE=1)
    def test_por_la_api_responde_400_con_mensaje_claro(self):
        web = APIClient()
        cuerpo = {"cancha": self.cancha.id, "inicio": "2099-01-05T10:00:00-04:00", "duracion": 60, "nombre": "Ana", "telefono": "70011223", "metodo_pago": "qr"}
        self.assertEqual(web.post("/api/public/reservas/", cuerpo, format="json").status_code, 201)
        r = web.post("/api/public/reservas/", {**cuerpo, "inicio": "2099-01-05T12:00:00-04:00"}, format="json")
        self.assertEqual(r.status_code, 400)
        self.assertIn("esperando pago", r.json()["detail"])


class ArchivosSubidosTests(Base):
    def setUp(self):
        super().setUp()
        self.tmp = tempfile.mkdtemp()
        self.addCleanup(shutil.rmtree, self.tmp, True)
        self.ov = override_settings(MEDIA_ROOT=self.tmp)
        self.ov.enable()
        self.addCleanup(self.ov.disable)
        self.admin = APIClient()
        self.admin.force_authenticate(get_user_model().objects.create_user("admin", password="x", is_staff=True))

    def reserva_pendiente(self):
        return servicios.crear_reserva_manual(self.cancha, dt(LUNES, 18), 60, self.cliente, ahora=AHORA)

    def test_el_comprobante_se_guarda_con_nombre_aleatorio(self):
        r = servicios.crear_reserva_publica(self.cancha, dt(LUNES, 18), 60, self.datos, "qr", ahora=AHORA)
        r = ps.reportar_pago(r, ahora=AHORA)
        resp = self.admin.post(f"/api/reservas/{r.id}/aprobar/", {"comprobante": png()}, format="multipart")
        self.assertEqual(resp.status_code, 200, resp.content)
        nombre = Pago.objects.get().comprobante.name
        self.assertRegex(nombre, r"^comprobantes/[0-9a-f]{32}\.png$")
        self.assertNotIn("secreto", nombre)

    def test_comprobante_demasiado_pesado(self):
        r = servicios.crear_reserva_publica(self.cancha, dt(LUNES, 18), 60, self.datos, "qr", ahora=AHORA)
        r = ps.reportar_pago(r, ahora=AHORA)
        with override_settings(MAX_IMAGEN_MB=0):
            resp = self.admin.post(f"/api/reservas/{r.id}/aprobar/", {"comprobante": png()}, format="multipart")
        self.assertEqual(resp.status_code, 400)
        self.assertEqual(Pago.objects.count(), 0)
        r.refresh_from_db()
        self.assertEqual(r.estado, Reserva.Estado.PAGO_REPORTADO)

    def test_qr_con_nombre_aleatorio_y_limite(self):
        qr = MetodoPagoConfig.asegurar().get(tipo="qr")
        ok = self.admin.patch(f"/api/metodos-pago/{qr.id}/", {"imagen_qr": png()}, format="multipart")
        self.assertEqual(ok.status_code, 200, ok.content)
        qr.refresh_from_db()
        self.assertRegex(qr.imagen_qr.name, r"^pagos/[0-9a-f]{32}\.png$")
        with override_settings(MAX_IMAGEN_MB=0):
            self.assertEqual(self.admin.patch(f"/api/metodos-pago/{qr.id}/", {"imagen_qr": png()}, format="multipart").status_code, 400)

    def test_foto_de_galeria_y_banner_con_limite(self):
        r = self.admin.post("/api/galeria/", {"imagen": png()}, format="multipart")
        self.assertRegex(FotoGaleria.objects.get().imagen.name, r"^galeria/[0-9a-f]{32}\.png$")
        promo = Promocion.objects.create(nombre="P", tipo="monto", valor=5)
        with override_settings(MAX_IMAGEN_MB=0):
            b = self.admin.post(f"/api/promociones/{promo.id}/banner/", {"imagen": png()}, format="multipart")
            self.assertEqual(b.status_code, 400)
        ok = self.admin.post(f"/api/promociones/{promo.id}/banner/", {"imagen": png()}, format="multipart")
        self.assertEqual(ok.status_code, 200)

    def test_un_archivo_que_no_es_imagen_se_rechaza_aunque_se_llame_png(self):
        falso = SimpleUploadedFile("x.png", b"<?php echo 1; ?>", "image/png")
        self.assertEqual(self.admin.post("/api/galeria/", {"imagen": falso}, format="multipart").status_code, 400)
        self.assertEqual(os.listdir(self.tmp), [])


class SeoTests(TestCase):
    def setUp(self):
        self.c = APIClient()

    @override_settings(SITE_URL="https://canchas.example.com")
    def test_robots(self):
        r = self.c.get("/robots.txt")
        self.assertEqual(r.status_code, 200)
        self.assertIn("text/plain", r["Content-Type"])
        t = r.content.decode()
        self.assertIn("Disallow: /admin", t)
        self.assertIn("Disallow: /api/", t)
        self.assertIn("Disallow: /mi-reserva", t)
        self.assertIn("Sitemap: https://canchas.example.com/sitemap.xml", t)

    @override_settings(SITE_URL="https://canchas.example.com")
    def test_sitemap_con_paginas_visibles(self):
        Pagina.objects.create(titulo="Normas", slug="normas", visible=True)
        Pagina.objects.create(titulo="Borrador", slug="borrador", visible=False)
        r = self.c.get("/sitemap.xml")
        self.assertEqual(r.status_code, 200)
        self.assertIn("application/xml", r["Content-Type"])
        xml = r.content.decode()
        self.assertIn("<loc>https://canchas.example.com/</loc>", xml)
        self.assertIn("<loc>https://canchas.example.com/canchas</loc>", xml)
        self.assertIn("<loc>https://canchas.example.com/p/normas</loc>", xml)
        self.assertNotIn("borrador", xml)
        self.assertNotIn("/galeria", xml)       # sin fotos no se lista
        self.assertNotIn("/admin", xml)
        self.assertNotIn("/mi-reserva", xml)

    def test_sitemap_es_xml_bien_formado(self):
        from xml.etree import ElementTree
        Pagina.objects.create(titulo="A & B", slug="a-b")
        raiz = ElementTree.fromstring(self.c.get("/sitemap.xml").content)
        self.assertTrue(raiz.tag.endswith("urlset"))
        self.assertGreaterEqual(len(raiz), 5)

    def test_galeria_aparece_cuando_hay_fotos(self):
        tmp = tempfile.mkdtemp()
        self.addCleanup(shutil.rmtree, tmp, True)
        with override_settings(MEDIA_ROOT=tmp):
            FotoGaleria.objects.create(imagen=png(), visible=True)
        self.assertIn("/galeria", self.c.get("/sitemap.xml").content.decode())

    def test_el_panel_de_django_esta_activo_solo_si_se_habilita(self):
        # En las pruebas corre con el entorno de desarrollo: activo. En producción (ver arriba) queda apagado.
        self.assertIn(self.c.get("/django-admin/").status_code, (200, 302))
