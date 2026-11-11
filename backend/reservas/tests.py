from datetime import date, datetime, time, timedelta
from decimal import Decimal

from django.db import IntegrityError, transaction
from django.test import TestCase, override_settings
from django.utils import timezone

from canchas.models import Bloqueo, Cancha, HorarioCancha, Tarifa
from clientes.models import Cliente
from core.models import ConfiguracionComplejo

from . import servicios
from .models import Reserva

LUNES = date(2026, 11, 16)  # weekday() == 0
SABADO = date(2026, 11, 21)  # weekday() == 5
AHORA = timezone.make_aware(datetime(2026, 11, 10, 12, 0))


def dt(fecha, h, m=0):
    return timezone.make_aware(datetime.combine(fecha, time(h, m)))


class Base(TestCase):
    def setUp(self):
        self.cancha = Cancha.objects.create(nombre="F7", tipo="futbol7")
        for d in range(7):
            HorarioCancha.objects.create(cancha=self.cancha, dia_semana=d, apertura=time(8), cierre=time(0))
        Tarifa.objects.create(cancha=self.cancha, hora_inicio=time(8), hora_fin=time(18), precio_hora=80)
        Tarifa.objects.create(cancha=self.cancha, hora_inicio=time(18), hora_fin=time(0), precio_hora=120)
        self.config = ConfiguracionComplejo.obtener()
        self.cliente = Cliente.obtener_o_crear("Juan", "71234567")
        self.datos = {"nombre": "Juan", "telefono": "71234567"}

    def manual(self, h, m=0, dur=60, fecha=LUNES):
        return servicios.crear_reserva_manual(
            self.cancha, dt(fecha, h, m), dur, self.cliente, ahora=AHORA
        )

    def publica(self, h, m=0, dur=60, metodo="qr", fecha=LUNES, ahora=AHORA):
        return servicios.crear_reserva_publica(
            self.cancha, dt(fecha, h, m), dur, self.datos, metodo, ahora=ahora
        )


class PreciosTests(Base):
    def test_precio_en_una_sola_franja(self):
        self.assertEqual(servicios.calcular_precio(self.cancha, dt(LUNES, 10), dt(LUNES, 11)), Decimal("80.00"))

    def test_precio_cruza_de_franja(self):
        # 17:00-18:00 a 80 + 18:00-19:00 a 120
        self.assertEqual(servicios.calcular_precio(self.cancha, dt(LUNES, 17), dt(LUNES, 19)), Decimal("200.00"))

    def test_media_hora_adicional(self):
        # 17:00-18:30 = 80 + 60
        self.assertEqual(servicios.calcular_precio(self.cancha, dt(LUNES, 17), dt(LUNES, 18, 30)), Decimal("140.00"))
        self.assertEqual(servicios.calcular_precio(self.cancha, dt(LUNES, 17, 30), dt(LUNES, 18, 30)), Decimal("100.00"))

    def test_tarifa_de_dia_concreto_gana_a_la_general(self):
        Tarifa.objects.create(
            cancha=self.cancha, dia_semana=5, hora_inicio=time(8), hora_fin=time(18), precio_hora=100
        )
        self.assertEqual(servicios.calcular_precio(self.cancha, dt(SABADO, 10), dt(SABADO, 11)), Decimal("100.00"))
        self.assertEqual(servicios.calcular_precio(self.cancha, dt(LUNES, 10), dt(LUNES, 11)), Decimal("80.00"))

    def test_sin_tarifa_lanza_error(self):
        self.cancha.tarifas.all().delete()
        with self.assertRaises(servicios.SinTarifa):
            servicios.calcular_precio(self.cancha, dt(LUNES, 10), dt(LUNES, 11))


class AdelantoTests(Base):
    def test_porcentaje_por_defecto(self):
        self.assertEqual(servicios.calcular_adelanto(self.cancha, Decimal("200")), Decimal("100.00"))

    def test_monto_fijo_no_supera_el_total(self):
        self.config.adelanto_modo, self.config.adelanto_valor = "monto", Decimal("50")
        self.config.save()
        self.assertEqual(servicios.calcular_adelanto(self.cancha, Decimal("200")), Decimal("50.00"))
        self.assertEqual(servicios.calcular_adelanto(self.cancha, Decimal("30")), Decimal("30.00"))

    def test_sin_adelanto(self):
        self.config.adelanto_modo = "ninguno"
        self.config.save()
        self.assertEqual(servicios.calcular_adelanto(self.cancha, Decimal("200")), Decimal("0.00"))

    def test_la_cancha_puede_sobrescribir(self):
        self.cancha.adelanto_modo, self.cancha.adelanto_valor = "porcentaje", Decimal("25")
        self.assertEqual(servicios.calcular_adelanto(self.cancha, Decimal("200")), Decimal("50.00"))


