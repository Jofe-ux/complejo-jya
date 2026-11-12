import io
import os
from io import StringIO
from unittest import mock

import cloudinary
from django.contrib.auth import get_user_model
from django.core.exceptions import ImproperlyConfigured
from django.core.files.base import ContentFile
from django.core.management import call_command
from django.test import SimpleTestCase, TestCase, override_settings
from PIL import Image

from config.entorno import base_de_datos, hosts, limpiar_cloudinary_url, origenes
from core.almacenamiento import CloudinaryStorage
from core.models import ConfiguracionComplejo
from reservas import servicios
from reservas.models import Reserva
from reservas.tests import Base

NEON = "postgresql://neondb_owner:p%40ss%2Fw0rd@ep-cool-123.us-east-1.aws.neon.tech/neondb?sslmode=require&channel_binding=require"


class BaseDeDatosTests(SimpleTestCase):
    def test_sin_url_usa_las_variables_de_docker_compose(self):
        c = base_de_datos({"POSTGRES_DB": "x", "POSTGRES_USER": "u", "POSTGRES_PASSWORD": "p", "POSTGRES_HOST": "db"})
        self.assertEqual((c["NAME"], c["USER"], c["PASSWORD"], c["HOST"], c["PORT"]), ("x", "u", "p", "db", "5432"))

    def test_url_de_neon(self):
        c = base_de_datos({"DATABASE_URL": NEON})
        self.assertEqual((c["NAME"], c["USER"], c["HOST"], c["PORT"]), ("neondb", "neondb_owner", "ep-cool-123.us-east-1.aws.neon.tech", "5432"))
        self.assertEqual(c["PASSWORD"], "p@ss/w0rd")                      # caracteres especiales decodificados
        self.assertEqual(c["OPTIONS"], {"sslmode": "require", "channel_binding": "require"})
        self.assertTrue(c["CONN_HEALTH_CHECKS"])
        self.assertNotIn("DISABLE_SERVER_SIDE_CURSORS", c)

    def test_url_con_pooler_desactiva_cursores_y_sentencias_preparadas(self):
        c = base_de_datos({"DATABASE_URL": NEON.replace("ep-cool-123", "ep-cool-123-pooler")})
        self.assertTrue(c["DISABLE_SERVER_SIDE_CURSORS"])
        self.assertIsNone(c["OPTIONS"]["prepare_threshold"])

    def test_url_invalida_da_un_error_claro(self):
        for mala in ("mysql://u:p@h/db", "esto no es una url", "postgresql://u:p@host", "postgresql:///db"):
            with self.assertRaises(ImproperlyConfigured, msg=mala):
                base_de_datos({"DATABASE_URL": mala})


class VariablesTolerantesTests(SimpleTestCase):
    """Un descuido al pegar las direcciones (barra final, https://) no debe impedir que el servidor arranque."""

    def test_origenes_sin_barra_ni_ruta(self):
        self.assertEqual(origenes("https://complejo-jya.vercel.app/"), ["https://complejo-jya.vercel.app"])
        self.assertEqual(origenes("https://a.com/ruta/x, https://b.com , https://a.com"), ["https://a.com", "https://b.com"])
        self.assertEqual(origenes("http://localhost:5173"), ["http://localhost:5173"])
        self.assertEqual(origenes(""), [])
        self.assertEqual(origenes(None), [])

    def test_hosts_sin_esquema_ni_barra(self):
        self.assertEqual(hosts("complejo-jya-api.onrender.com"), ["complejo-jya-api.onrender.com"])
        self.assertEqual(hosts("https://complejo-jya-api.onrender.com/"), ["complejo-jya-api.onrender.com"])
        self.assertEqual(hosts("a.com/algo, b.com,a.com"), ["a.com", "b.com"])
        self.assertEqual(hosts(None), [])


