from datetime import timedelta
from decimal import Decimal

from django.contrib.auth import get_user_model
from django.core.cache import cache
from rest_framework.test import APIClient

from pagos import servicios as ps
from pagos.models import Pago

from . import cambios, servicios
from .models import EventoReserva, Reserva
from .tests import AHORA, LUNES, Base, dt


class CambiosBase(Base):
    def confirmada(self, h=18, m=0, dur=60, metodo="qr", fecha=LUNES):
        """Reserva web aprobada: 18:00-19:00 cuesta 120 y el adelanto (50 %) es 60."""
        r = self.publica(h, m, dur, metodo=metodo, fecha=fecha)
        if metodo != "efectivo":
            r = ps.reportar_pago(r, ahora=AHORA)
        return ps.aprobar_reserva(r, ahora=AHORA)

    def acciones(self, r):
        return list(EventoReserva.objects.filter(reserva=r).values_list("accion", flat=True))


class PoliticaTests(CambiosBase):
    def test_en_plazo_y_limite(self):
        r = self.confirmada()
        pol = cambios.politica(r, self.config, AHORA)
        self.assertTrue(pol["en_plazo"] and pol["puede_cancelar"] and pol["puede_reprogramar"])
        self.assertEqual(pol["reprogramaciones_restantes"], 1)
        self.assertEqual(pol["limite"], r.inicio - timedelta(hours=24))

    def test_justo_en_el_limite_aun_se_puede(self):
        r = self.confirmada()
        self.assertTrue(cambios.politica(r, self.config, r.inicio - timedelta(hours=24))["puede_cancelar"])
        self.assertFalse(cambios.politica(r, self.config, r.inicio - timedelta(hours=23, minutes=59))["puede_cancelar"])

    def test_el_plazo_es_configurable(self):
        r = self.confirmada()
        ahora = r.inicio - timedelta(hours=30)
        self.assertTrue(cambios.politica(r, self.config, ahora)["en_plazo"])
        self.config.cancelacion_horas_min = 48
        self.config.save()
        self.assertFalse(cambios.politica(r, self.config, ahora)["en_plazo"])

    def test_reserva_ya_jugada_no_se_puede_cancelar(self):
        r = self.confirmada()
        self.config.cancelacion_horas_min = 0
        self.assertFalse(cambios.politica(r, self.config, r.inicio + timedelta(minutes=1))["puede_cancelar"])


class CancelarClienteTests(CambiosBase):
    def test_cancelar_en_plazo_deja_devolucion_pendiente_y_libera_el_horario(self):
        r = self.confirmada()
        r = cambios.cancelar_por_cliente(r, ahora=AHORA)
        self.assertEqual((r.estado, r.reembolso), (Reserva.Estado.CANCELADA, Reserva.Reembolso.PENDIENTE))
        self.assertIn("cancelada_por_cliente", self.acciones(r))
        self.publica(18, metodo="qr")  # el horario quedó libre

    def test_fuera_de_plazo_no_cancela(self):
        r = self.confirmada()
        with self.assertRaises(cambios.FueraDePlazo):
            cambios.cancelar_por_cliente(r, ahora=r.inicio - timedelta(hours=5))
        r.refresh_from_db()
        self.assertEqual(r.estado, Reserva.Estado.CONFIRMADA)

    def test_pendiente_de_pago_se_cancela_siempre_y_no_genera_devolucion(self):
        r = self.publica(18)
        r = cambios.cancelar_por_cliente(r, ahora=r.inicio - timedelta(hours=1))
        self.assertEqual((r.estado, r.reembolso), (Reserva.Estado.CANCELADA, ""))

    def test_con_pago_reportado_debe_hablar_con_el_administrador(self):
        r = ps.reportar_pago(self.publica(18), ahora=AHORA)
        with self.assertRaises(ps.EstadoInvalido):
            cambios.cancelar_por_cliente(r, ahora=AHORA)

    def test_reserva_manual_sin_pagos_no_genera_devolucion(self):
        r = cambios.cancelar_por_cliente(self.manual(18), ahora=AHORA)
        self.assertEqual(r.reembolso, "")

    def test_no_se_cancela_dos_veces(self):
        r = cambios.cancelar_por_cliente(self.confirmada(), ahora=AHORA)
        with self.assertRaises(ps.EstadoInvalido):
            cambios.cancelar_por_cliente(r, ahora=AHORA)


