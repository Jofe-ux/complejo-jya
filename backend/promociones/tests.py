import shutil
import tempfile
from datetime import date, time, timedelta
from decimal import Decimal
from io import BytesIO

from django.contrib.auth import get_user_model
from django.core.cache import cache
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import override_settings
from PIL import Image
from rest_framework.test import APIClient

from canchas.models import Cancha, HorarioCancha, Tarifa
from clientes.models import Cliente
from pagos import servicios as ps
from reservas import cambios, servicios
from reservas.models import Reserva
from reservas.tests import AHORA, LUNES, SABADO, Base, dt

from .models import Promocion, UsoPromocion

P = Promocion.Tipo


class PromoBase(Base):
    """18:00-19:00 cuesta 120; 17:00-19:00 cuesta 80 + 120 = 200."""

    def promo(self, nombre="Promo", tipo=P.PORCENTAJE, valor=20, **kw):
        return Promocion.objects.create(nombre=nombre, tipo=tipo, valor=valor, **kw)

    def reservar(self, h=18, m=0, dur=60, fecha=LUNES, codigo="", cliente=None, ahora=AHORA, automaticas=True):
        return servicios.crear_reserva_manual(
            self.cancha, dt(fecha, h, m), dur, cliente or self.cliente, ahora=ahora,
            codigo=codigo, automaticas=automaticas,
        )

    def cotizar(self, h=18, dur=60, fecha=LUNES, codigo="", cliente=None):
        ini = dt(fecha, h)
        return servicios.cotizar_reserva(
            self.cancha, ini, ini + timedelta(minutes=dur), cliente, codigo, ahora=AHORA
        )


class TiposDeDescuentoTests(PromoBase):
    def test_sin_promociones_no_hay_descuento(self):
        c = self.cotizar()
        self.assertEqual((c["precio_original"], c["descuento"], c["precio_total"]), (Decimal("120.00"),) * 1 + (Decimal("0.00"), Decimal("120.00")))

    def test_porcentaje_automatico(self):
        self.promo(valor=20)
        r = self.reservar()
        self.assertEqual((r.precio_original, r.descuento, r.precio_total), (Decimal("120.00"), Decimal("24.00"), Decimal("96.00")))

    def test_monto_fijo_no_supera_el_precio(self):
        self.promo(tipo=P.MONTO, valor=30)
        self.assertEqual(self.cotizar(dur=60)["descuento"], Decimal("30.00"))
        self.promo("Enorme", tipo=P.MONTO, valor=500)
        self.assertEqual(self.cotizar()["precio_total"], Decimal("0.00"))

    def test_primera_hora_gratis_usa_la_tarifa_de_esa_hora(self):
        self.promo(tipo=P.HORA_GRATIS, valor=0)
        c = self.cotizar(h=17, dur=120)  # 80 (17-18) + 120 (18-19)
        self.assertEqual((c["precio_original"], c["descuento"], c["precio_total"]), (Decimal("200.00"), Decimal("80.00"), Decimal("120.00")))

    def test_el_adelanto_se_calcula_sobre_el_total_con_descuento(self):
        self.promo(valor=50)  # 120 → 60; adelanto 50 % = 30
        r = servicios.crear_reserva_publica(self.cancha, dt(LUNES, 18), 60, self.datos, "qr", ahora=AHORA)
        self.assertEqual((r.precio_total, r.adelanto_requerido), (Decimal("60.00"), Decimal("30.00")))

    def test_descuento_total_deja_la_reserva_sin_adelanto(self):
        self.promo(valor=100)
        r = servicios.crear_reserva_publica(self.cancha, dt(LUNES, 18), 60, self.datos, "qr", ahora=AHORA)
        self.assertEqual((r.precio_total, r.adelanto_requerido, r.estado), (Decimal("0.00"), Decimal("0.00"), Reserva.Estado.PAGO_REPORTADO))