class DisponibilidadTests(Base):
    def test_slots_de_un_dia_libre(self):
        slots = servicios.disponibilidad(self.cancha, LUNES, 60, ahora=AHORA)
        # 08:00 a 24:00 en pasos de 30 min con reservas de 1 h: último inicio 23:00
        self.assertEqual(len(slots), 31)
        self.assertEqual(timezone.localtime(slots[0]["inicio"]).hour, 8)
        self.assertEqual(timezone.localtime(slots[-1]["inicio"]).hour, 23)
        self.assertTrue(all(s["disponible"] for s in slots))

    def test_reserva_confirmada_bloquea_los_solapados(self):
        self.manual(18)
        estado = {
            timezone.localtime(s["inicio"]).strftime("%H:%M"): s["disponible"]
            for s in servicios.disponibilidad(self.cancha, LUNES, 60, ahora=AHORA)
        }
        self.assertTrue(estado["17:00"])
        self.assertFalse(estado["17:30"])
        self.assertFalse(estado["18:00"])
        self.assertFalse(estado["18:30"])
        self.assertTrue(estado["19:00"])

    def test_bloqueo_de_una_cancha_y_de_todo_el_complejo(self):
        Bloqueo.objects.create(cancha=self.cancha, inicio=dt(LUNES, 10), fin=dt(LUNES, 12), motivo="Mantenimiento")
        Bloqueo.objects.create(cancha=None, inicio=dt(LUNES, 20), fin=dt(LUNES, 21), motivo="Feriado")
        estado = {
            timezone.localtime(s["inicio"]).strftime("%H:%M"): s["disponible"]
            for s in servicios.disponibilidad(self.cancha, LUNES, 60, ahora=AHORA)
        }
        self.assertFalse(estado["10:00"])
        self.assertFalse(estado["11:00"])
        self.assertTrue(estado["12:00"])
        self.assertFalse(estado["20:00"])

    def test_no_ofrece_horarios_pasados(self):
        ahora = dt(LUNES, 15, 10)
        slots = servicios.disponibilidad(self.cancha, LUNES, 60, ahora=ahora)
        libres = [timezone.localtime(s["inicio"]).strftime("%H:%M") for s in slots if s["disponible"]]
        self.assertEqual(libres[0], "15:30")

    def test_dia_sin_horario_no_tiene_slots(self):
        self.cancha.horarios.filter(dia_semana=0).delete()
        self.assertEqual(servicios.disponibilidad(self.cancha, LUNES, 60, ahora=AHORA), [])

    def test_horario_que_cruza_medianoche(self):
        HorarioCancha.objects.filter(cancha=self.cancha, dia_semana=0).update(cierre=time(2))
        Tarifa.objects.create(cancha=self.cancha, hora_inicio=time(0), hora_fin=time(6), precio_hora=150)
        slots = servicios.disponibilidad(self.cancha, LUNES, 60, ahora=AHORA)
        ultimo = timezone.localtime(slots[-1]["inicio"])
        self.assertEqual((ultimo.date(), ultimo.hour), (LUNES + timedelta(days=1), 1))
        # y se puede reservar de madrugada
        r = servicios.crear_reserva_manual(
            self.cancha, dt(LUNES + timedelta(days=1), 0, 30), 60, self.cliente, ahora=AHORA
        )
        self.assertEqual(r.precio_total, Decimal("150.00"))