class CancelarAdminTests(CambiosBase):
    def test_devolver_ahora_registra_el_reembolso(self):
        r = cambios.cancelar_por_admin(self.confirmada(), "ahora", metodo="qr", ahora=AHORA)
        self.assertEqual(r.reembolso, Reserva.Reembolso.COMPLETADO)
        pago = r.pagos.get(tipo="reembolso")
        self.assertEqual((pago.monto, pago.metodo), (Decimal("60.00"), "qr"))
        self.assertEqual(ps.totales(r)[0], Decimal("0.00"))

    def test_devolucion_pendiente_y_pagos_parciales(self):
        r = cambios.cancelar_por_admin(self.confirmada(), "pendiente", ahora=AHORA)
        self.assertEqual(r.reembolso, Reserva.Reembolso.PENDIENTE)
        r = cambios.devolver_adelanto(r, monto="20", metodo="efectivo", ahora=AHORA)
        self.assertEqual(r.reembolso, Reserva.Reembolso.PENDIENTE)  # faltan 40
        r = cambios.devolver_adelanto(r, monto="40", metodo="efectivo", ahora=AHORA)
        self.assertEqual(r.reembolso, Reserva.Reembolso.COMPLETADO)
        self.assertEqual(ps.totales(r)[0], Decimal("0.00"))

    def test_no_se_devuelve_mas_de_lo_pagado(self):
        r = cambios.cancelar_por_admin(self.confirmada(), "pendiente", ahora=AHORA)
        with self.assertRaises(cambios.DevolucionInvalida):
            cambios.devolver_adelanto(r, monto="61", metodo="efectivo", ahora=AHORA)
        self.assertEqual(Pago.objects.filter(tipo="reembolso").count(), 0)

    def test_retener_el_adelanto(self):
        r = cambios.cancelar_por_admin(self.confirmada(), "retener", motivo="No avisó", ahora=AHORA)
        self.assertEqual(r.reembolso, Reserva.Reembolso.RETENIDO)
        self.assertIn("No avisó", r.notas)
        with self.assertRaises(cambios.DevolucionInvalida):
            cambios.devolver_adelanto(r, ahora=AHORA)

    def test_el_admin_cancela_aunque_falten_pocas_horas(self):
        r = self.confirmada()
        r = cambios.cancelar_por_admin(r, "pendiente", ahora=r.inicio - timedelta(hours=1))
        self.assertEqual(r.estado, Reserva.Estado.CANCELADA)

    def test_cancelar_pendiente_o_reportada_sin_pagos(self):
        r = cambios.cancelar_por_admin(ps.reportar_pago(self.publica(18), ahora=AHORA), "pendiente", ahora=AHORA)
        self.assertEqual((r.estado, r.reembolso), (Reserva.Estado.CANCELADA, ""))

    def test_devolucion_invalida(self):
        with self.assertRaises(cambios.DevolucionInvalida):
            cambios.cancelar_por_admin(self.confirmada(), "regalar", ahora=AHORA)

    def test_devolver_sin_cancelar_falla(self):
        with self.assertRaises(cambios.DevolucionInvalida):
            cambios.devolver_adelanto(self.confirmada(), ahora=AHORA)

    def test_historial(self):
        r = cambios.cancelar_por_admin(self.confirmada(), "ahora", ahora=AHORA)
        self.assertEqual(self.acciones(r), ["creada", "pago_reportado", "confirmada", "cancelada", "devolucion"])


