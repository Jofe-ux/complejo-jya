from datetime import date, timedelta

from django.contrib.auth import get_user_model
from django.test import TestCase
from rest_framework.test import APIClient

from .models import Alumno, Categoria, ConfiguracionEscuela, PagoEscuela, Tarifa, edad_en, sumar_meses


class Base(TestCase):
    def setUp(self):
        self.admin = APIClient()
        self.admin.force_authenticate(get_user_model().objects.create_user("admin", password="x", is_staff=True))
        self.web = APIClient()
        self.sub10 = Categoria.objects.create(nombre="Sub-10", edad_min=8, edad_max=10, horario="Mar y jue 16:00")
        self.sub12 = Categoria.objects.create(nombre="Sub-12", edad_min=11, edad_max=12)

    def nacido_hace(self, anios):
        hoy = date.today()
        return date(hoy.year - anios, hoy.month, 1) - timedelta(days=1)

    def alumno(self, **kw):
        datos = dict(nombres="Luis", apellidos="Pérez", fecha_nacimiento=self.nacido_hace(9), categoria=self.sub10,
                     tutor_nombre="Ana Pérez", tutor_telefono="71234567")
        datos.update(kw)
        return Alumno.objects.create(**datos)


class FechasTests(TestCase):
    def test_edad_y_meses(self):
        self.assertEqual(edad_en(date(2016, 5, 10), date(2026, 5, 9)), 9)
        self.assertEqual(edad_en(date(2016, 5, 10), date(2026, 5, 10)), 10)
        self.assertEqual(sumar_meses(date(2026, 1, 31), 1), date(2026, 2, 28))
        self.assertEqual(PagoEscuela.periodo("mensual", date(2026, 3, 15)), date(2026, 4, 14))
        self.assertEqual(PagoEscuela.periodo("anual", date(2026, 3, 15)), date(2027, 3, 14))
        self.assertEqual(PagoEscuela.periodo("diario", date(2026, 3, 15)), date(2026, 3, 15))


class AlumnosTests(Base):
    def test_requiere_administrador(self):
        self.assertEqual(self.web.get("/api/escuela/alumnos/").status_code in (401, 403), True)

    def test_crear_alumno_normaliza_telefono_y_sugiere_categoria(self):
        r = self.admin.post("/api/escuela/alumnos/", {
            "nombres": "Mateo", "apellidos": "Rojas", "fecha_nacimiento": str(self.nacido_hace(11)),
            "tutor_nombre": "Rosa", "tutor_telefono": "7 123 4567",
        }, format="json")
        self.assertEqual(r.status_code, 201, r.content)
        self.assertEqual(r.json()["categoria_sugerida"], self.sub12.pk)
        self.assertEqual(Alumno.objects.get().tutor_telefono, "59171234567")
        self.assertEqual(r.json()["estado_pago"], "sin_pagos")

    def test_rechaza_fecha_futura_y_telefono_corto(self):
        r = self.admin.post("/api/escuela/alumnos/", {
            "nombres": "X", "fecha_nacimiento": str(date.today() + timedelta(days=1)), "tutor_nombre": "Y", "tutor_telefono": "12",
        }, format="json")
        self.assertEqual(r.status_code, 400)
        self.assertIn("fecha_nacimiento", r.json())
        self.assertIn("tutor_telefono", r.json())

    def test_filtra_por_categoria_texto_y_pago(self):
        a = self.alumno()
        b = self.alumno(nombres="Pedro", categoria=self.sub12, fecha_nacimiento=self.nacido_hace(11))
        sin = self.alumno(nombres="Juan", categoria=None)
        PagoEscuela.objects.create(alumno=a, modalidad="mensual", monto=100, desde=date.today(), hasta=date.today() + timedelta(days=29))
        PagoEscuela.objects.create(alumno=b, modalidad="mensual", monto=100, desde=date.today() - timedelta(days=60), hasta=date.today() - timedelta(days=30))

        def ids(q):
            return {x["id"] for x in self.admin.get(f"/api/escuela/alumnos/?{q}").json()}

        self.assertEqual(ids(f"categoria={self.sub10.pk}"), {a.pk})
        self.assertEqual(ids("categoria=sin"), {sin.pk})
        self.assertEqual(ids("q=pedro"), {b.pk})
        self.assertEqual(ids("pago=al_dia"), {a.pk})
        self.assertEqual(ids("pago=vencido"), {b.pk})
        self.assertEqual(ids("pago=sin_pagos"), {sin.pk})

    def test_inactivos_se_ocultan_por_defecto(self):
        a = self.alumno(activo=False)
        self.assertEqual(self.admin.get("/api/escuela/alumnos/").json(), [])
        self.assertEqual([x["id"] for x in self.admin.get("/api/escuela/alumnos/?activo=0").json()], [a.pk])


