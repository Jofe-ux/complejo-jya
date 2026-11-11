from datetime import timedelta
from decimal import Decimal

from django.contrib.auth import get_user_model
from django.core.cache import cache
from django.utils import timezone
from rest_framework.test import APIClient

from clientes.models import Cliente
from reservas.models import Reserva
from reservas.tests import Base

from .models import Resena


class PublicoBase(Base):
    def setUp(self):
        super().setUp()
        cache.clear()
        self.web = APIClient()
        self.admin = APIClient()
        self.admin.force_authenticate(get_user_model().objects.create_user("admin", password="x", is_staff=True))

    def jugada(self, nombre="María Pérez López", telefono="70011223", estado=Reserva.Estado.CONFIRMADA, horas=-48):
        """Reserva ya jugada (terminó hace `horas`), creada directo en la base."""
        cliente = Cliente.obtener_o_crear(nombre, telefono)
        fin = timezone.now() + timedelta(hours=horas)
        return Reserva.objects.create(
            cancha=self.cancha, cliente=cliente, inicio=fin - timedelta(hours=1), fin=fin,
            precio_original=Decimal("100"), precio_total=Decimal("100"), estado=estado,
        )

    def opinar(self, reserva, telefono="70011223", **extra):
        datos = {"codigo": reserva.codigo, "telefono": telefono, "calificacion": 5, "comentario": "Muy buena cancha"}
        datos.update(extra)
        return self.web.post("/api/public/resenas/", datos, format="json")


class SitioPublicoTests(PublicoBase):
    def test_perfil_publico_del_complejo(self):
        self.config.nombre, self.config.direccion, self.config.whatsapp = "Complejo JyA", "Av. Siempre Viva 123", "59170000000"
        self.config.save()
        r = self.web.get("/api/public/complejo/")
        self.assertEqual(r.status_code, 200)
        b = r.json()
        self.assertEqual((b["nombre"], b["whatsapp"], b["moneda"], b["cancelacion_horas_min"]), ("Complejo JyA", "59170000000", "Bs", 24))
        self.assertIn("Av.%20Siempre%20Viva%20123", b["mapa_url"])
        self.assertIsNone(b["logo"])

    def test_sin_direccion_no_hay_mapa(self):
        self.assertIsNone(self.web.get("/api/public/complejo/").json()["mapa_url"])

    def test_canchas_publicas_con_precio_desde_y_horarios(self):
        c = self.web.get("/api/public/canchas/").json()[0]
        self.assertEqual(c["precio_desde"], "80.00")
        self.assertEqual(len(c["horarios"]), 7)
        self.assertEqual(c["horarios"][0], {"dia_semana": 0, "apertura": "08:00", "cierre": "00:00"})

    def test_horarios_para_reprogramar_ofrecen_el_propio_solapado_pero_no_el_actual(self):
        r = self.confirmada_futura()
        datos = {"codigo": r.codigo, "telefono": "70011223", "fecha": "2099-01-05"}
        h = self.web.post("/api/public/reservas/horarios/", datos, format="json")
        self.assertEqual(h.status_code, 200, h.content)
        libre = {x["inicio"][11:16]: x["disponible"] for x in h.json()["horarios"]}
        self.assertFalse(libre["18:00"])   # el horario actual no se ofrece
        self.assertTrue(libre["18:30"])    # solapa con el propio, pero es el mismo cliente
        self.assertTrue(libre["19:00"])
        mal = self.web.post("/api/public/reservas/horarios/", {**datos, "telefono": "79999999"}, format="json")
        self.assertEqual(mal.status_code, 404)

    def confirmada_futura(self):
        from pagos import servicios as ps
        from reservas import servicios
        from reservas.tests import dt
        from datetime import datetime, time

        inicio = timezone.make_aware(datetime.combine(datetime(2099, 1, 5), time(18)))
        r = servicios.crear_reserva_publica(self.cancha, inicio, 60, {"nombre": "Ana", "telefono": "70011223"}, "qr")
        return ps.aprobar_reserva(ps.reportar_pago(r))


