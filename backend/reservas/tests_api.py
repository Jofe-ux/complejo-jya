from datetime import time

from django.contrib.auth import get_user_model
from rest_framework.test import APIClient

from canchas.models import Cancha, Tarifa

from .models import Reserva
from .tests import AHORA, LUNES, Base


class ApiAdminTests(Base):
    def setUp(self):
        super().setUp()
        self.user = get_user_model().objects.create_user("admin", password="x", is_staff=True)
        self.api = APIClient()
        self.api.force_authenticate(self.user)
        # Fechas futuras reales para que pase la validación de "horario pasado".
        self.inicio = "2099-01-05T18:00:00-04:00"

    def manual(self, **extra):
        data = {
            "cancha": self.cancha.id, "inicio": self.inicio, "duracion": 60,
            "nombre": "María", "telefono": "76543210", "origen": "whatsapp",
        }
        data.update(extra)
        return self.api.post("/api/reservas/manual/", data, format="json")

    def test_requiere_ser_administrador(self):
        anon = APIClient()
        for ruta in ("/api/reservas/", "/api/canchas/", "/api/clientes/", "/api/calendario/?fecha=2099-01-05"):
            self.assertEqual(anon.get(ruta).status_code, 401, ruta)
        no_staff = APIClient()
        no_staff.force_authenticate(get_user_model().objects.create_user("x", password="x"))
        self.assertEqual(no_staff.get("/api/reservas/").status_code, 403)

    def test_login_y_me(self):
        r = APIClient().post("/api/auth/login/", {"username": "admin", "password": "x"}, format="json")
        self.assertEqual(r.status_code, 200)
        c = APIClient()
        c.credentials(HTTP_AUTHORIZATION="Bearer " + r.json()["access"])
        self.assertEqual(c.get("/api/auth/me/").json()["username"], "admin")

    def test_refrescar_sesion_de_usuario_eliminado_da_401(self):
        tokens = APIClient().post("/api/auth/login/", {"username": "admin", "password": "x"}, format="json").json()
        ok = APIClient().post("/api/auth/refresh/", {"refresh": tokens["refresh"]}, format="json")
        self.assertEqual(ok.status_code, 200)
        self.user.delete()
        r = APIClient().post("/api/auth/refresh/", {"refresh": tokens["refresh"]}, format="json")
        self.assertEqual(r.status_code, 401)

    def test_reserva_manual_crea_cliente_y_confirma(self):
        r = self.manual()
        self.assertEqual(r.status_code, 201, r.content)
        body = r.json()
        self.assertEqual(body["estado"], "confirmada")
        self.assertEqual(body["precio_total"], "120.00")
        self.assertEqual(body["cliente_telefono"], "59176543210")
        self.assertEqual(Reserva.objects.get(pk=body["id"]).creado_por, self.user)

    def test_reserva_manual_en_horario_ocupado_da_409(self):
        self.assertEqual(self.manual().status_code, 201)
        self.assertEqual(self.manual(nombre="Otro", telefono="70000000").status_code, 409)

    def test_reserva_manual_fuera_de_horario_da_400(self):
        r = self.manual(inicio="2099-01-05T06:00:00-04:00")
        self.assertEqual(r.status_code, 400)
        self.assertIn("detail", r.json())

    def test_reserva_manual_exige_datos_del_cliente(self):
        r = self.manual(nombre="", telefono="")
        self.assertEqual(r.status_code, 400)

    def test_cambios_de_estado(self):
        rid = self.manual().json()["id"]
        r = self.api.post(f"/api/reservas/{rid}/estado/", {"estado": "completada"}, format="json")
        self.assertEqual(r.json()["estado"], "completada")
        # una completada ya no se puede cancelar
        r = self.api.post(f"/api/reservas/{rid}/estado/", {"estado": "cancelada"}, format="json")
        self.assertEqual(r.status_code, 400)

    def test_cancelar_libera_horario(self):
        rid = self.manual().json()["id"]
        self.api.post(f"/api/reservas/{rid}/cancelar/", {}, format="json")
        self.assertEqual(self.manual(nombre="Otro", telefono="70000000").status_code, 201)

    def test_filtros_de_reservas(self):
        self.manual()
        self.assertEqual(self.api.get("/api/reservas/?q=María").json()["count"], 1)
        self.assertEqual(self.api.get("/api/reservas/?q=76543210").json()["count"], 1)
        self.assertEqual(self.api.get("/api/reservas/?estado=cancelada").json()["count"], 0)
        self.assertEqual(self.api.get("/api/reservas/?desde=2099-01-05&hasta=2099-01-05").json()["count"], 1)
        self.assertEqual(self.api.get("/api/reservas/?desde=2099-01-06").json()["count"], 0)

    def test_calendario_agrupa_por_cancha(self):
        self.manual()
        r = self.api.get("/api/calendario/?fecha=2099-01-05")
        self.assertEqual(r.status_code, 200)
        canchas = r.json()["canchas"]
        self.assertEqual(len(canchas), 1)
        self.assertEqual(len(canchas[0]["reservas"]), 1)
        self.assertIsNotNone(canchas[0]["ventana"])

    def test_calendario_fecha_invalida(self):
        self.assertEqual(self.api.get("/api/calendario/?fecha=x").status_code, 400)

    def test_resumen(self):
        r = self.api.get("/api/resumen/")
        self.assertEqual(r.status_code, 200)
        self.assertIn("por_verificar", r.json())

    def test_clientes_buscar_y_editar(self):
        self.manual()
        r = self.api.get("/api/clientes/?q=765")
        self.assertEqual(r.json()["count"], 1)
        self.assertEqual(r.json()["results"][0]["reservas_count"], 1)
        cid = r.json()["results"][0]["id"]
        r = self.api.patch(f"/api/clientes/{cid}/", {"email": "m@x.com"}, format="json")
        self.assertEqual(r.status_code, 200)
        # el celular no puede repetirse
        otro = self.api.post("/api/clientes/", {"nombre": "Otro", "telefono": "765-43210"}, format="json")
        self.assertEqual(otro.status_code, 400)

    def test_tarifas_que_se_solapan_se_rechazan(self):
        r = self.api.post("/api/tarifas/", {
            "cancha": self.cancha.id, "hora_inicio": "17:00", "hora_fin": "19:00", "precio_hora": "90",
        }, format="json")
        self.assertEqual(r.status_code, 400)

    def test_tarifa_de_dia_concreto_puede_solaparse_con_la_general(self):
        r = self.api.post("/api/tarifas/", {
            "cancha": self.cancha.id, "dia_semana": 5, "hora_inicio": "08:00", "hora_fin": "18:00",
            "precio_hora": "100",
        }, format="json")
        self.assertEqual(r.status_code, 201, r.content)

    def test_tarifa_con_fin_antes_del_inicio(self):
        Tarifa.objects.all().delete()
        r = self.api.post("/api/tarifas/", {
            "cancha": self.cancha.id, "hora_inicio": "18:00", "hora_fin": "10:00", "precio_hora": "90",
        }, format="json")
        self.assertEqual(r.status_code, 400)

    def test_no_se_elimina_cancha_con_reservas(self):
        self.manual()
        self.assertEqual(self.api.delete(f"/api/canchas/{self.cancha.id}/").status_code, 409)

    def test_crear_cancha_y_validar_duracion(self):
        ok = self.api.post("/api/canchas/", {"nombre": "Wally", "tipo": "wally"}, format="json")
        self.assertEqual(ok.status_code, 201, ok.content)
        mal = self.api.post(
            "/api/canchas/", {"nombre": "X", "duracion_minima": 60, "duracion_maxima": 30}, format="json"
        )
        self.assertEqual(mal.status_code, 400)

    def test_configuracion(self):
        r = self.api.patch("/api/configuracion/", {"adelanto_modo": "monto", "adelanto_valor": "40"}, format="json")
        self.assertEqual(r.status_code, 200)
        self.assertEqual(self.api.get("/api/configuracion/").json()["adelanto_valor"], "40.00")
        r = self.api.patch("/api/configuracion/", {"adelanto_modo": "porcentaje", "adelanto_valor": "150"}, format="json")
        self.assertEqual(r.status_code, 400)