class ValidacionTests(Base):
    def test_duraciones_invalidas(self):
        for dur in (30, 45, 240):
            with self.assertRaises(servicios.DuracionInvalida):
                self.manual(10, dur=dur)

    def test_media_hora_adicional_es_valida(self):
        self.assertEqual(self.manual(10, dur=90).precio_total, Decimal("120.00"))

    def test_inicio_debe_ser_en_punto_o_y_media(self):
        with self.assertRaises(servicios.InicioInvalido):
            self.manual(10, 15)

    def test_fuera_de_horario(self):
        with self.assertRaises(servicios.FueraDeHorario):
            self.manual(7)
        with self.assertRaises(servicios.FueraDeHorario):
            self.manual(23, 30)  # terminaría 00:30, después del cierre

    def test_ultima_hora_antes_de_medianoche_es_valida(self):
        self.assertEqual(self.manual(23).precio_total, Decimal("120.00"))

    def test_horario_pasado(self):
        with self.assertRaises(servicios.InicioPasado):
            servicios.crear_reserva_manual(
                self.cancha, dt(LUNES, 10), 60, self.cliente, ahora=dt(LUNES, 11)
            )

    def test_cancha_inactiva(self):
        self.cancha.activa = False
        self.cancha.save()
        with self.assertRaises(servicios.CanchaInactiva):
            self.manual(10)


class ReservaTests(Base):
    def test_doble_reserva_es_rechazada(self):
        self.manual(18)
        with self.assertRaises(servicios.HorarioNoDisponible):
            self.manual(18, 30)
        with self.assertRaises(servicios.HorarioNoDisponible):
            self.publica(17, 30)

    def test_horarios_contiguos_son_validos(self):
        self.manual(18)
        self.manual(19)
        self.manual(17)

    def test_misma_hora_en_otra_cancha_es_valida(self):
        wally = Cancha.objects.create(nombre="Wally", tipo="wally")
        for d in range(7):
            HorarioCancha.objects.create(cancha=wally, dia_semana=d, apertura=time(8), cierre=time(0))
        Tarifa.objects.create(cancha=wally, hora_inicio=time(8), hora_fin=time(0), precio_hora=60)
        self.manual(18)
        r = servicios.crear_reserva_manual(wally, dt(LUNES, 18), 60, self.cliente, ahora=AHORA)
        self.assertEqual(r.precio_total, Decimal("60.00"))

    def test_la_base_de_datos_impide_solapes_aunque_se_salte_el_servicio(self):
        self.manual(18)
        with self.assertRaises(IntegrityError), transaction.atomic():
            Reserva.objects.create(
                cancha=self.cancha, cliente=self.cliente, inicio=dt(LUNES, 18, 30), fin=dt(LUNES, 19, 30),
                precio_original=1, precio_total=1, estado=Reserva.Estado.CONFIRMADA,
            )

    def test_reserva_cancelada_libera_el_horario(self):
        r = self.manual(18)
        r.estado = Reserva.Estado.CANCELADA
        r.save()
        self.manual(18)  # no falla

    def test_reserva_manual_nace_confirmada_sin_vencimiento(self):
        r = self.manual(10)
        self.assertEqual(r.estado, Reserva.Estado.CONFIRMADA)
        self.assertIsNone(r.expira_en)
        self.assertTrue(r.codigo.startswith("JYA-"))

    def test_reserva_publica_retiene_con_adelanto(self):
        r = self.publica(18, 0, 120)  # 120 + 120 = 240 → 50 % = 120
        self.assertEqual(r.estado, Reserva.Estado.PENDIENTE_PAGO)
        self.assertEqual(r.precio_total, Decimal("240.00"))
        self.assertEqual(r.adelanto_requerido, Decimal("120.00"))
        self.assertEqual(r.origen, "web")

    @override_settings(MAX_RETENCIONES_POR_CLIENTE=10)
    def test_retencion_qr_15_y_efectivo_30_minutos(self):
        self.assertEqual(self.publica(10, metodo="qr").expira_en, AHORA + timedelta(minutes=15))
        self.assertEqual(self.publica(12, metodo="transferencia").expira_en, AHORA + timedelta(minutes=15))
        self.assertEqual(self.publica(14, metodo="efectivo").expira_en, AHORA + timedelta(minutes=30))

    def test_retencion_configurable(self):
        self.config.retencion_qr_min = 10
        self.config.save()
        self.assertEqual(self.publica(10).expira_en, AHORA + timedelta(minutes=10))

    def test_metodo_de_pago_invalido(self):
        with self.assertRaises(servicios.MetodoPagoInvalido):
            self.publica(10, metodo="bitcoin")

    def test_sin_adelanto_pasa_directo_a_verificacion(self):
        self.config.adelanto_modo = "ninguno"
        self.config.save()
        r = self.publica(10)
        self.assertEqual(r.estado, Reserva.Estado.PAGO_REPORTADO)
        self.assertIsNone(r.expira_en)

    def test_cliente_se_identifica_por_celular(self):
        self.publica(10)
        self.datos = {"nombre": "Juan Pérez", "telefono": "+591 712-34567"}
        self.publica(12)
        self.assertEqual(Cliente.objects.count(), 1)
        self.assertEqual(Cliente.objects.get().nombre, "Juan Pérez")