class ReprogramarTests(CambiosBase):
    def test_reprogramar_conserva_lo_pagado_y_recalcula_el_precio(self):
        r = self.confirmada(10)  # 10:00-11:00 a 80
        self.assertEqual(r.precio_total, Decimal("80.00"))
        r = cambios.reprogramar(r, dt(LUNES, 19), ahora=AHORA)  # 19:00-20:00 a 120
        self.assertEqual(timezone_local_hour(r.inicio), 19)
        self.assertEqual(r.precio_total, Decimal("120.00"))
        self.assertEqual(r.reprogramaciones, 1)
        self.assertEqual(ps.totales(r), (Decimal("40.00"), Decimal("80.00")))  # el adelanto sigue pagado
        self.assertIn("reprogramada", self.acciones(r))

    def test_el_horario_viejo_queda_libre(self):
        r = self.confirmada(10)
        cambios.reprogramar(r, dt(LUNES, 19), ahora=AHORA)
        self.manual(10)

    def test_se_puede_correr_media_hora_sobre_el_propio_horario(self):
        r = self.confirmada(18)
        r = cambios.reprogramar(r, dt(LUNES, 18, 30), ahora=AHORA)
        self.assertEqual((r.inicio, r.fin), (dt(LUNES, 18, 30), dt(LUNES, 19, 30)))

    def test_limite_de_reprogramaciones_para_el_cliente(self):
        r = cambios.reprogramar(self.confirmada(10), dt(LUNES, 12), ahora=AHORA)
        with self.assertRaises(cambios.LimiteReprogramaciones):
            cambios.reprogramar(r, dt(LUNES, 14), ahora=AHORA)

    def test_el_limite_es_configurable(self):
        self.config.reprogramaciones_max = 2
        self.config.save()
        r = cambios.reprogramar(self.confirmada(10), dt(LUNES, 12), ahora=AHORA)
        r = cambios.reprogramar(r, dt(LUNES, 14), ahora=AHORA)
        self.assertEqual(r.reprogramaciones, 2)

    def test_el_admin_ignora_limite_y_plazo(self):
        r = self.confirmada(10)
        r = cambios.reprogramar(r, dt(LUNES, 12), ahora=AHORA)
        ahora = r.inicio - timedelta(hours=2)  # ya pasó el plazo y se agotó el límite
        with self.assertRaises(cambios.ReservaError):
            cambios.reprogramar(r, dt(LUNES, 14), por_cliente=True, ahora=ahora)
        r = cambios.reprogramar(r, dt(LUNES, 14), por_cliente=False, ahora=ahora)
        self.assertEqual((r.reprogramaciones, r.inicio), (2, dt(LUNES, 14)))

    def test_fuera_de_plazo_el_cliente_no_puede(self):
        r = self.confirmada(10)
        with self.assertRaises(cambios.FueraDePlazo):
            cambios.reprogramar(r, dt(LUNES, 19), ahora=r.inicio - timedelta(hours=3))

    def test_a_un_horario_ocupado(self):
        r = self.confirmada(10)
        self.manual(19)
        with self.assertRaises(servicios.HorarioNoDisponible):
            cambios.reprogramar(r, dt(LUNES, 19, 30), ahora=AHORA)
        r.refresh_from_db()
        self.assertEqual((timezone_local_hour(r.inicio), r.reprogramaciones), (10, 0))

    def test_fuera_de_horario_o_pasado_no_cambia_nada(self):
        r = self.confirmada(10)
        with self.assertRaises(servicios.FueraDeHorario):
            cambios.reprogramar(r, dt(LUNES, 6), ahora=AHORA)
        with self.assertRaises(servicios.InicioPasado):
            cambios.reprogramar(r, dt(LUNES, 9), ahora=dt(LUNES, 9, 30), por_cliente=False)
        r.refresh_from_db()
        self.assertEqual((timezone_local_hour(r.inicio), r.reprogramaciones), (10, 0))

    def test_mismo_horario(self):
        r = self.confirmada(10)
        with self.assertRaises(servicios.ReservaError):
            cambios.reprogramar(r, dt(LUNES, 10), ahora=AHORA)

    def test_solo_reservas_confirmadas(self):
        with self.assertRaises(ps.EstadoInvalido):
            cambios.reprogramar(self.publica(10), dt(LUNES, 12), ahora=AHORA)

    def test_disponibilidad_puede_excluir_la_propia_reserva(self):
        r = self.confirmada(18)
        def libre(excluir):
            slots = servicios.disponibilidad(self.cancha, LUNES, 60, ahora=AHORA, excluir_reserva=excluir)
            return next(s for s in slots if s["inicio"] == dt(LUNES, 18, 30))["disponible"]
        self.assertFalse(libre(None))
        self.assertTrue(libre(r.pk))


