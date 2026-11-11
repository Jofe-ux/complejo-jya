from datetime import timedelta
from decimal import Decimal
from io import BytesIO

from django.contrib.auth import get_user_model
from django.utils import timezone
from openpyxl import load_workbook
from rest_framework.test import APIClient

from canchas.models import Cancha, HorarioCancha
from clientes.models import Cliente
from pagos.models import Pago
from promociones.models import Promocion, UsoPromocion
from reservas.models import Reserva
from reservas.tests import LUNES, Base, dt

from . import servicios

E = Reserva.Estado


class ReportesBase(Base):
    """Un lunes con: confirmada 18-19 (120), completada 10-12 (160), no asistió 20-21 (120) y una cancelada."""

    def reserva(self, h, dur, estado, cliente=None, descuento=0, fecha=LUNES):
        ini = dt(fecha, h)
        fin = ini + timedelta(minutes=dur)
        total = {(18, 60): 120, (10, 120): 160, (20, 60): 120, (14, 60): 80}[(h, dur)]
        return Reserva.objects.create(
            cancha=self.cancha, cliente=cliente or self.cliente, inicio=ini, fin=fin, estado=estado,
            precio_original=Decimal(total + descuento), descuento=Decimal(descuento), precio_total=Decimal(total),
        )

    def setUp(self):
        super().setUp()
        self.r1 = self.reserva(18, 60, E.CONFIRMADA, descuento=20)
        self.r2 = self.reserva(10, 120, E.COMPLETADA)
        self.r3 = self.reserva(20, 60, E.NO_ASISTIO)
        self.r4 = self.reserva(14, 60, E.CANCELADA)
        Pago.objects.create(reserva=self.r1, tipo="adelanto", monto=60, metodo="qr", fecha=dt(LUNES, 9))
        Pago.objects.create(reserva=self.r2, tipo="saldo", monto=160, metodo="efectivo", fecha=dt(LUNES, 12))
        Pago.objects.create(reserva=self.r4, tipo="adelanto", monto=40, metodo="qr", fecha=dt(LUNES, 9))
        Pago.objects.create(reserva=self.r4, tipo="reembolso", monto=40, metodo="qr", fecha=dt(LUNES, 15))
        promo = Promocion.objects.create(nombre="Noches", tipo="monto", valor=20)
        UsoPromocion.objects.create(promocion=promo, reserva=self.r1, nombre="Noches", monto=20)


class CalculoTests(ReportesBase):
    def calc(self, desde=LUNES, hasta=LUNES):
        return servicios.calcular(desde, hasta)

    def test_resumen_de_un_dia(self):
        r = self.calc()["resumen"]
        self.assertEqual(r["reservas"], 3)                       # confirmada + completada + no asistió
        self.assertEqual(r["ventas"], "280.00")                  # 120 + 160 (el que no asistió no cuenta)
        self.assertEqual(r["ticket_promedio"], "140.00")
        self.assertEqual((r["canceladas"], r["no_asistio"], r["expiradas"]), (1, 1, 0))
        self.assertEqual(r["descuentos"], "20.00")

    def test_cobrado_descuenta_los_reembolsos(self):
        r = self.calc()["resumen"]
        self.assertEqual((r["ingresos"], r["reembolsos"], r["cobrado"]), ("260.00", "40.00", "220.00"))
        self.assertEqual(self.calc()["por_metodo"], {"qr": "60.00", "efectivo": "160.00"})

    def test_ocupacion(self):
        r = self.calc()["resumen"]
        self.assertEqual((r["horas_reservadas"], r["horas_disponibles"], r["ocupacion"]), ("4.0", "16.0", "25.0"))

    def test_las_canchas_inactivas_no_cuentan_como_disponibles(self):
        otra = Cancha.objects.create(nombre="Vieja", activa=False)
        for d in range(7):
            HorarioCancha.objects.create(cancha=otra, dia_semana=d, apertura="08:00", cierre="00:00")
        self.assertEqual(self.calc()["resumen"]["horas_disponibles"], "16.0")

    def test_el_horario_que_cruza_medianoche_suma_bien(self):
        HorarioCancha.objects.filter(cancha=self.cancha, dia_semana=0).update(cierre="02:00")  # 08:00 → 02:00 = 18 h
        self.assertEqual(self.calc()["resumen"]["horas_disponibles"], "18.0")

    def test_periodo_de_varios_dias(self):
        rep = self.calc(LUNES - timedelta(days=1), LUNES + timedelta(days=5))
        self.assertEqual(len(rep["por_dia"]), 7)
        self.assertEqual(rep["resumen"]["horas_disponibles"], "112.0")   # 7 días × 16 h
        dia = next(d for d in rep["por_dia"] if d["fecha"] == LUNES.isoformat())
        self.assertEqual((dia["reservas"], dia["ventas"], dia["horas"]), (3, "280.00", "4.0"))
        domingo = rep["por_dia"][0]
        self.assertEqual((domingo["reservas"], domingo["ventas"]), (0, "0.00"))

    def test_por_cancha(self):
        c = self.calc()["por_cancha"][0]
        self.assertEqual((c["cancha"], c["reservas"], c["horas"], c["ocupacion"], c["ventas"]), ("F7", 3, "4.0", "25.0", "280.00"))

    def test_mapa_de_calor_y_horas_pico(self):
        mapa = {(x["dia"], x["hora"]): x["horas"] for x in self.calc()["mapa_calor"]}
        self.assertEqual(mapa, {(0, 10): "1.0", (0, 11): "1.0", (0, 18): "1.0", (0, 20): "1.0"})
        self.assertEqual(len(self.calc()["horas_pico"]), 4)

    def test_media_hora_cuenta_la_mitad(self):
        Reserva.objects.create(
            cancha=self.cancha, cliente=self.cliente, inicio=dt(LUNES, 22), fin=dt(LUNES, 23, 30), estado=E.CONFIRMADA,
            precio_original=Decimal(180), precio_total=Decimal(180),
        )
        mapa = {(x["dia"], x["hora"]): x["horas"] for x in self.calc()["mapa_calor"]}
        self.assertEqual((mapa[(0, 22)], mapa[(0, 23)]), ("1.0", "0.5"))

    def test_clientes_y_promociones(self):
        rep = self.calc()
        self.assertEqual(rep["top_clientes"][0]["nombre"], "Juan")
        self.assertEqual((rep["top_clientes"][0]["reservas"], rep["top_clientes"][0]["gasto"]), (2, "280.00"))
        self.assertEqual(rep["promociones"], [{"nombre": "Noches", "usos": 1, "monto": "20.00"}])

    def test_reservas_de_otro_periodo_no_entran(self):
        rep = self.calc(LUNES + timedelta(days=1), LUNES + timedelta(days=2))
        self.assertEqual((rep["resumen"]["reservas"], rep["resumen"]["ventas"], rep["resumen"]["cobrado"]), (0, "0.00", "0.00"))

    def test_periodo_vacio_no_divide_por_cero(self):
        HorarioCancha.objects.all().delete()
        r = self.calc()["resumen"]
        self.assertEqual((r["horas_disponibles"], r["ocupacion"]), ("0.0", "0.0"))

    def test_rangos_invalidos(self):
        with self.assertRaises(servicios.RangoInvalido):
            servicios.calcular(LUNES, LUNES - timedelta(days=1))
        with self.assertRaises(servicios.RangoInvalido):
            servicios.calcular(LUNES, LUNES + timedelta(days=366))
        servicios.calcular(LUNES, LUNES + timedelta(days=365))  # 366 días exactos: permitido


