from datetime import timedelta
from decimal import Decimal

from django.contrib.auth import get_user_model
from django.core.cache import cache
from rest_framework.test import APIClient

from reservas.models import Reserva
from reservas.tests import AHORA, Base

from . import servicios as ps
from .models import MetodoPagoConfig, Pago


class PagosServicioTests(Base):
    def reportada(self, **kw):
        r = self.publica(18, 0, 120, **kw)  # total 240, adelanto 120
        return ps.reportar_pago(r, ahora=AHORA + timedelta(minutes=2))

    # ── reportar ──
    def test_reportar_pago_pasa_a_verificacion_y_quita_vencimiento(self):
        r = self.reportada()
        self.assertEqual(r.estado, Reserva.Estado.PAGO_REPORTADO)
        self.assertIsNone(r.expira_en)

    def test_reportar_dos_veces_es_inofensivo(self):
        r = self.reportada()
        self.assertEqual(ps.reportar_pago(r, ahora=AHORA).estado, Reserva.Estado.PAGO_REPORTADO)

    def test_no_se_puede_reportar_despues_de_vencer(self):
        r = self.publica(18)
        with self.assertRaises(ps.EstadoInvalido):
            ps.reportar_pago(r, ahora=AHORA + timedelta(minutes=16))

    def test_efectivo_no_se_reporta(self):
        r = self.publica(18, metodo="efectivo")
        with self.assertRaises(ps.EstadoInvalido):
            ps.reportar_pago(r, ahora=AHORA)

    # ── aprobar ──
    def test_aprobar_registra_el_adelanto_y_confirma(self):
        r = ps.aprobar_reserva(self.reportada(), ahora=AHORA)
        self.assertEqual(r.estado, Reserva.Estado.CONFIRMADA)
        pago = r.pagos.get()
        self.assertEqual((pago.tipo, pago.monto, pago.metodo), ("adelanto", Decimal("120.00"), "qr"))
        self.assertEqual(ps.totales(r), (Decimal("120.00"), Decimal("120.00")))

    def test_aprobar_con_monto_y_metodo_distintos(self):
        r = ps.aprobar_reserva(self.reportada(), monto="100", metodo="transferencia", ahora=AHORA)
        self.assertEqual(r.pagos.get().monto, Decimal("100.00"))
        self.assertEqual(r.pagos.get().metodo, "transferencia")

    def test_adelanto_no_puede_superar_el_total(self):
        with self.assertRaises(ps.PagoInvalido):
            ps.aprobar_reserva(self.reportada(), monto="999", ahora=AHORA)

    def test_aprobar_efectivo_pendiente_dentro_de_plazo(self):
        r = self.publica(18, metodo="efectivo")
        r = ps.aprobar_reserva(r, ahora=AHORA + timedelta(minutes=20))
        self.assertEqual(r.estado, Reserva.Estado.CONFIRMADA)
        self.assertEqual(r.pagos.get().metodo, "efectivo")

    def test_no_se_aprueba_una_retencion_vencida(self):
        r = self.publica(18, metodo="efectivo")
        with self.assertRaises(ps.EstadoInvalido):
            ps.aprobar_reserva(r, ahora=AHORA + timedelta(minutes=31))

    def test_no_se_aprueba_dos_veces(self):
        r = ps.aprobar_reserva(self.reportada(), ahora=AHORA)
        with self.assertRaises(ps.EstadoInvalido):
            ps.aprobar_reserva(r, ahora=AHORA)
        self.assertEqual(Pago.objects.count(), 1)

    def test_sin_adelanto_se_confirma_sin_crear_pago(self):
        self.config.adelanto_modo = "ninguno"
        self.config.save()
        r = self.publica(18)
        r = ps.aprobar_reserva(r, ahora=AHORA)
        self.assertEqual(r.estado, Reserva.Estado.CONFIRMADA)
        self.assertEqual(Pago.objects.count(), 0)

    # ── rechazar ──
    def test_rechazar_devuelve_a_pendiente_con_tiempo_nuevo(self):
        ahora = AHORA + timedelta(minutes=5)
        r = ps.rechazar_pago(self.reportada(), "Monto incorrecto", ahora=ahora)
        self.assertEqual(r.estado, Reserva.Estado.PENDIENTE_PAGO)
        self.assertEqual(r.expira_en, ahora + timedelta(minutes=15))
        self.assertIn("Monto incorrecto", r.notas)

    def test_solo_se_rechaza_lo_que_esta_por_verificar(self):
        with self.assertRaises(ps.EstadoInvalido):
            ps.rechazar_pago(self.publica(18))

    # ── saldo ──
    def test_registrar_saldo_y_limite(self):
        r = ps.aprobar_reserva(self.reportada(), ahora=AHORA)
        ps.registrar_pago(r, "saldo", "100", "efectivo", ahora=AHORA)
        self.assertEqual(ps.totales(r), (Decimal("220.00"), Decimal("20.00")))
        with self.assertRaises(ps.PagoInvalido):
            ps.registrar_pago(r, "saldo", "50", "efectivo", ahora=AHORA)

    def test_reembolso_descuenta_del_pagado(self):
        r = ps.aprobar_reserva(self.reportada(), ahora=AHORA)
        Pago.objects.create(reserva=r, tipo="reembolso", monto=120, metodo="qr")
        self.assertEqual(ps.totales(r)[0], Decimal("0.00"))

    def test_no_se_registran_pagos_en_reservas_no_confirmadas(self):
        with self.assertRaises(ps.EstadoInvalido):
            ps.registrar_pago(self.publica(18), "saldo", "10", "efectivo", ahora=AHORA)

    # ── WhatsApp ──
    def test_enlace_de_whatsapp_con_comprobante(self):
        self.config.whatsapp = "+591 7123-4567"
        self.config.save()
        r = Reserva.objects.select_related("cancha", "cliente").get(pk=self.publica(18).pk)
        url = ps.url_whatsapp_comprobante(r, self.config)
        self.assertTrue(url.startswith("https://wa.me/59171234567?text="))
        self.assertIn(r.codigo, url)