class CondicionesTests(PromoBase):
    def test_vigencia_se_mide_por_la_fecha_de_juego(self):
        self.promo(fecha_inicio=date(2026, 11, 17), fecha_fin=date(2026, 11, 20))
        self.assertEqual(self.cotizar(fecha=LUNES)["descuento"], 0)          # 16/11: antes
        self.assertGreater(self.cotizar(fecha=date(2026, 11, 18))["descuento"], 0)
        self.assertEqual(self.cotizar(fecha=SABADO)["descuento"], 0)         # 21/11: después

    def test_dias_de_la_semana(self):
        self.promo(dias_semana=[5, 6])
        self.assertEqual(self.cotizar(fecha=LUNES)["descuento"], 0)
        self.assertGreater(self.cotizar(fecha=SABADO)["descuento"], 0)

    def test_franja_horaria_por_hora_de_inicio(self):
        self.promo(hora_desde=time(18), hora_hasta=time(0))
        self.assertEqual(self.cotizar(h=17)["descuento"], 0)
        self.assertGreater(self.cotizar(h=18)["descuento"], 0)
        self.assertGreater(self.cotizar(h=23)["descuento"], 0)

    def test_solo_algunas_canchas(self):
        otra = Cancha.objects.create(nombre="Wally", tipo="wally")
        self.promo().canchas.add(otra)
        self.assertEqual(self.cotizar()["descuento"], 0)

    def test_duracion_minima(self):
        self.promo(duracion_minima_min=120)
        self.assertEqual(self.cotizar(dur=60)["descuento"], 0)
        self.assertGreater(self.cotizar(h=17, dur=120)["descuento"], 0)

    def test_promocion_inactiva(self):
        self.promo(activa=False)
        self.assertEqual(self.cotizar()["descuento"], 0)

    def test_reservas_previas_del_cliente_frecuente(self):
        self.promo("Frecuente", valor=10, min_reservas_previas=2)
        self.assertEqual(self.cotizar(cliente=self.cliente)["descuento"], 0)
        for h in (9, 10):
            r = self.reservar(h)
            r.estado = Reserva.Estado.COMPLETADA
            r.save()
        self.assertGreater(self.cotizar(h=20, cliente=self.cliente)["descuento"], 0)
        self.assertEqual(self.cotizar(h=20, cliente=None)["descuento"], 0)  # sin cliente no se puede saber


class CuponesTests(PromoBase):
    def test_el_cupon_no_se_aplica_solo(self):
        self.promo(codigo="VERANO")
        self.assertEqual(self.cotizar()["descuento"], 0)

    def test_cupon_valido_sin_importar_mayusculas_ni_espacios(self):
        self.promo(codigo="verano 20")
        c = self.cotizar(codigo=" Verano20 ")
        self.assertEqual(c["descuento"], Decimal("24.00"))
        self.assertTrue(c["cupon"]["valido"] and c["cupon"]["aplicado"])

    def test_cupon_inexistente(self):
        c = self.cotizar(codigo="NOEXISTE")
        self.assertFalse(c["cupon"]["valido"])
        with self.assertRaises(servicios.CuponInvalido):
            self.reservar(codigo="NOEXISTE")
        self.assertEqual(Reserva.objects.count(), 0)

    def test_cupon_explica_por_que_no_aplica(self):
        self.promo(codigo="FINDE", dias_semana=[5, 6])
        c = self.cotizar(fecha=LUNES, codigo="FINDE")
        self.assertFalse(c["cupon"]["valido"])
        self.assertIn("día", c["cupon"]["mensaje"])
        with self.assertRaises(servicios.CuponInvalido):
            self.reservar(codigo="FINDE")

    def test_cupon_inactivo(self):
        self.promo(codigo="OFF", activa=False)
        self.assertFalse(self.cotizar(codigo="OFF")["cupon"]["valido"])

    def test_cupon_que_pierde_contra_una_promo_mayor_no_se_acumula(self):
        self.promo("Grande", valor=40)
        self.promo("Cupón chico", valor=10, codigo="CHICO")
        c = self.cotizar(codigo="CHICO")
        self.assertEqual(c["descuento"], Decimal("48.00"))  # 40 %
        self.assertTrue(c["cupon"]["valido"])
        self.assertFalse(c["cupon"]["aplicado"])
        with self.assertRaises(servicios.CuponInvalido):
            self.reservar(codigo="CHICO")

    def test_codigo_unico_sin_importar_mayusculas(self):
        self.promo(codigo="UNICO")
        with self.assertRaises(Exception):
            self.promo("Otra", codigo="unico")