class CloudinaryUrlTests(SimpleTestCase):
    BUENA = "cloudinary://123456789012345:AbCdEfGh_ijklMNOP-qrst@mi-nube"

    def test_vacia_significa_sin_cloudinary(self):
        self.assertEqual(limpiar_cloudinary_url(None), "")
        self.assertEqual(limpiar_cloudinary_url("   "), "")

    def test_valida_se_deja_igual(self):
        self.assertEqual(limpiar_cloudinary_url(self.BUENA), self.BUENA)

    def test_corrige_los_descuidos_tipicos_al_copiarla(self):
        for sucia in (f"CLOUDINARY_URL={self.BUENA}", f' "{self.BUENA}" ', f"'{self.BUENA}'", f"{self.BUENA}\n",
                      f'CLOUDINARY_URL="{self.BUENA}"'):
            self.assertEqual(limpiar_cloudinary_url(sucia), self.BUENA, sucia)

    def test_invalida_da_error_claro_sin_mostrar_la_clave(self):
        for mala in ("cloudinary://<your_api_key>:<your_api_secret>@mi-nube", "https://cloudinary.com/x",
                     "cloudinary://solo-nube", "123456789012345:secreto@mi-nube", "cloudinary://123:abc mi-nube"):
            with self.assertRaises(ImproperlyConfigured, msg=mala) as cm:
                limpiar_cloudinary_url(mala)
            self.assertNotIn("secreto", str(cm.exception))


class CrearAdminTests(TestCase):
    def ejecutar(self, **env):
        base = {"ADMIN_USERNAME": "", "ADMIN_PASSWORD": "", "ADMIN_EMAIL": "", "ADMIN_REINICIAR": ""}
        out = StringIO()
        with mock.patch.dict(os.environ, {**base, **env}):
            call_command("crear_admin", stdout=out)
        return out.getvalue()

    def test_crea_el_administrador_con_acceso_al_panel(self):
        salida = self.ejecutar(ADMIN_USERNAME="root", ADMIN_PASSWORD="abc12345")
        u = get_user_model().objects.get(username="root")
        self.assertTrue(u.is_staff and u.is_superuser and u.check_password("abc12345"))
        self.assertIn("creado", salida)
        self.assertNotIn("abc12345", salida)            # la contraseña jamás sale en los registros
        self.assertIn("corta", salida)                  # y avisa de que conviene cambiarla

    def test_el_administrador_puede_iniciar_sesion_por_la_api(self):
        self.ejecutar(ADMIN_USERNAME="root", ADMIN_PASSWORD="abc12345")
        r = self.client.post("/api/auth/login/", {"username": "root", "password": "abc12345"}, content_type="application/json")
        self.assertEqual(r.status_code, 200, r.content)

    def test_no_pisa_la_contrasena_que_cambiaste_despues(self):
        self.ejecutar(ADMIN_USERNAME="root", ADMIN_PASSWORD="abc12345")
        u = get_user_model().objects.get(username="root")
        u.set_password("UnaClaveMuchoMasLarga#2026")
        u.save()
        salida = self.ejecutar(ADMIN_USERNAME="root", ADMIN_PASSWORD="abc12345")   # otro arranque del servidor
        u.refresh_from_db()
        self.assertTrue(u.check_password("UnaClaveMuchoMasLarga#2026"))
        self.assertIn("ya existe", salida)

    def test_reiniciar_la_contrasena_si_se_pide_expresamente(self):
        self.ejecutar(ADMIN_USERNAME="root", ADMIN_PASSWORD="abc12345")
        u = get_user_model().objects.get(username="root")
        u.set_password("otra"); u.is_active = False; u.save()
        self.ejecutar(ADMIN_USERNAME="root", ADMIN_PASSWORD="NuevaClaveSegura#99", ADMIN_REINICIAR="1")
        u.refresh_from_db()
        self.assertTrue(u.check_password("NuevaClaveSegura#99") and u.is_active and u.is_superuser)

    def test_sin_variables_no_crea_nada(self):
        salida = self.ejecutar()
        self.assertEqual(get_user_model().objects.count(), 0)
        self.assertIn("no se crea", salida)
        self.ejecutar(ADMIN_USERNAME="root")           # falta la contraseña
        self.assertEqual(get_user_model().objects.count(), 0)


