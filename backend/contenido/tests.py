import os
import shutil
import tempfile
from io import BytesIO
from unittest import mock

from django.contrib.auth import get_user_model
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import TestCase, override_settings
from PIL import Image
from rest_framework.test import APIClient

from .models import FotoGaleria, Pagina


def png(color="red", tam=(4, 4)):
    buf = BytesIO()
    Image.new("RGB", tam, color).save(buf, "PNG")
    return SimpleUploadedFile("foto.png", buf.getvalue(), "image/png")


class Base(TestCase):
    def setUp(self):
        self.admin = APIClient()
        self.admin.force_authenticate(get_user_model().objects.create_user("admin", password="x", is_staff=True))
        self.web = APIClient()


class PaginasTests(Base):
    def crear(self, **kw):
        datos = {"titulo": "Normas del complejo", "contenido": "## Reglas\n- Llega puntual"}
        datos.update(kw)
        return self.admin.post("/api/paginas/", datos, format="json")

    def test_la_direccion_se_genera_desde_el_titulo(self):
        r = self.crear(titulo="¡Torneo de Verano 2026!")
        self.assertEqual(r.status_code, 201, r.content)
        self.assertEqual(r.json()["slug"], "torneo-de-verano-2026")

    def test_direccion_propia_normalizada(self):
        self.assertEqual(self.crear(slug="Preguntas Frecuentes").json()["slug"], "preguntas-frecuentes")

    def test_direccion_repetida(self):
        self.crear()
        r = self.crear()
        self.assertEqual(r.status_code, 400)
        self.assertIn("slug", r.json())

    def test_titulo_sin_letras_ni_numeros(self):
        self.assertEqual(self.crear(titulo="¡¡¡").status_code, 400)

    def test_editar_sin_chocar_con_su_propia_direccion(self):
        pid = self.crear().json()["id"]
        r = self.admin.patch(f"/api/paginas/{pid}/", {"contenido": "nuevo texto"}, format="json")
        self.assertEqual((r.status_code, r.json()["slug"], r.json()["contenido"]), (200, "normas-del-complejo", "nuevo texto"))

    def test_solo_las_visibles_son_publicas(self):
        self.crear(titulo="Visible", en_menu=True)
        self.crear(titulo="Borrador", visible=False)
        lista = self.web.get("/api/public/paginas/").json()
        self.assertEqual(lista, [{"titulo": "Visible", "slug": "visible", "en_menu": True}])
        self.assertEqual(self.web.get("/api/public/paginas/borrador/").status_code, 404)
        self.assertEqual(self.web.get("/api/public/paginas/no-existe/").status_code, 404)

    def test_pagina_publica_devuelve_el_contenido(self):
        self.crear()
        r = self.web.get("/api/public/paginas/normas-del-complejo/").json()
        self.assertEqual((r["titulo"], r["contenido"]), ("Normas del complejo", "## Reglas\n- Llega puntual"))

    def test_el_orden_define_el_menu(self):
        self.crear(titulo="B", orden=2)
        self.crear(titulo="A", orden=1)
        self.assertEqual([p["titulo"] for p in self.web.get("/api/public/paginas/").json()], ["A", "B"])

    def test_el_html_se_guarda_tal_cual_para_que_el_sitio_lo_muestre_como_texto(self):
        self.crear(contenido="<script>alert(1)</script>")
        self.assertEqual(Pagina.objects.get().contenido, "<script>alert(1)</script>")

    def test_eliminar(self):
        pid = self.crear().json()["id"]
        self.assertEqual(self.admin.delete(f"/api/paginas/{pid}/").status_code, 204)

    def test_exige_administrador(self):
        self.assertEqual(self.web.get("/api/paginas/").status_code, 401)
        self.assertEqual(self.web.post("/api/paginas/", {"titulo": "x"}, format="json").status_code, 401)