class CombinacionTests(PromoBase):
    def test_entre_no_acumulables_gana_la_mejor(self):
        self.promo("A", valor=10)
        self.promo("B", valor=30)
        c = self.cotizar()
        self.assertEqual([a["nombre"] for a in c["aplicadas"]], ["B"])
        self.assertEqual(c["descuento"], Decimal("36.00"))

    def test_las_acumulables_se_suman(self):
        self.promo("A", valor=10, acumulable=True)
        self.promo("B", tipo=P.MONTO, valor=5, acumulable=True)
        c = self.cotizar()
        self.assertEqual(c["descuento"], Decimal("17.00"))  # 12 + 5
        self.assertEqual(len(c["aplicadas"]), 2)

    def test_acumulables_mas_la_mejor_no_acumulable(self):
        self.promo("Acum", valor=10, acumulable=True)
        self.promo("Excl1", valor=20)
        self.promo("Excl2", valor=30)
        c = self.cotizar()
        self.assertEqual(sorted(a["nombre"] for a in c["aplicadas"]), ["Acum", "Excl2"])
        self.assertEqual(c["descuento"], Decimal("48.00"))  # 12 + 36

    def test_el_total_nunca_pasa_del_precio(self):
        self.promo("A", valor=80, acumulable=True)
        self.promo("B", valor=80, acumulable=True)
        c = self.cotizar()
        self.assertEqual((c["descuento"], c["precio_total"]), (Decimal("120.00"), Decimal("0.00")))
        self.assertEqual(sum(a["monto"] for a in c["aplicadas"]), Decimal("120.00"))


class LimitesDeUsoTests(PromoBase):
    def test_limite_total_de_usos(self):
        self.promo(valor=20, usos_max=1)
        self.assertEqual(self.reservar(10).descuento, Decimal("16.00"))   # 80 → 16
        self.assertEqual(self.reservar(12).descuento, Decimal("0.00"))    # se agotó

    def test_un_cupon_agotado_se_rechaza(self):
        self.promo(codigo="UNO", usos_max=1)
        self.reservar(10, codigo="UNO")
        with self.assertRaises(servicios.CuponInvalido):
            self.reservar(12, codigo="UNO")

    def test_cancelar_devuelve_el_uso(self):
        self.promo(codigo="UNO", usos_max=1)
        r = self.reservar(10, codigo="UNO")
        cambios.cancelar_por_admin(r, "pendiente", ahora=AHORA)
        self.assertEqual(self.reservar(12, codigo="UNO").descuento, Decimal("16.00"))  # 80 → 16

    def test_una_retencion_vencida_devuelve_el_uso(self):
        self.promo(codigo="UNO", usos_max=1)
        servicios.crear_reserva_publica(self.cancha, dt(LUNES, 10), 60, self.datos, "qr", ahora=AHORA, codigo="UNO")
        despues = AHORA + timedelta(minutes=20)  # la retención de 15 min venció
        r = servicios.crear_reserva_publica(self.cancha, dt(LUNES, 12), 60, {"nombre": "Otra", "telefono": "70099999"}, "qr", ahora=despues, codigo="UNO")
        self.assertGreater(r.descuento, 0)

    def test_limite_por_cliente(self):
        self.promo(codigo="UNAVEZ", usos_max_por_cliente=1)
        self.reservar(10, codigo="UNAVEZ")
        with self.assertRaises(servicios.CuponInvalido):
            self.reservar(12, codigo="UNAVEZ")
        otro = Cliente.obtener_o_crear("Otro", "70099999")
        self.assertGreater(self.reservar(12, codigo="UNAVEZ", cliente=otro).descuento, 0)

    def test_queda_registro_del_uso_y_en_el_historial(self):
        p = self.promo("Dos por uno", valor=25)
        r = self.reservar()
        uso = UsoPromocion.objects.get()
        self.assertEqual((uso.promocion, uso.reserva, uso.nombre, uso.monto), (p, r, "Dos por uno", Decimal("30.00")))
        self.assertIn("Dos por uno", r.eventos.get(accion="creada").detalle)

    def test_el_descuento_no_cambia_si_luego_se_edita_la_promocion(self):
        p = self.promo(valor=25)
        r = self.reservar()
        p.valor = 90
        p.save()
        r.refresh_from_db()
        self.assertEqual(r.descuento, Decimal("30.00"))

    def test_sin_promos_automaticas_si_el_admin_lo_pide(self):
        self.promo(valor=50)
        self.assertEqual(self.reservar(automaticas=False).descuento, Decimal("0.00"))

    def test_reprogramar_conserva_el_descuento_en_bs(self):
        self.promo(tipo=P.MONTO, valor=20)
        r = self.reservar(10)   # 80 - 20 = 60 (nace confirmada)
        r = cambios.reprogramar(r, dt(LUNES, 19), por_cliente=False, ahora=AHORA)  # 120 - 20
        self.assertEqual((r.precio_original, r.descuento, r.precio_total), (Decimal("120.00"), Decimal("20.00"), Decimal("100.00")))