class PagosTests(Base):
    def pagar(self, alumno, **kw):
        datos = {"alumno": alumno.pk, "modalidad": "mensual"}
        datos.update(kw)
        return self.admin.post("/api/escuela/pagos/", datos, format="json")

    def test_pago_mensual_usa_la_tarifa_y_calcula_el_periodo(self):
        Tarifa.objects.create(modalidad="mensual", monto=120)
        a = self.alumno()
        r = self.pagar(a)
        self.assertEqual(r.status_code, 201, r.content)
        self.assertEqual(r.json()["monto"], "120.00")
        self.assertEqual(date.fromisoformat(r.json()["desde"]), date.today())
        self.assertEqual(date.fromisoformat(r.json()["hasta"]), sumar_meses(date.today(), 1) - timedelta(days=1))
        self.assertEqual(self.admin.get(f"/api/escuela/alumnos/{a.pk}/").json()["estado_pago"], "al_dia")

    def test_tarifa_de_la_categoria_gana_a_la_general(self):
        Tarifa.objects.create(modalidad="mensual", monto=120)
        Tarifa.objects.create(modalidad="mensual", monto=90, categoria=self.sub10)
        r = self.pagar(self.alumno())
        self.assertEqual(r.json()["monto"], "90.00")

    def test_sin_tarifa_exige_monto(self):
        r = self.pagar(self.alumno())
        self.assertEqual(r.status_code, 400)
        self.assertIn("monto", r.json())

    def test_segundo_pago_continua_donde_termino_el_primero(self):
        a = self.alumno()
        p1 = self.pagar(a, monto="100").json()
        p2 = self.pagar(a, monto="100").json()
        self.assertEqual(date.fromisoformat(p2["desde"]), date.fromisoformat(p1["hasta"]) + timedelta(days=1))

    def test_pago_diario_cubre_solo_ese_dia(self):
        r = self.pagar(self.alumno(), modalidad="diario", monto="15").json()
        self.assertEqual(r["desde"], r["hasta"])

    def test_pago_anual(self):
        r = self.pagar(self.alumno(), modalidad="anual", monto="1000").json()
        self.assertEqual(date.fromisoformat(r["hasta"]), sumar_meses(date.today(), 12) - timedelta(days=1))

    def test_monto_cero_o_negativo_se_rechaza(self):
        self.assertEqual(self.pagar(self.alumno(), monto="0").status_code, 400)
        self.assertEqual(self.pagar(self.alumno(), monto="-5").status_code, 400)

    def test_un_pago_no_se_edita_pero_si_se_elimina(self):
        a = self.alumno()
        pid = self.pagar(a, monto="100").json()["id"]
        self.assertEqual(self.admin.patch(f"/api/escuela/pagos/{pid}/", {"monto": "1"}, format="json").status_code, 405)
        self.assertEqual(self.admin.delete(f"/api/escuela/pagos/{pid}/").status_code, 204)
        self.assertEqual(self.admin.get(f"/api/escuela/alumnos/{a.pk}/").json()["estado_pago"], "sin_pagos")

    def test_registra_quien_cobro(self):
        pid = self.pagar(self.alumno(), monto="100").json()["registrado_por"]
        self.assertEqual(pid, "admin")