class ApiReportesTests(ReportesBase):
    def setUp(self):
        super().setUp()
        self.api = APIClient()
        self.api.force_authenticate(get_user_model().objects.create_user("admin", password="x", is_staff=True))

    def test_reporte_json(self):
        r = self.api.get("/api/reportes/", {"desde": LUNES.isoformat(), "hasta": LUNES.isoformat()})
        self.assertEqual(r.status_code, 200)
        b = r.json()
        self.assertEqual(b["resumen"]["ventas"], "280.00")
        self.assertNotIn("_reservas", b)
        self.assertNotIn("_pagos", b)

    def test_por_defecto_son_los_ultimos_30_dias(self):
        b = self.api.get("/api/reportes/").json()
        self.assertEqual(len(b["por_dia"]), 30)
        self.assertEqual(b["hasta"], timezone.localdate().isoformat())

    def test_errores_de_fecha(self):
        for q in ({"desde": "ayer"}, {"desde": "2026-12-10", "hasta": "2026-12-01"}, {"desde": "2020-01-01", "hasta": "2026-01-01"}):
            r = self.api.get("/api/reportes/", q)
            self.assertEqual(r.status_code, 400, q)
            self.assertIn("detail", r.json())

    def test_exige_administrador(self):
        anon = APIClient()
        self.assertEqual(anon.get("/api/reportes/").status_code, 401)
        self.assertEqual(anon.get("/api/reportes/excel/").status_code, 401)

    def test_excel(self):
        r = self.api.get("/api/reportes/excel/", {"desde": LUNES.isoformat(), "hasta": LUNES.isoformat()})
        self.assertEqual(r.status_code, 200)
        self.assertIn("spreadsheetml", r["Content-Type"])
        self.assertIn(f"reporte_{LUNES}_{LUNES}.xlsx", r["Content-Disposition"])
        wb = load_workbook(BytesIO(r.content))
        self.assertEqual(wb.sheetnames, ["Resumen", "Por día", "Por cancha", "Cobros", "Reservas", "Horas pico"])
        resumen = {fila[0]: fila[1] for fila in wb["Resumen"].iter_rows(min_row=2, values_only=True)}
        self.assertEqual((resumen["Reservas realizadas"], resumen["Ventas (Bs)"], resumen["Cobrado neto (Bs)"], resumen["Ocupación (%)"]), (3, 280.0, 220.0, 25.0))
        self.assertEqual(wb["Reservas"].max_row, 4)       # encabezado + 3
        cobros = [f[5] for f in wb["Cobros"].iter_rows(min_row=2, values_only=True)]
        self.assertEqual(sorted(cobros), [-40.0, 40.0, 60.0, 160.0])

    def test_excel_no_ejecuta_formulas_escritas_por_clientes(self):
        malo = Cliente.obtener_o_crear("=HYPERLINK(\"http://x\",\"clic\")", "70099999")
        Reserva.objects.create(cancha=self.cancha, cliente=malo, inicio=dt(LUNES, 22), fin=dt(LUNES, 23), estado=E.CONFIRMADA,
                               precio_original=Decimal(120), precio_total=Decimal(120))
        r = self.api.get("/api/reportes/excel/", {"desde": LUNES.isoformat(), "hasta": LUNES.isoformat()})
        ws = load_workbook(BytesIO(r.content))["Reservas"]
        nombres = [f[3] for f in ws.iter_rows(min_row=2, values_only=True)]
        self.assertTrue(any(n.startswith("'=HYPERLINK") for n in nombres))
        self.assertFalse(any(c.data_type == "f" for fila in ws.iter_rows() for c in fila))

    def test_excel_con_rango_invalido(self):
        self.assertEqual(self.api.get("/api/reportes/excel/", {"desde": "2026-12-10", "hasta": "2026-12-01"}).status_code, 400)