class DisponibilidadConPromoTests(PromoBase):
    def test_los_horarios_muestran_el_precio_con_promocion_automatica(self):
        self.promo(valor=50, hora_desde=time(18), hora_hasta=time(0))
        self.promo("Cupón", valor=90, codigo="SECRETO")
        slots = {
            timezone_hhmm(s["inicio"]): s
            for s in servicios.disponibilidad(self.cancha, LUNES, 60, ahora=AHORA)
        }
        self.assertEqual((slots["10:00"]["precio"], slots["10:00"]["precio_final"]), (Decimal("80.00"), Decimal("80.00")))
        self.assertEqual((slots["18:00"]["precio"], slots["18:00"]["precio_final"]), (Decimal("120.00"), Decimal("60.00")))
        self.assertEqual(slots["18:00"]["descuento"], Decimal("60.00"))   # el cupón no se filtra


def timezone_hhmm(d):
    from django.utils import timezone
    return timezone.localtime(d).strftime("%H:%M")


class ApiPromocionesTests(PromoBase):
    inicio = "2099-01-05T18:00:00-04:00"

    def setUp(self):
        super().setUp()
        cache.clear()
        self.admin = APIClient()
        self.admin.force_authenticate(get_user_model().objects.create_user("admin", password="x", is_staff=True))
        self.web = APIClient()

    # ── CRUD ──
    def test_crear_y_listar(self):
        r = self.admin.post("/api/promociones/", {
            "nombre": "Noches", "tipo": "porcentaje", "valor": "15", "canchas": [self.cancha.id],
            "dias_semana": [4, 5], "hora_desde": "18:00", "hora_hasta": "00:00", "codigo": "noche 15",
        }, format="json")
        self.assertEqual(r.status_code, 201, r.content)
        body = r.json()
        self.assertEqual((body["codigo"], body["canchas"], body["dias_semana"], body["estado"]), ("NOCHE15", [self.cancha.id], [4, 5], "vigente"))
        self.assertEqual(body["resumen"], "15 % de descuento")
        lista = self.admin.get("/api/promociones/").json()
        self.assertEqual((len(lista), lista[0]["usos"]), (1, 0))

    def test_editar_sin_perder_las_canchas(self):
        pid = self.admin.post("/api/promociones/", {"nombre": "X", "tipo": "monto", "valor": "10", "canchas": [self.cancha.id]}, format="json").json()["id"]
        r = self.admin.patch(f"/api/promociones/{pid}/", {"activa": False}, format="json")
        self.assertEqual((r.json()["canchas"], r.json()["estado"]), ([self.cancha.id], "inactiva"))

    def test_validaciones(self):
        def crear(**kw):
            base = {"nombre": "X", "tipo": "porcentaje", "valor": "10"}
            base.update(kw)
            return self.admin.post("/api/promociones/", base, format="json").status_code
        self.assertEqual(crear(valor="150"), 400)
        self.assertEqual(crear(valor="0"), 400)
        self.assertEqual(crear(tipo="monto", valor="0"), 400)
        self.assertEqual(crear(hora_desde="18:00"), 400)
        self.assertEqual(crear(hora_desde="20:00", hora_hasta="18:00"), 400)
        self.assertEqual(crear(fecha_inicio="2026-12-10", fecha_fin="2026-12-01"), 400)
        self.assertEqual(crear(dias_semana=[9]), 400)
        self.assertEqual(crear(tipo="hora_gratis", valor="0"), 201)

    def test_codigo_repetido(self):
        self.admin.post("/api/promociones/", {"nombre": "A", "tipo": "monto", "valor": "5", "codigo": "dup"}, format="json")
        r = self.admin.post("/api/promociones/", {"nombre": "B", "tipo": "monto", "valor": "5", "codigo": "DUP"}, format="json")
        self.assertEqual(r.status_code, 400)

    def test_estados(self):
        ayer = date.today() - timedelta(days=1)
        self.promo("Vieja", fecha_fin=ayer)
        self.promo("Futura", fecha_inicio=date.today() + timedelta(days=5))
        estados = {p["nombre"]: p["estado"] for p in self.admin.get("/api/promociones/").json()}
        self.assertEqual(estados, {"Vieja": "vencida", "Futura": "programada"})

    def test_eliminar_solo_si_no_se_uso(self):
        p = self.promo("Sin uso")
        self.assertEqual(self.admin.delete(f"/api/promociones/{p.id}/").status_code, 204)
        usada = self.promo("Usada")
        self.reservar()
        self.assertEqual(self.admin.delete(f"/api/promociones/{usada.id}/").status_code, 409)

    @override_settings()
    def test_banner(self):
        tmp = tempfile.mkdtemp()
        try:
            with override_settings(MEDIA_ROOT=tmp):
                p = self.promo("Con banner")
                buf = BytesIO()
                Image.new("RGB", (4, 4), "red").save(buf, "PNG")
                r = self.admin.post(f"/api/promociones/{p.id}/banner/", {"imagen": SimpleUploadedFile("b.png", buf.getvalue(), "image/png")}, format="multipart")
                self.assertEqual(r.status_code, 200, r.content)
                self.assertTrue(r.json()["imagen"])
                falso = self.admin.post(f"/api/promociones/{p.id}/banner/", {"imagen": SimpleUploadedFile("x.txt", b"hola", "text/plain")}, format="multipart")
                self.assertEqual(falso.status_code, 400)
                self.assertEqual(self.admin.delete(f"/api/promociones/{p.id}/banner/").json()["imagen"], None)
        finally:
            shutil.rmtree(tmp, ignore_errors=True)

    def test_exige_administrador(self):
        self.assertEqual(self.web.get("/api/promociones/").status_code, 401)
        self.assertEqual(self.web.post("/api/promociones/", {}, format="json").status_code, 401)

    # ── Público ──
    def test_promociones_publicas_solo_las_marcadas(self):
        self.promo("Visible", mostrar_en_sitio=True, codigo="HOLA")
        self.promo("Oculta")
        self.promo("Inactiva", mostrar_en_sitio=True, activa=False)
        self.promo("Vencida", mostrar_en_sitio=True, fecha_fin=date.today() - timedelta(days=1))
        r = self.web.get("/api/public/promociones/").json()
        self.assertEqual([p["nombre"] for p in r], ["Visible"])
        self.assertEqual((r[0]["codigo"], r[0]["resumen"]), ("HOLA", "20 % de descuento"))

    def test_cotizar_get_con_promocion_y_cupon(self):
        self.promo("Auto", valor=10)
        self.promo("Cupón", valor=50, codigo="MITAD")
        base = f"/api/public/canchas/{self.cancha.id}/cotizar/"
        r = self.web.get(base, {"inicio": "2099-01-05T18:00", "duracion": 60}).json()
        self.assertEqual((r["precio_original"], r["descuento"], r["precio_total"], r["adelanto"]), ("120.00", "12.00", "108.00", "54.00"))
        self.assertEqual([p["nombre"] for p in r["promociones"]], ["Auto"])
        self.assertIsNone(r["cupon"])
        r = self.web.get(base, {"inicio": "2099-01-05T18:00", "duracion": 60, "codigo": "mitad"}).json()
        self.assertEqual((r["precio_total"], r["cupon"]["aplicado"]), ("60.00", True))
        r = self.web.get(base, {"inicio": "2099-01-05T18:00", "duracion": 60, "codigo": "NOPE"})
        self.assertEqual((r.status_code, r.json()["cupon"]["valido"]), (200, False))

    def test_cotizar_sin_promociones_automaticas(self):
        self.promo(valor=50)
        base = f"/api/public/canchas/{self.cancha.id}/cotizar/"
        r = self.web.post(base, {"inicio": "2099-01-05T18:00", "duracion": 60, "automaticas": False}, format="json").json()
        self.assertEqual((r["descuento"], r["precio_total"]), ("0.00", "120.00"))

    def test_cotizar_post_considera_al_cliente_sin_poner_su_celular_en_la_url(self):
        self.promo("Frecuente", valor=30, min_reservas_previas=1)
        base = f"/api/public/canchas/{self.cancha.id}/cotizar/"
        cuerpo = {"inicio": "2099-01-05T18:00", "duracion": 60, "telefono": self.datos["telefono"]}
        self.assertEqual(self.web.post(base, cuerpo, format="json").json()["descuento"], "0.00")
        r = self.reservar(10)
        r.estado = Reserva.Estado.COMPLETADA
        r.save()
        self.assertEqual(self.web.post(base, cuerpo, format="json").json()["descuento"], "36.00")

    def test_reservar_por_la_web_con_cupon(self):
        self.promo(valor=25, codigo="CUARTO")
        r = self.web.post("/api/public/reservas/", {
            "cancha": self.cancha.id, "inicio": self.inicio, "duracion": 60, "nombre": "Ana",
            "telefono": "70011223", "metodo_pago": "qr", "cupon": "cuarto",
        }, format="json")
        self.assertEqual(r.status_code, 201, r.content)
        b = r.json()
        self.assertEqual((b["precio_original"], b["descuento"], b["precio_total"], b["adelanto_requerido"]), ("120.00", "30.00", "90.00", "45.00"))
        self.assertEqual(b["promociones"], [{"nombre": "Promo", "monto": "30.00"}])

    def test_reservar_con_cupon_invalido_da_400_y_no_crea_nada(self):
        r = self.web.post("/api/public/reservas/", {
            "cancha": self.cancha.id, "inicio": self.inicio, "duracion": 60, "nombre": "Ana",
            "telefono": "70011223", "metodo_pago": "qr", "cupon": "FALSO",
        }, format="json")
        self.assertEqual(r.status_code, 400)
        self.assertIn("cupón", r.json()["detail"].lower())
        self.assertEqual(Reserva.objects.count(), 0)

    def test_limite_de_intentos_de_cupon(self):
        url = f"/api/public/canchas/{self.cancha.id}/cotizar/"
        for _ in range(30):
            self.assertEqual(self.web.get(url, {"inicio": "2099-01-05T18:00", "codigo": "X"}).status_code, 200)
        self.assertEqual(self.web.get(url, {"inicio": "2099-01-05T18:00", "codigo": "X"}).status_code, 429)
        # sin código no hay límite
        self.assertEqual(self.web.get(url, {"inicio": "2099-01-05T18:00"}).status_code, 200)

    def test_reserva_manual_del_admin_con_cupon_y_sin_automaticas(self):
        self.promo("Auto", valor=50)
        self.promo("Cupón", tipo=P.MONTO, valor=20, codigo="VEINTE")
        datos = {"cancha": self.cancha.id, "inicio": self.inicio, "duracion": 60, "nombre": "Ana", "telefono": "70011223"}
        r = self.admin.post("/api/reservas/manual/", {**datos, "automaticas": False, "codigo_cupon": "VEINTE"}, format="json")
        self.assertEqual(r.status_code, 201, r.content)
        self.assertEqual((r.json()["descuento"], r.json()["precio_total"]), ("20.00", "100.00"))
        self.assertEqual(r.json()["promociones"][0]["nombre"], "Cupón")

    def test_horarios_publicos_incluyen_precio_final(self):
        self.promo(valor=50)
        r = self.web.get(f"/api/public/canchas/{self.cancha.id}/disponibilidad/", {"fecha": "2099-01-05"}).json()
        self.assertEqual((r["horarios"][0]["precio"], r["horarios"][0]["precio_final"]), ("80.00", "40.00"))