class PagosApiTests(Base):
    inicio = "2099-01-05T18:00:00-04:00"

    def setUp(self):
        super().setUp()
        cache.clear()  # los límites de uso (throttling) usan la caché
        self.config.whatsapp = "59171234567"
        self.config.save()
        self.admin = APIClient()
        self.admin.force_authenticate(get_user_model().objects.create_user("admin", password="x", is_staff=True))
        self.web = APIClient()

    def reservar(self, **extra):
        data = {
            "cancha": self.cancha.id, "inicio": self.inicio, "duracion": 120, "nombre": "Ana Pérez",
            "telefono": "70011223", "metodo_pago": "qr",
        }
        data.update(extra)
        return self.web.post("/api/public/reservas/", data, format="json")

    def test_metodos_de_pago_publicos(self):
        r = self.web.get("/api/public/metodos-pago/")
        self.assertEqual(r.status_code, 200)
        self.assertEqual({m["tipo"] for m in r.json()["metodos"]}, {"qr", "transferencia", "efectivo"})
        self.assertEqual(r.json()["moneda"], "Bs")

    def test_metodo_desactivado_no_se_ofrece_ni_se_acepta(self):
        MetodoPagoConfig.asegurar()
        MetodoPagoConfig.objects.filter(tipo="efectivo").update(activo=False)
        tipos = {m["tipo"] for m in self.web.get("/api/public/metodos-pago/").json()["metodos"]}
        self.assertNotIn("efectivo", tipos)
        self.assertEqual(self.reservar(metodo_pago="efectivo").status_code, 400)

    def test_flujo_completo_reservar_reportar_aprobar(self):
        r = self.reservar()
        self.assertEqual(r.status_code, 201, r.content)
        body = r.json()
        self.assertEqual(body["estado"], "pendiente_pago")
        self.assertEqual(body["precio_total"], "240.00")
        self.assertEqual(body["adelanto_requerido"], "120.00")
        self.assertTrue(body["whatsapp_comprobante_url"].startswith("https://wa.me/59171234567?text="))
        datos = {"codigo": body["codigo"], "telefono": "70011223"}

        # el cliente avisa que pagó
        r = self.web.post("/api/public/reservas/reportar-pago/", datos, format="json")
        self.assertEqual(r.json()["estado"], "pago_reportado")
        self.assertEqual(self.admin.get("/api/resumen/").json()["por_verificar"], 1)

        # el admin aprueba
        rid = Reserva.objects.get(codigo=body["codigo"]).id
        r = self.admin.post(f"/api/reservas/{rid}/aprobar/", {}, format="json")
        self.assertEqual(r.status_code, 200, r.content)
        self.assertEqual(r.json()["estado"], "confirmada")
        self.assertEqual(r.json()["pagado"], "120.00")
        self.assertEqual(r.json()["saldo"], "120.00")
        self.assertEqual(self.admin.get("/api/resumen/").json()["por_verificar"], 0)
        self.assertEqual(self.admin.get("/api/resumen/").json()["ingresos_hoy"], "120.00")

        # y el cliente lo ve confirmado
        r = self.web.post("/api/public/reservas/consultar/", datos, format="json")
        self.assertEqual(r.json()["estado"], "confirmada")
        self.assertIsNone(r.json()["whatsapp_comprobante_url"])

    def test_la_vista_publica_no_expone_datos_personales(self):
        body = self.reservar().json()
        claves = set(body)
        for prohibida in ("cliente", "cliente_nombre", "cliente_telefono", "notas", "pagos", "id"):
            self.assertNotIn(prohibida, claves)
        self.assertNotIn("70011223", str(body))

    def test_consultar_exige_codigo_y_celular_coincidentes(self):
        codigo = self.reservar().json()["codigo"]
        mal = self.web.post("/api/public/reservas/consultar/", {"codigo": codigo, "telefono": "79999999"}, format="json")
        self.assertEqual(mal.status_code, 404)
        no_existe = self.web.post("/api/public/reservas/consultar/", {"codigo": "JYA-XXXXXX", "telefono": "70011223"}, format="json")
        self.assertEqual(no_existe.status_code, 404)
        # el código no distingue mayúsculas y el celular admite formatos
        ok = self.web.post("/api/public/reservas/consultar/", {"codigo": codigo.lower(), "telefono": "+591 700-11223"}, format="json")
        self.assertEqual(ok.status_code, 200)

    def test_reservar_horario_ocupado_da_409(self):
        self.assertEqual(self.reservar().status_code, 201)
        self.assertEqual(self.reservar(nombre="Otra", telefono="70099999").status_code, 409)

    def test_datos_invalidos_dan_400(self):
        self.assertEqual(self.reservar(telefono="123").status_code, 400)
        self.assertEqual(self.reservar(nombre=" ").status_code, 400)
        self.assertEqual(self.reservar(inicio="2099-01-05T06:00:00-04:00").status_code, 400)

    def test_reportar_pago_vencido_da_409(self):
        body = self.reservar().json()
        Reserva.objects.filter(codigo=body["codigo"]).update(expira_en=AHORA)
        r = self.web.post("/api/public/reservas/reportar-pago/", {"codigo": body["codigo"], "telefono": "70011223"}, format="json")
        self.assertEqual(r.status_code, 409)

    def test_limite_de_reservas_por_ip(self):
        for _ in range(20):
            self.assertEqual(self.web.post("/api/public/reservas/", {}, format="json").status_code, 400)
        self.assertEqual(self.web.post("/api/public/reservas/", {}, format="json").status_code, 429)

    def test_admin_rechaza_y_el_cliente_puede_reintentar(self):
        body = self.reservar().json()
        datos = {"codigo": body["codigo"], "telefono": "70011223"}
        self.web.post("/api/public/reservas/reportar-pago/", datos, format="json")
        rid = Reserva.objects.get(codigo=body["codigo"]).id
        r = self.admin.post(f"/api/reservas/{rid}/rechazar/", {"motivo": "No llegó el dinero"}, format="json")
        self.assertEqual(r.json()["estado"], "pendiente_pago")
        r = self.web.post("/api/public/reservas/reportar-pago/", datos, format="json")
        self.assertEqual(r.json()["estado"], "pago_reportado")

    def test_confirmar_por_la_ruta_de_estado_ya_no_esta_permitida_para_pagos_por_verificar(self):
        body = self.reservar().json()
        self.web.post("/api/public/reservas/reportar-pago/", {"codigo": body["codigo"], "telefono": "70011223"}, format="json")
        rid = Reserva.objects.get(codigo=body["codigo"]).id
        r = self.admin.post(f"/api/reservas/{rid}/estado/", {"estado": "confirmada"}, format="json")
        self.assertEqual(r.status_code, 400)

    def test_acciones_de_pago_exigen_administrador(self):
        body = self.reservar().json()
        rid = Reserva.objects.get(codigo=body["codigo"]).id
        for ruta in ("aprobar", "rechazar", "pagos"):
            self.assertEqual(self.web.post(f"/api/reservas/{rid}/{ruta}/", {}, format="json").status_code, 401)
        self.assertEqual(self.web.get("/api/caja/").status_code, 401)
        self.assertEqual(self.web.get("/api/metodos-pago/").status_code, 401)

    def test_registrar_saldo_por_api_y_caja(self):
        body = self.reservar().json()
        rid = Reserva.objects.get(codigo=body["codigo"]).id
        self.admin.post(f"/api/reservas/{rid}/aprobar/", {"metodo": "transferencia"}, format="json")
        r = self.admin.post(f"/api/reservas/{rid}/pagos/", {"tipo": "saldo", "monto": "120", "metodo": "efectivo"}, format="json")
        self.assertEqual(r.status_code, 201, r.content)
        self.assertEqual(r.json()["saldo"], "0.00")
        sobra = self.admin.post(f"/api/reservas/{rid}/pagos/", {"tipo": "saldo", "monto": "1", "metodo": "efectivo"}, format="json")
        self.assertEqual(sobra.status_code, 400)

        caja = self.admin.get("/api/caja/").json()
        self.assertEqual(caja["ingresos"], "240.00")
        self.assertEqual(caja["neto"], "240.00")
        self.assertEqual(caja["por_metodo"], {"transferencia": "120.00", "efectivo": "120.00"})
        self.assertEqual(len(caja["pagos"]), 2)

    def test_editar_metodos_de_pago(self):
        lista = self.admin.get("/api/metodos-pago/").json()
        self.assertEqual(len(lista), 3)
        qr = next(m for m in lista if m["tipo"] == "qr")
        r = self.admin.patch(f"/api/metodos-pago/{qr['id']}/", {"banco": "Banco Unión", "titular": "J. Pérez"}, format="json")
        self.assertEqual(r.status_code, 200)
        publico = self.web.get("/api/public/metodos-pago/").json()["metodos"]
        self.assertEqual(next(m for m in publico if m["tipo"] == "qr")["banco"], "Banco Unión")
        # el tipo no se puede cambiar
        self.admin.patch(f"/api/metodos-pago/{qr['id']}/", {"tipo": "efectivo"}, format="json")
        self.assertEqual(MetodoPagoConfig.objects.get(pk=qr["id"]).tipo, "qr")

    def test_whatsapp_sin_adelanto(self):
        r = self.web.get(f"/api/public/canchas/{self.cancha.id}/whatsapp/", {"inicio": "2099-01-05T18:00", "duracion": 60})
        self.assertEqual(r.status_code, 200)
        self.assertTrue(r.json()["url"].startswith("https://wa.me/59171234567?text="))
