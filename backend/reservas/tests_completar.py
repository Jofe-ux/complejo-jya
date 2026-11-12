from django.contrib.auth import get_user_model
from rest_framework.test import APIClient

from . import servicios
from .models import Reserva
from .tests import LUNES, Base, dt

E = Reserva.Estado


class CompletarAutomaticoTests(Base):
    def test_al_terminar_su_hora_pasa_a_completada_y_deja_historial(self):
        r = self.manual(18)                    # 18:00–19:00
        self.assertEqual(r.estado, E.CONFIRMADA)
        self.assertEqual(servicios.completar_vencidas(dt(LUNES, 18, 59)), 0)   # aún en juego: no se toca
        r.refresh_from_db()
        self.assertEqual(r.estado, E.CONFIRMADA)
        self.assertEqual(servicios.completar_vencidas(dt(LUNES, 19)), 1)   # justo al terminar
        r.refresh_from_db()
        self.assertEqual(r.estado, E.COMPLETADA)
        evento = r.eventos.filter(accion="completada").get()
        self.assertIn("automáticamente", evento.detalle)
        self.assertIsNone(evento.usuario)

    def test_no_toca_lo_que_no_esta_confirmado_ni_lo_futuro(self):
        confirmada = self.manual(10)
        futura = self.manual(20)
        pendiente = self.publica(14)                       # pendiente de pago
        cancelada = self.manual(16)
        Reserva.objects.filter(pk=cancelada.pk).update(estado=E.CANCELADA)
        reportada = self.manual(12)
        Reserva.objects.filter(pk=reportada.pk).update(estado=E.PAGO_REPORTADO)
        no_vino = self.manual(8)
        Reserva.objects.filter(pk=no_vino.pk).update(estado=E.NO_ASISTIO)
        self.assertEqual(servicios.completar_vencidas(dt(LUNES, 18)), 1)  # solo la de las 10:00
        estados = {r.pk: Reserva.objects.get(pk=r.pk).estado for r in (confirmada, futura, pendiente, cancelada, reportada, no_vino)}
        self.assertEqual(estados, {
            confirmada.pk: E.COMPLETADA, futura.pk: E.CONFIRMADA, pendiente.pk: E.PENDIENTE_PAGO,
            cancelada.pk: E.CANCELADA, reportada.pk: E.PAGO_REPORTADO, no_vino.pk: E.NO_ASISTIO,
        })

    def test_es_idempotente(self):
        self.manual(10)
        self.assertEqual(servicios.completar_vencidas(dt(LUNES, 23)), 1)
        self.assertEqual(servicios.completar_vencidas(dt(LUNES, 23)), 0)


class CorregirEstadoTests(Base):
    def setUp(self):
        super().setUp()
        self.api = APIClient()
        self.api.force_authenticate(get_user_model().objects.create_user("admin", password="x", is_staff=True))
        self.r = self.manual(18)

    def estado(self, nuevo):
        return self.api.post(f"/api/reservas/{self.r.id}/estado/", {"estado": nuevo}, format="json")

    def test_editable_mientras_no_termina_su_hora(self):
        self.assertEqual(self.estado("no_asistio").status_code, 200)   # confirmada → no asistió

    def test_se_puede_corregir_despues_de_completarse_sola(self):
        servicios.completar_vencidas(dt(LUNES, 19))
        r = self.estado("no_asistio")
        self.assertEqual(r.status_code, 200, r.content)
        self.assertEqual(self.estado("completada").status_code, 200)

    def test_no_se_puede_volver_a_confirmada_ni_a_otros_estados(self):
        servicios.completar_vencidas(dt(LUNES, 19))
        self.assertEqual(self.estado("confirmada").status_code, 400)
        self.assertEqual(self.estado("cancelada").status_code, 400)

    def test_las_vistas_la_completan_sin_esperar_al_proceso_de_fondo(self):
        # Reserva ya terminada en el reloj real.
        Reserva.objects.filter(pk=self.r.pk).update(inicio=dt(LUNES, 18).replace(year=2020), fin=dt(LUNES, 19).replace(year=2020))
        servicios._ultima_revision = 0.0
        self.api.get("/api/reservas/")
        self.r.refresh_from_db()
        self.assertEqual(self.r.estado, E.COMPLETADA)