class GaleriaTests(Base):
    def setUp(self):
        super().setUp()
        self.tmp = tempfile.mkdtemp()
        self.override = override_settings(MEDIA_ROOT=self.tmp)
        self.override.enable()
        self.addCleanup(shutil.rmtree, self.tmp, True)
        self.addCleanup(self.override.disable)

    def subir(self, **kw):
        return self.admin.post("/api/galeria/", {"imagen": png(), "pie": "Cancha de noche", **kw}, format="multipart")

    def test_subir_foto(self):
        r = self.subir()
        self.assertEqual(r.status_code, 201, r.content)
        self.assertEqual(r.json()["pie"], "Cancha de noche")
        self.assertTrue(os.listdir(os.path.join(self.tmp, "galeria")))

    def test_las_fotos_nuevas_van_al_final(self):
        ids = [self.subir(pie=f"f{i}").json()["id"] for i in range(3)]
        self.assertEqual([f.orden for f in FotoGaleria.objects.order_by("id")], [0, 1, 2])
        self.assertEqual(ids, [f.id for f in FotoGaleria.objects.order_by("orden")])

    def test_rechaza_archivos_que_no_son_imagen(self):
        falso = SimpleUploadedFile("x.png", b"esto no es una imagen", "image/png")
        self.assertEqual(self.admin.post("/api/galeria/", {"imagen": falso}, format="multipart").status_code, 400)
        self.assertEqual(FotoGaleria.objects.count(), 0)

    def test_rechaza_imagenes_demasiado_pesadas(self):
        with mock.patch("contenido.serializers.MAX_FOTO_MB", 0):
            r = self.subir()
        self.assertEqual(r.status_code, 400)
        self.assertIn("pesa demasiado", str(r.json()))

    def test_reordenar(self):
        a, b, c = (self.subir(pie=p).json()["id"] for p in "abc")
        r = self.admin.post("/api/galeria/ordenar/", {"ids": [c, a, b]}, format="json")
        self.assertEqual([f["pie"] for f in r.json()], ["c", "a", "b"])
        self.assertEqual([f["pie"] for f in self.web.get("/api/public/galeria/").json()], ["c", "a", "b"])

    def test_ordenar_valida_el_cuerpo(self):
        self.assertEqual(self.admin.post("/api/galeria/ordenar/", {"ids": "1,2"}, format="json").status_code, 400)
        self.assertEqual(self.admin.post("/api/galeria/ordenar/", {"ids": ["a"]}, format="json").status_code, 400)

    def test_ocultar_y_editar_descripcion(self):
        fid = self.subir().json()["id"]
        self.admin.patch(f"/api/galeria/{fid}/", {"visible": False}, format="json")
        self.assertEqual(self.web.get("/api/public/galeria/").json(), [])
        r = self.admin.patch(f"/api/galeria/{fid}/", {"pie": "Nuevo pie", "visible": True}, format="json")
        self.assertEqual(r.json()["pie"], "Nuevo pie")
        self.assertEqual(len(self.web.get("/api/public/galeria/").json()), 1)

    def test_galeria_publica_con_url_absoluta(self):
        self.subir()
        foto = self.web.get("/api/public/galeria/").json()[0]
        self.assertTrue(foto["imagen"].startswith("http"))
        self.assertEqual(set(foto), {"id", "imagen", "pie"})

    def test_eliminar_borra_el_archivo(self):
        fid = self.subir().json()["id"]
        carpeta = os.path.join(self.tmp, "galeria")
        self.assertEqual(len(os.listdir(carpeta)), 1)
        self.assertEqual(self.admin.delete(f"/api/galeria/{fid}/").status_code, 204)
        self.assertEqual(os.listdir(carpeta), [])

    def test_exige_administrador(self):
        self.assertEqual(self.web.get("/api/galeria/").status_code, 401)
        self.assertEqual(self.web.post("/api/galeria/", {"imagen": png()}, format="multipart").status_code, 401)
        self.assertEqual(self.web.post("/api/galeria/ordenar/", {"ids": []}, format="json").status_code, 401)