def timezone_local_hour(dt_):
    from django.utils import timezone
    return timezone.localtime(dt_).hour


class CambiosApiTests(CambiosBase):
    inicio = "2099-01-05T18:00:00-04:00"

    def setUp(self):
        super().setUp()
        cache.clear()
        self.web = APIClient()
        self.admin = APIClient()
        self.admin.force_authenticate(get_user_model().objects.create_user("admin", password="x", is_staff=True))
        self.datos = {"telefono": "70011223"}

    def reserva_confirmada(self, inicio=None):
        r = self.web.post("/api/public/reservas/", {
            "cancha": self.cancha.id, "inicio": inicio or self.inicio, "duracion": 60, "nombre": "Ana",
            "telefono": "70011223", "metodo_pago": "qr",
        }, format="json")
        self.assertEqual(r.status_code, 201, r.content)
        codigo = r.json()["codigo"]
        self.datos = {"codigo": codigo, "telefono": "70011223"}
        self.web.post("/api/public/reservas/reportar-pago/", self.datos, format="json")
        rid = Reserva.objects.get(codigo=codigo).id
        self.assertEqual(self.admin.post(f"/api/reservas/{rid}/aprobar/", {}, format="json").status_code, 200)
        return rid

    def test_consultar_informa_lo_que_puede_hacer_el_cliente(self):
        self.reserva_confirmada()
        r = self.web.post("/api/public/reservas/consultar/", self.datos, format="json").json()
        self.assertTrue(r["puede_cancelar"] and r["puede_reprogramar"])
        self.assertEqual((r["horas_anticipacion"], r["reprogramaciones_restantes"], r["duracion"]), (24, 1, 60))
        self.assertIn("limite_cancelacion", r)

    def test_cliente_cancela_y_queda_devolucion_pendiente(self):
        self.reserva_confirmada()
        r = self.web.post("/api/public/reservas/cancelar/", self.datos, format="json")
        self.assertEqual(r.status_code, 200, r.content)
        self.assertEqual((r.json()["estado"], r.json()["reembolso"]), ("cancelada", "pendiente"))
        self.assertEqual(self.admin.get("/api/resumen/").json()["devoluciones_pendientes"], 1)
        lista = self.admin.get("/api/reservas/?reembolso=pendiente").json()
        self.assertEqual(lista["count"], 1)

    def test_cliente_fuera_de_plazo_recibe_409(self):
        self.reserva_confirmada()
        self.config.cancelacion_horas_min = 999999
        self.config.save()
        self.assertEqual(self.web.post("/api/public/reservas/cancelar/", self.datos, format="json").status_code, 409)
        nuevo = {**self.datos, "inicio": "2099-01-05T20:00:00-04:00"}
        self.assertEqual(self.web.post("/api/public/reservas/reprogramar/", nuevo, format="json").status_code, 409)
        r = self.web.post("/api/public/reservas/consultar/", self.datos, format="json").json()
        self.assertFalse(r["puede_cancelar"] or r["puede_reprogramar"])

    def test_cancelar_exige_codigo_y_celular(self):
        self.reserva_confirmada()
        mal = {**self.datos, "telefono": "79999999"}
        self.assertEqual(self.web.post("/api/public/reservas/cancelar/", mal, format="json").status_code, 404)

    def test_cliente_reprograma_y_agota_el_limite(self):
        self.reserva_confirmada()
        r = self.web.post("/api/public/reservas/reprogramar/", {**self.datos, "inicio": "2099-01-05T20:00:00-04:00"}, format="json")
        self.assertEqual(r.status_code, 200, r.content)
        self.assertTrue(r.json()["inicio"].startswith("2099-01-05T20:00"))
        self.assertEqual(r.json()["reprogramaciones_restantes"], 0)
        otra = self.web.post("/api/public/reservas/reprogramar/", {**self.datos, "inicio": "2099-01-05T22:00:00-04:00"}, format="json")
        self.assertEqual(otra.status_code, 409)

    def test_reprogramar_a_horario_ocupado_da_409(self):
        self.reserva_confirmada()
        self.admin.post("/api/reservas/manual/", {
            "cancha": self.cancha.id, "inicio": "2099-01-05T20:00:00-04:00", "duracion": 60,
            "nombre": "Otro", "telefono": "70099999",
        }, format="json")
        r = self.web.post("/api/public/reservas/reprogramar/", {**self.datos, "inicio": "2099-01-05T20:00:00-04:00"}, format="json")
        self.assertEqual(r.status_code, 409)

    def test_admin_cancela_con_devolucion_inmediata(self):
        rid = self.reserva_confirmada()
        r = self.admin.post(f"/api/reservas/{rid}/cancelar/", {"devolucion": "ahora", "metodo": "transferencia", "motivo": "Lluvia"}, format="json")
        self.assertEqual(r.status_code, 200, r.content)
        body = r.json()
        self.assertEqual((body["estado"], body["reembolso"], body["pagado"]), ("cancelada", "completado", "0.00"))
        self.assertEqual([e["accion"] for e in body["eventos"]][-2:], ["cancelada", "devolucion"])
        caja = self.admin.get("/api/caja/").json()
        self.assertEqual((caja["ingresos"], caja["reembolsos"], caja["neto"]), ("60.00", "60.00", "0.00"))

    def test_admin_registra_la_devolucion_despues(self):
        rid = self.reserva_confirmada()
        self.admin.post(f"/api/reservas/{rid}/cancelar/", {"devolucion": "pendiente"}, format="json")
        r = self.admin.post(f"/api/reservas/{rid}/devolver/", {"monto": "60", "metodo": "qr"}, format="json")
        self.assertEqual(r.status_code, 200, r.content)
        self.assertEqual(r.json()["reembolso"], "completado")
        sobra = self.admin.post(f"/api/reservas/{rid}/devolver/", {"monto": "1", "metodo": "qr"}, format="json")
        self.assertEqual(sobra.status_code, 400)

    def test_admin_reprograma_sin_importar_el_plazo(self):
        rid = self.reserva_confirmada()
        self.config.cancelacion_horas_min = 999999
        self.config.save()
        r = self.admin.post(f"/api/reservas/{rid}/reprogramar/", {"inicio": "2099-01-05T21:00:00-04:00"}, format="json")
        self.assertEqual(r.status_code, 200, r.content)
        self.assertEqual(r.json()["reprogramaciones"], 1)

    def test_horarios_para_reprogramar_incluyen_el_propio(self):
        rid = self.reserva_confirmada()
        r = self.admin.get(f"/api/reservas/{rid}/horarios/", {"fecha": "2099-01-05"})
        self.assertEqual(r.status_code, 200)
        estado = {h["inicio"][11:16]: h["disponible"] for h in r.json()["horarios"]}
        self.assertTrue(estado["18:30"])  # solapa con la propia reserva, pero es ella misma

    def test_cancelar_ya_no_se_hace_por_la_ruta_de_estado(self):
        rid = self.reserva_confirmada()
        r = self.admin.post(f"/api/reservas/{rid}/estado/", {"estado": "cancelada"}, format="json")
        self.assertEqual(r.status_code, 400)

    def test_acciones_exigen_administrador(self):
        rid = self.reserva_confirmada()
        for ruta in ("cancelar", "devolver", "reprogramar"):
            self.assertEqual(self.web.post(f"/api/reservas/{rid}/{ruta}/", {}, format="json").status_code, 401)