class RetencionTests(Base):
    def test_retencion_vigente_bloquea_el_horario(self):
        self.publica(18)
        ahora = AHORA + timedelta(minutes=10)
        slots = servicios.disponibilidad(self.cancha, LUNES, 60, ahora=ahora)
        estado = {timezone.localtime(s["inicio"]).hour: s["disponible"] for s in slots if timezone.localtime(s["inicio"]).minute == 0}
        self.assertFalse(estado[18])
        with self.assertRaises(servicios.HorarioNoDisponible):
            self.publica(18, ahora=ahora)

    def test_retencion_vencida_libera_el_horario(self):
        vieja = self.publica(18)
        ahora = AHORA + timedelta(minutes=20)
        slots = servicios.disponibilidad(self.cancha, LUNES, 60, ahora=ahora)
        estado = {timezone.localtime(s["inicio"]).hour: s["disponible"] for s in slots if timezone.localtime(s["inicio"]).minute == 0}
        self.assertTrue(estado[18])
        # y otra persona puede reservar aunque nadie haya corrido el job de expiración
        nueva = self.publica(18, ahora=ahora)
        vieja.refresh_from_db()
        self.assertEqual(vieja.estado, Reserva.Estado.EXPIRADA)
        self.assertEqual(nueva.estado, Reserva.Estado.PENDIENTE_PAGO)

    def test_expirar_vencidas_solo_toca_las_vencidas(self):
        vencida = self.publica(10)
        vigente = self.publica(12, metodo="efectivo")
        confirmada = self.manual(14)
        n = servicios.expirar_vencidas(AHORA + timedelta(minutes=20))
        self.assertEqual(n, 1)
        for r in (vencida, vigente, confirmada):
            r.refresh_from_db()
        self.assertEqual(vencida.estado, Reserva.Estado.EXPIRADA)
        self.assertEqual(vigente.estado, Reserva.Estado.PENDIENTE_PAGO)
        self.assertEqual(confirmada.estado, Reserva.Estado.CONFIRMADA)

    def test_pago_reportado_no_se_libera_solo(self):
        r = self.publica(18)
        r.estado = Reserva.Estado.PAGO_REPORTADO
        r.save()
        servicios.expirar_vencidas(AHORA + timedelta(hours=5))
        r.refresh_from_db()
        self.assertEqual(r.estado, Reserva.Estado.PAGO_REPORTADO)
        with self.assertRaises(servicios.HorarioNoDisponible):
            self.publica(18, ahora=AHORA + timedelta(hours=5))


class ApiPublicaTests(Base):
    def test_listado_de_canchas(self):
        r = self.client.get("/api/public/canchas/")
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r.json()[0]["nombre"], "F7")

    def test_disponibilidad(self):
        r = self.client.get(f"/api/public/canchas/{self.cancha.id}/disponibilidad/", {"fecha": "2099-01-05", "duracion": 60})
        self.assertEqual(r.status_code, 200)
        data = r.json()
        self.assertEqual(len(data["horarios"]), 31)
        self.assertEqual(data["horarios"][0]["precio"], "80.00")

    def test_disponibilidad_con_fecha_invalida(self):
        r = self.client.get(f"/api/public/canchas/{self.cancha.id}/disponibilidad/", {"fecha": "mañana"})
        self.assertEqual(r.status_code, 400)

    def test_cotizar(self):
        r = self.client.get(
            f"/api/public/canchas/{self.cancha.id}/cotizar/", {"inicio": "2099-01-05T17:00", "duracion": 120}
        )
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r.json()["precio_total"], "200.00")
        self.assertEqual(r.json()["adelanto"], "100.00")

    def test_cotizar_rechaza_horario_fuera_de_atencion(self):
        r = self.client.get(f"/api/public/canchas/{self.cancha.id}/cotizar/", {"inicio": "2099-01-05T06:00"})
        self.assertEqual(r.status_code, 400)