class CategoriasYTarifasTests(Base):
    def test_edades_incoherentes(self):
        r = self.admin.post("/api/escuela/categorias/", {"nombre": "X", "edad_min": 10, "edad_max": 8}, format="json")
        self.assertEqual(r.status_code, 400)

    def test_cuenta_alumnos_activos(self):
        self.alumno()
        self.alumno(activo=False)
        c = next(x for x in self.admin.get("/api/escuela/categorias/").json() if x["id"] == self.sub10.pk)
        self.assertEqual(c["alumnos"], 1)

    def test_borrar_categoria_deja_alumnos_sin_categoria(self):
        a = self.alumno()
        self.assertEqual(self.admin.delete(f"/api/escuela/categorias/{self.sub10.pk}/").status_code, 204)
        a.refresh_from_db()
        self.assertIsNone(a.categoria)

    def test_no_repite_tarifa_para_la_misma_modalidad_y_categoria(self):
        body = {"modalidad": "mensual", "categoria": self.sub10.pk, "monto": "100"}
        self.assertEqual(self.admin.post("/api/escuela/tarifas/", body, format="json").status_code, 201)
        self.assertEqual(self.admin.post("/api/escuela/tarifas/", body, format="json").status_code, 400)


class PublicoYResumenTests(Base):
    def test_oculta_la_escuela_hasta_activarla(self):
        self.assertEqual(self.web.get("/api/public/escuela/").json(), {"activa": False})

    def test_muestra_categorias_y_tarifas_visibles_sin_datos_de_alumnos(self):
        ConfiguracionEscuela.objects.create(activa=True, descripcion="Formamos campeones")
        Tarifa.objects.create(modalidad="mensual", monto=100, detalle="Incluye polera")
        Tarifa.objects.create(modalidad="anual", monto=900, visible=False)
        self.alumno()
        j = self.web.get("/api/public/escuela/").json()
        self.assertTrue(j["activa"])
        self.assertEqual([t["modalidad"] for t in j["tarifas"]], ["mensual"])
        self.assertEqual({c["nombre"] for c in j["categorias"]}, {"Sub-10", "Sub-12"})
        self.assertNotIn("Pérez", str(j))
        self.assertNotIn("alumnos", j)

    def test_resumen(self):
        a = self.alumno()
        self.alumno(nombres="Otro", categoria=None)
        PagoEscuela.objects.create(alumno=a, modalidad="mensual", monto=100, desde=date.today(), hasta=date.today() + timedelta(days=29))
        r = self.admin.get("/api/escuela/resumen/").json()
        self.assertEqual((r["alumnos_activos"], r["al_dia"], r["sin_pagos"], r["sin_categoria"]), (2, 1, 1, 1))
        self.assertEqual(r["ingresos_mes"], "100.00")


class OrdenTests(Base):
    def test_las_categorias_salen_en_el_orden_definido(self):
        Categoria.objects.all().delete()
        for i, n in enumerate(["Sub-14", "Sub-6", "Sub-10"]):
            Categoria.objects.create(nombre=n, edad_min=6 + i, edad_max=8 + i, orden=[2, 0, 1][i])
        self.assertEqual([c["nombre"] for c in self.admin.get("/api/escuela/categorias/").json()], ["Sub-6", "Sub-10", "Sub-14"])
        self.assertEqual([c["nombre"] for c in self.admin.get("/api/escuela/resumen/").json()["por_categoria"]], ["Sub-6", "Sub-10", "Sub-14"])


class ListasSinPaginarTests(Base):
    def test_las_listas_del_panel_son_arreglos_simples(self):
        a = self.alumno()
        PagoEscuela.objects.create(alumno=a, modalidad="mensual", monto=100, desde=date.today(), hasta=date.today() + timedelta(days=29))
        for url in ("pagos", "alumnos", "categorias", "tarifas"):
            self.assertIsInstance(self.admin.get(f"/api/escuela/{url}/").json(), list, url)
        mes = date.today().strftime("%Y-%m")
        self.assertEqual(len(self.admin.get(f"/api/escuela/pagos/?mes={mes}").json()), 1)