class ResenasTests(PublicoBase):
    def test_sin_resenas(self):
        self.assertEqual(self.web.get("/api/public/resenas/").json(), {"promedio": None, "total": 0, "resenas": []})

    def test_dejar_resena_queda_pendiente_y_no_se_ve(self):
        r = self.jugada()
        resp = self.opinar(r)
        self.assertEqual(resp.status_code, 201, resp.content)
        res = Resena.objects.get()
        self.assertEqual((res.estado, res.autor, res.calificacion, res.cancha), ("pendiente", "María P.", 5, self.cancha))
        self.assertEqual(self.web.get("/api/public/resenas/").json()["total"], 0)

    def test_publicar_la_muestra_con_promedio(self):
        for tel, nota, horas in (("70011223", 5, -48), ("70022334", 4, -72)):
            self.opinar(self.jugada(telefono=tel, horas=horas), telefono=tel, calificacion=nota)
        for res in Resena.objects.all():
            self.admin.patch(f"/api/resenas/{res.id}/", {"estado": "publicada"}, format="json")
        b = self.web.get("/api/public/resenas/").json()
        self.assertEqual((b["total"], b["promedio"]), (2, 4.5))
        self.assertNotIn("reserva", b["resenas"][0])
        self.assertNotIn("70011223", str(b))

    def test_solo_despues_de_jugar(self):
        futura = self.jugada(horas=+48)
        self.assertEqual(self.opinar(futura).status_code, 409)

    def test_solo_reservas_confirmadas_o_completadas(self):
        cancelada = self.jugada(estado=Reserva.Estado.CANCELADA)
        self.assertEqual(self.opinar(cancelada).status_code, 409)
        completada = self.jugada(telefono="70055566", estado=Reserva.Estado.COMPLETADA)
        self.assertEqual(self.opinar(completada, telefono="70055566").status_code, 201)

    def test_una_sola_resena_por_reserva(self):
        r = self.jugada()
        self.assertEqual(self.opinar(r).status_code, 201)
        self.assertEqual(self.opinar(r).status_code, 409)

    def test_exige_codigo_y_celular_coincidentes(self):
        r = self.jugada()
        self.assertEqual(self.opinar(r, telefono="79999999").status_code, 404)
        self.assertEqual(Resena.objects.count(), 0)

    def test_calificacion_invalida(self):
        r = self.jugada()
        for nota in (0, 6, "x"):
            self.assertEqual(self.opinar(r, calificacion=nota).status_code, 400)

    def test_el_comentario_es_opcional_y_tiene_limite(self):
        r = self.jugada()
        self.assertEqual(self.opinar(r, comentario="x" * 601).status_code, 400)
        self.assertEqual(self.opinar(r, comentario="").status_code, 201)

    def test_nombre_de_un_solo_nombre(self):
        r = self.jugada(nombre="Juan", telefono="70033445")
        self.opinar(r, telefono="70033445")
        self.assertEqual(Resena.objects.get().autor, "Juan")

    def test_moderacion_responder_rechazar_y_eliminar(self):
        self.opinar(self.jugada())
        rid = Resena.objects.get().id
        r = self.admin.patch(f"/api/resenas/{rid}/", {"estado": "publicada", "respuesta": "¡Gracias por venir!"}, format="json")
        self.assertEqual(r.status_code, 200, r.content)
        self.assertEqual(self.web.get("/api/public/resenas/").json()["resenas"][0]["respuesta"], "¡Gracias por venir!")
        self.admin.patch(f"/api/resenas/{rid}/", {"estado": "rechazada"}, format="json")
        self.assertEqual(self.web.get("/api/public/resenas/").json()["total"], 0)
        self.assertEqual(self.admin.delete(f"/api/resenas/{rid}/").status_code, 204)

    def test_el_admin_no_puede_cambiar_el_texto_ni_la_nota(self):
        self.opinar(self.jugada(), comentario="original")
        rid = Resena.objects.get().id
        self.admin.patch(f"/api/resenas/{rid}/", {"comentario": "editado", "calificacion": 1}, format="json")
        res = Resena.objects.get()
        self.assertEqual((res.comentario, res.calificacion), ("original", 5))

    def test_filtro_por_estado_y_contador_del_panel(self):
        self.opinar(self.jugada())
        self.assertEqual(len(self.admin.get("/api/resenas/", {"estado": "pendiente"}).json()), 1)
        self.assertEqual(len(self.admin.get("/api/resenas/", {"estado": "publicada"}).json()), 0)
        self.assertEqual(self.admin.get("/api/resumen/").json()["resenas_pendientes"], 1)

    def test_el_panel_exige_administrador(self):
        self.assertEqual(self.web.get("/api/resenas/").status_code, 401)
        self.assertEqual(self.web.patch("/api/resenas/1/", {"estado": "publicada"}, format="json").status_code, 401)

    def test_limite_de_intentos(self):
        for _ in range(60):
            self.assertEqual(self.web.get("/api/public/resenas/").status_code, 200)
        self.assertEqual(self.web.get("/api/public/resenas/").status_code, 429)