class PingTests(TestCase):
    def test_ping_no_toca_la_base_de_datos(self):
        with self.assertNumQueries(0):
            r = self.client.get("/api/ping/")
        self.assertEqual((r.status_code, r.json()), (200, {"status": "ok"}))

    def test_health_si_comprueba_la_base(self):
        self.assertEqual(self.client.get("/api/health/").json()["database"], "ok")


def png_bytes():
    buf = io.BytesIO()
    Image.new("RGB", (40, 40), "green").save(buf, "PNG")
    return buf.getvalue()


@override_settings(STORAGES={
    "default": {"BACKEND": "core.almacenamiento.CloudinaryStorage"},
    "staticfiles": {"BACKEND": "django.contrib.staticfiles.storage.StaticFilesStorage"},
})
class CloudinaryTests(TestCase):
    def setUp(self):
        cloudinary.config(cloud_name="demo", api_key="k", api_secret="s")

    def test_subir_guarda_el_nombre_y_la_url_es_la_de_cloudinary(self):
        with mock.patch("cloudinary.uploader.upload", return_value={"public_id": "logo/abc123", "format": "png"}) as subir:
            c = ConfiguracionComplejo.obtener()
            c.logo.save("x.png", ContentFile(png_bytes()), save=True)
        c.refresh_from_db()
        self.assertEqual(c.logo.name, "logo/abc123.png")
        self.assertEqual(c.logo.url, "https://res.cloudinary.com/demo/image/upload/v1/logo/abc123.png")
        self.assertEqual(subir.call_args.kwargs["resource_type"], "image")
        self.assertFalse(subir.call_args.kwargs["unique_filename"])

    def test_quitar_la_imagen_la_borra_en_cloudinary(self):
        c = ConfiguracionComplejo.obtener()
        c.logo.name = "logo/abc123.png"
        c.save()
        with mock.patch("cloudinary.uploader.destroy") as borrar:
            c.logo.delete(save=True)
        borrar.assert_called_once()
        self.assertEqual(borrar.call_args.args[0], "logo/abc123")
        c.refresh_from_db()
        self.assertFalse(c.logo)

    def test_no_consulta_la_red_para_saber_si_existe(self):
        with mock.patch("urllib.request.urlopen") as red:
            self.assertFalse(CloudinaryStorage().exists("a/b.png"))
        red.assert_not_called()

    def test_el_icono_del_sitio_se_genera_desde_un_logo_guardado_en_cloudinary(self):
        c = ConfiguracionComplejo.obtener()
        c.logo.name = "logo/abc123.png"
        c.save()

        class Respuesta(io.BytesIO):
            def __enter__(self): return self
            def __exit__(self, *a): return False

        from django.core.cache import cache
        cache.clear()
        with mock.patch("urllib.request.urlopen", return_value=Respuesta(png_bytes())) as red:
            r = self.client.get("/icon-192.png")
        self.assertEqual(r.status_code, 200)
        self.assertTrue(red.call_args.args[0].startswith("https://res.cloudinary.com/demo/"))
        self.assertEqual(Image.open(io.BytesIO(r.content)).size, (192, 192))


class MantenimientoTests(Base):
    def test_las_retenciones_vencidas_se_liberan_sin_proceso_aparte(self):
        r = self.publica(14)                              # pendiente de pago, retención ya vencida en el reloj real
        self.assertEqual(r.estado, Reserva.Estado.PENDIENTE_PAGO)
        servicios._ultima_revision = 0.0
        servicios.completar_vencidas_si_toca()
        r.refresh_from_db()
        self.assertEqual(r.estado, Reserva.Estado.EXPIRADA)
